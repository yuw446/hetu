// The cards that a chat's agent added itself, which it may suggest taking off again. A built-in card's removal needs the owner's yes in every other
// case (RULES.remove in access.js), so an agent that added a card by mistake, or twice, would have to leave it to them.
//
// Only what is as the chat left it: each card has a mark of its settings, what it's asked and its cords, and once the owner changes one of those it's
// theirs. What the chat's own later steps do to it doesn't count. Moving it or folding it doesn't either. A card that has run, that has anything said
// in its own chat, or whose kind keeps things that a mark can't see (a note's text, a recording, a file, a phone's place), is never taken off this way.
//
// Which chat is at work is said by board-play.js, around each step, and never by the step itself: a call through the MCP belongs to no chat.
import crypto from 'node:crypto';

const KEEPS = 7 * 86_400_000,
  /** What isn't a change: where it is and how it's folded. The controls follow the cords, which count by themselves. */
  PLACE = new Set([
    'x',
    'y',
    'w',
    'h',
    'fits',
    'collapsed',
    'sockets',
    'folded',
    'column',
    'arrange',
    'open',
    'view',
    'controls',
  ]),
  /** Kinds all of whose contents are in their settings, prompt and cords. A new kind isn't one until it's put here. */
  PLAIN = new Set(
    'filter slider wave range midi piano osc env tone scope spectrum volume ai loop ask route button timer chain enter leave usage paint records'.split(
      ' ',
    ),
  );
export const NOT_OWN =
  'From here you can take off a custom card, and a built-in card that you added in this chat, as long as Fran hasn’t changed it, run it, written in its chat or plugged anything into it since. Fran closes the others on the desk.';

/** words(email, want): access.js, null when a card can't be taken off at all, as when it's locked or at work. asks(email): Map(card → its prompt). state(email, board): ai.js. said(email, card): whether its own chat has anything in it. */
export function makeOwnCards({
  db,
  desk,
  words,
  asks = () => new Map(),
  state = () => null,
  said = () => false,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_own_cards (email TEXT NOT NULL, chat TEXT NOT NULL, board TEXT NOT NULL, card TEXT NOT NULL,
      stamp TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, chat, card)) WITHOUT ROWID`);
  const q = {
    all: db.prepare('SELECT * FROM desk_own_cards WHERE email = ? AND chat = ? AND board = ? AND at > ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_own_cards (email, chat, board, card, stamp, at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    mark: db.prepare('UPDATE desk_own_cards SET stamp = ? WHERE email = ? AND chat = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_own_cards WHERE email = ? AND chat = ? AND card = ?'),
    old: db.prepare('DELETE FROM desk_own_cards WHERE at <= ?'),
  };
  let at = null; // { email, chat } while a chat's step is done
  /** A card as it is, or '' when it isn't on that board. */
  function stampOf(e, board, card) {
    const layout = desk.list(e).find((b) => b.id === board)?.layout,
      p = layout?.panes.find((x) => x.id === card);
    if (!p) return '';
    const is = [
      Object.entries(p)
        .filter(([k]) => !PLACE.has(k))
        .sort(([a], [z]) => (a < z ? -1 : 1)),
      asks(e).get(card) || '',
      layout.cables
        .filter((c) => c.from === card || c.to === card)
        .map((c) => JSON.stringify([c.from, c.out, c.to, c.in]))
        .sort(),
    ];
    return crypto.createHash('sha256').update(JSON.stringify(is)).digest('hex');
  }
  /** The chat's cards on this board that are as it left them. */
  const untouched = (e, chat, board) =>
    q.all.all(e, chat, board, now() - KEEPS).filter((r) => r.stamp === stampOf(e, board, r.card));
  /** act(), one step of this chat's, which answers as the MCP's tools do. It may not wait for anything. */
  function during(email, chat, board, tool, act) {
    const e = String(email).toLowerCase(),
      was = untouched(e, chat, board),
      before = at;
    let got;
    at = { email: e, chat };
    try {
      got = act();
    } finally {
      at = before;
    }
    if (got?.status !== 200) return got;
    for (const { card } of was) {
      const stamp = stampOf(e, board, card);
      if (stamp) q.mark.run(stamp, e, chat, card);
      else q.drop.run(e, chat, card);
    }
    if (tool === 'board_add_card' && got.card) {
      q.old.run(now() - KEEPS);
      q.put.run(e, chat, board, got.card, stampOf(e, board, got.card), now());
    }
    return got;
  }
  /** Whether the card did something: it's at work or waits, or it has an answer, a picture or a problem to show. */
  const ran = (e, board, card) => {
    const s = state(e, board)?.cards?.find((c) => c.card === card);
    return (
      !!s && !!(s.state !== 'idle' || s.answer || s.answeredAt || s.problem || s.way || s.asking?.length || s.loop?.n)
    );
  };
  /** Whether the chat at work may take this card off. */
  function may(email, { board, card }) {
    const e = String(email).toLowerCase();
    if (at?.email !== e || !untouched(e, at.chat, board).some((r) => r.card === card)) return false;
    const p = desk
      .list(e)
      .find((b) => b.id === board)
      .layout.panes.find((x) => x.id === card);
    return PLAIN.has(p.app) && !ran(e, board, card) && !said(e, card) && !!words(e, { rule: 'remove', board, card });
  }
  return { during, may, no: () => (at ? NOT_OWN : '') };
}
