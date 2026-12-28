// Closed cards: what was taken off each board, to bring back later (the popup is desk/boards/closed.js).
//
// - It's the card as it stood, with its cords, by the board it was on. What's kept beside a card (its prompt, what it saved, its patch, an
//   address) stays where it is for as long as the card is here (desk.near), so bringing it back is putting the same card on the board again.
// - Only for the person, on the desk: no tool of an agent's reads or changes this. A yes a card had ends when it leaves the boards, as before.
// - A card that's on a board again, whichever and however it came there, leaves this. So does everything of a board that's deleted.
import { closed as off } from '../../desk/boards/undo.js';
import { isFolder } from '../../desk/boards/folder.js';
import { sameCord } from '../../desk/cords/patch.js';
import { askAgain } from '../../desk/cards/happen-rules.js';

/** How many a board keeps of those they closed, and as many again of those an agent did: so an agent can't push theirs out. Past that the ones
 *  closed first go, but never a sensitive one, which only they delete. */
export const MOST_CLOSED = 100;
const cardAt = (end) => end.split('.')[0];
const at = (cord, id) => cardAt(cord.from) === id || cardAt(cord.to) === id;

/** artifact(email, id): the title, ports and api that a card of this custom artifact has now, or null. sensitive(email): the ids of sensitive cards. */
export function makeClosed({ db, now = Date.now, artifact = () => null, sensitive = () => [] }) {
  // by: who closed it, 'you' or 'claude'. doc: { pane, cords, controls }, controls being those that its cords went into on other cards, by card.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_closed (email TEXT NOT NULL, board TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, doc TEXT NOT NULL,
      PRIMARY KEY (email, card)) WITHOUT ROWID`);
  const q = {
    add: db.prepare('INSERT OR REPLACE INTO desk_closed (email, board, card, at, by, doc) VALUES (?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM desk_closed WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT * FROM desk_closed WHERE email = ? AND board = ? ORDER BY at DESC, card'),
    docs: db.prepare('SELECT doc FROM desk_closed WHERE email = ?'),
    ids: db.prepare('SELECT card FROM desk_closed WHERE email = ?'),
    doc: db.prepare('UPDATE desk_closed SET doc = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_closed WHERE email = ? AND card = ?'),
    board: db.prepare('DELETE FROM desk_closed WHERE email = ? AND board = ?'),
    side: db.prepare('SELECT card FROM desk_closed WHERE email = ? AND board = ? AND by = ? ORDER BY at DESC, card'),
  };

  /** Cards went off a board. was: its layout before. ids: those that are on no board now. */
  function took(e, board, was, ids, by) {
    const gone = new Set(ids),
      panes = was.panes.filter((p) => gone.has(p.id)),
      t = now();
    // A stack that was taken apart has nothing to bring back: its cards are still there, or went by themselves before.
    const holds = (f, seen = new Set()) =>
      panes.some(
        (p) => p.folder === f.id && !seen.has(p.id) && (!isFolder(p) || !!p.board || holds(p, seen.add(p.id))),
      );
    for (const p of panes) {
      if (isFolder(p) && !p.board && !holds(p)) continue;
      const cords = was.cables.filter((c) => at(c, p.id)),
        controls = {};
      for (const c of cords) {
        const to = c.to !== p.id && was.panes.find((x) => x.id === c.to),
          one = to?.controls?.find((x) => x.name === c.in);
        if (one) (controls[to.id] ||= []).push(one);
      }
      q.add.run(
        e,
        board,
        p.id,
        t,
        by,
        JSON.stringify({ pane: askAgain({ panes: [off(p)] }).panes[0], cords, controls }),
      );
    }
    const over = q.side.all(e, board, by).slice(MOST_CLOSED),
      held = new Set(over.length ? sensitive(e) : []);
    for (const r of over) if (!held.has(r.card)) q.drop.run(e, r.card);
  }
  /** Cards are on a board again. now: its layout. Cords to one that's still closed wait there, so the order they come back in doesn't matter. */
  function back(e, board, layout, ids) {
    for (const id of ids) {
      const r = q.get.get(e, id);
      if (!r) continue;
      q.drop.run(e, id);
      if (r.board !== board) continue;
      for (const c of JSON.parse(r.doc).cords) {
        const other = cardAt(c.from) === id ? cardAt(c.to) : cardAt(c.from),
          o = !layout.panes.some((p) => p.id === other) && q.get.get(e, other);
        if (!o || o.board !== board) continue;
        const doc = JSON.parse(o.doc);
        if (doc.cords.some((x) => sameCord(x, c))) continue;
        const one =
          (c.to === id && layout.panes.find((p) => p.id === id)?.controls?.find((x) => x.name === c.in)) ||
          JSON.parse(r.doc).pane.controls?.find((x) => c.to === id && x.name === c.in);
        if (one) (doc.controls[id] ||= []).push(one);
        doc.cords.push(c);
        q.doc.run(JSON.stringify(doc), e, other);
      }
    }
  }
  const who = (email) => String(email).toLowerCase();
  /** What was closed on a board, the last first: [{ at, by, pane, cords, controls }]. Those closed at once have the same at. */
  const list = (email, board) =>
    q.all.all(who(email), String(board)).map((r) => ({ at: r.at, by: r.by, ...JSON.parse(r.doc) }));
  /** The same to show and bring back: a custom card whose code was changed while it was closed has the name and ports of now. */
  const shown = (email, board) =>
    list(email, board).map((r) => {
      const a = r.pane.app === 'made' && artifact(who(email), r.pane.made);
      return a ? { ...r, pane: { ...r.pane, ...a } } : r;
    });
  /** The ids of everything closed, on any board. */
  const ids = (email) => new Set(q.ids.all(who(email)).map((r) => r.card));
  /** Every closed card itself, on any board. */
  const panes = (email) => q.docs.all(who(email)).map((r) => JSON.parse(r.doc).pane);
  /** Take cards out of it, for good. Answers which of them were in it. */
  function forget(email, board, cards) {
    const e = who(email),
      mine = cards.filter((id) => q.get.get(e, id)?.board === board);
    for (const id of mine) q.drop.run(e, id);
    return mine;
  }
  return {
    took,
    back,
    list,
    shown,
    ids,
    panes,
    forget,
    gone: (e, board) => {
      q.board.run(e, board);
    },
  };
}
