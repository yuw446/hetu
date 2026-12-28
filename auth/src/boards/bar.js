// What a person keeps in Hetu's own bar besides values (pinned.js): cards, as a way to them, and whether the shield of the agents they trust and the
// tokens used are there (desk/boards/readouts.js, trust.js, usage.js).
//
// - Only the desk page changes it. No tool of the MCP does, or reads it: no agent is told whether it's trusted, so neither whether that's hidden.
// - A pinned card is its icon and a name the person saw, and may have changed, when they pinned it. Nothing a card says or is called later gets into the bar.
// - It's in tables of its own: not in the layout, so not in a board's file, a copy, its history or the graph.
// - What says that something is open or stopped can't be taken out (desk/boards/bar-rules.js), and a pinned card can't wear its icon.
// - The shield is taken out for the trusts there are then, by their own ids. Any other trust, the same agent's given again too, brings it back.
import crypto from 'node:crypto';
import { isIcon } from '../../desk/cards/dress.js';
import { MOST_CARDS, OWN_SIGNS, nameOf } from '../../desk/boards/bar-rules.js';

const DAY = 24 * 3600_000;
const bad = (error, status = 400) => ({ status, error });

/** trusts(email): the ids of the trusts there are now. */
export function makeBar({ db, desk, trusts = () => [], now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_bar (email TEXT NOT NULL, card TEXT NOT NULL, place INTEGER NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, gone_at INTEGER, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_bar_out (email TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (email, what));`);
  const q = {
    all: db.prepare('SELECT * FROM desk_bar WHERE email = ? ORDER BY place, rowid'),
    add: db.prepare('INSERT OR REPLACE INTO desk_bar (email, card, place, name, icon) VALUES (?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_bar WHERE email = ? AND card = ?'),
    name: db.prepare('UPDATE desk_bar SET name = ? WHERE email = ? AND card = ?'),
    place: db.prepare('UPDATE desk_bar SET place = ? WHERE email = ? AND card = ?'),
    gone: db.prepare('UPDATE desk_bar SET gone_at = ? WHERE email = ? AND card = ?'),
    outs: db.prepare('SELECT what FROM desk_bar_out WHERE email = ?'),
    out: db.prepare('INSERT OR IGNORE INTO desk_bar_out (email, what) VALUES (?, ?)'),
    back: db.prepare('DELETE FROM desk_bar_out WHERE email = ? AND what = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  /** The board of each of this person's cards. */
  const cardsOf = (e) => new Map(desk.look(e).flatMap((b) => b.layout.panes.map((p) => [p.id, b.id])));

  /** A card that's gone takes its pin along, after a day, so that undo or a move to another board brings it back. */
  function sweep(e, cards = cardsOf(e)) {
    return q.all.all(e).filter((r) => {
      if (r.gone_at && r.gone_at < now() - DAY) {
        q.drop.run(e, r.card);
        return false;
      }
      if (cards.has(r.card)) {
        if (r.gone_at) q.gone.run(null, e, r.card);
        return true;
      }
      if (!r.gone_at) q.gone.run(now(), e, r.card);
      return false;
    });
  }
  desk.onChange((email) => {
    const e = who(email);
    if (q.all.all(e).length) sweep(e);
  }, 'acts');

  /** { cards: [{ card, board, name, icon }], out: { tokens, trust: [ids] } }: the pinned cards in order, and what was taken out. */
  function list(email) {
    const e = who(email),
      cards = q.all.all(e).length ? cardsOf(e) : null,
      outs = q.outs.all(e).map((r) => r.what),
      gone = outs.filter((w) => w !== 'tokens');
    let kept = [];
    if (gone.length) {
      const live = trusts(e);
      for (const id of gone)
        if (live.includes(id)) kept.push(id);
        else q.back.run(e, id);
    }
    return {
      cards: cards
        ? sweep(e, cards).map((r) => ({ card: r.card, board: cards.get(r.card), name: r.name, icon: r.icon }))
        : [],
      out: { tokens: outs.includes('tokens'), trust: kept },
    };
  }
  /** Stands for all of it, for a page to notice a change by. '' for a bar as it was at first. */
  const revOf = (all) =>
      !all.cards.length && !all.out.tokens && !all.out.trust.length
        ? ''
        : crypto.createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 12),
    rev = (email) => revOf(list(email));
  /** All of it as the page gets it, with that. */
  const told = (email) => {
    const all = list(email);
    return { ...all, rev: revOf(all) };
  };
  const answer = (e) => ({ status: 200, bar: told(e) });

  function pin(email, b) {
    const e = who(email),
      card = String(b?.card),
      name = nameOf(b?.name),
      cards = cardsOf(e);
    if (!cards.has(card)) return bad('That card isn’t there any more.', 404);
    if (!name) return bad('A pinned card needs a name.');
    const all = sweep(e, cards);
    if (all.some((r) => r.card === card)) return answer(e);
    if (all.length >= MOST_CARDS) return bad(`Hetu’s bar holds ${MOST_CARDS} cards. Take one out first.`, 409);
    q.add.run(
      e,
      card,
      Math.max(0, ...all.map((r) => r.place)) + 1,
      name,
      isIcon(b.icon) && !OWN_SIGNS.has(b.icon) ? b.icon : 'pin',
    );
    return answer(e);
  }
  /** Renames one ({ card, name }), moves it ({ card, by: 1 or -1 }), or takes the tokens or the shield out or puts it back ({ what, on }). */
  function change(email, b) {
    const e = who(email);
    if (b?.what !== undefined) {
      if (!['tokens', 'trust'].includes(b.what) || typeof b.on !== 'boolean')
        return bad('Send { "what": "tokens" } or "trust", with "on".');
      const ids = b.what === 'tokens' ? ['tokens'] : b.on ? list(e).out.trust : trusts(e);
      for (const id of ids) (b.on ? q.back : q.out).run(e, id);
      return answer(e);
    }
    const all = sweep(e),
      i = all.findIndex((r) => r.card === String(b?.card));
    if (i < 0) return bad('That isn’t pinned any more.', 404);
    if (b.name !== undefined) {
      const name = nameOf(b.name);
      if (!name) return bad('A pinned card needs a name.');
      q.name.run(name, e, all[i].card);
    }
    if ((b.by === 1 || b.by === -1) && all[i + b.by]) {
      all.splice(i + b.by, 0, ...all.splice(i, 1));
      all.forEach((r, n) => q.place.run(n + 1, e, r.card));
    }
    return answer(e);
  }
  function unpin(email, b) {
    const e = who(email);
    q.drop.run(e, String(b?.card));
    return answer(e);
  }
  return { list, told, rev, pin, change, unpin };
}
