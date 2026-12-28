// Pasting the settings of one custom card into others (desk/custom/paste-names.js has the rules): the desk's own page asks what would come along (look), does it
// (paste) and takes it back (undo). No agent's tool reaches any of it, and no card's code.
//
// - Both cards have to be on this person's boards. A sensitive one gives nothing and gets nothing, since what's in it would leave its lock.
// - What a card had before is kept as an older save first. Without room for that nothing changes.
// - The marks that keep a card's content from agents, or say that it's from outside or a stranger's, go along with it, as for a copy (boards/copies.js).
//   They stay when it's taken back. Nothing that was allowed goes along, nor its storage (made-room.js).
import crypto from 'node:crypto';
import { joined, meets, namesOf, told } from '../../desk/custom/paste-names.js';

const MOST_CARDS = 100;
const bad = (error, status = 400) => ({ status, error });
const sumOf = (state, names) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(names.map((n) => [n, state && Object.hasOwn(state, n) ? state[n] : null])))
    .digest('hex')
    .slice(0, 32);
class No extends Error {}

export function makePaste({ db, desk, made, uses = null }) {
  const who = (email) => String(email).toLowerCase();
  /** Every card in it, or what's in the way: { from, state, to: [{ id, on, state }] } or { no }. */
  function both(e, body) {
    const ids = [...new Set(Array.isArray(body?.to) ? body.to.map(String) : [])].filter((id) => id !== body?.from),
      from = String(body?.from ?? ''),
      on = made.onCard(e, from),
      locked = new Set(desk.locks.list(e));
    if (!on) return { no: bad('The card you copied from isn’t on a board any more.', 404) };
    if (!ids.length || ids.length > MOST_CARDS) return { no: bad(`Settings go to 1 to ${MOST_CARDS} cards at once.`) };
    if (locked.has(from)) return { no: bad('A sensitive card’s settings stay in it.', 403) };
    if (ids.some((id) => locked.has(id))) return { no: bad('Settings aren’t pasted into a sensitive card.', 403) };
    const to = ids.map((id) => ({ id, on: made.onCard(e, id), state: made.card(e, id).state }));
    if (to.some((c) => !c.on)) return { no: bad('One of those cards isn’t on a board any more.', 404) };
    const { state } = made.card(e, from);
    if (state === null) return { no: bad('That card hasn’t saved any settings yet.', 409) };
    if (!namesOf(state))
      return { no: bad('That card doesn’t keep its settings by name, so they can’t be pasted into another.', 409) };
    return { on, from, state, to };
  }
  /** What would come along: { rows: [{ name, text, size, why, comes, same, kind, none, was? }] }, the numbers being how many of the cards. was: what it is there now, for one card. */
  function look(email, body) {
    const b = both(who(email), body);
    if (b.no) return b.no;
    const each = b.to.map((c) => meets(b.state, c.state, c.on.id === b.on.id));
    const rows = namesOf(b.state).map((name) => {
      const n = (is) => each.filter((m) => m[name] === is).length,
        old = b.to.length === 1 && b.to[0].state;
      return {
        name,
        ...told(name, b.state[name]),
        comes: n('comes'),
        same: n('same'),
        kind: n('kind'),
        none: n('none'),
        ...(old && Object.hasOwn(old, name) ? { was: told(name, old[name]).text } : {}),
      };
    });
    return { status: 200, rows, empty: b.to.filter((c) => c.state === null && c.on.id !== b.on.id).length };
  }
  /** Do it for the names they ticked. Answers { cards: [{ id, n, names, sum }] }: which older save holds what each had (0: nothing), and what tells whether it changed since. */
  function paste(email, body) {
    const e = who(email),
      b = both(e, body);
    if (b.no) return b.no;
    const asked = new Set(Array.isArray(body.names) ? body.names.map(String) : []),
      cards = [];
    return all(() => {
      for (const c of b.to) {
        const m = meets(b.state, c.state, c.on.id === b.on.id),
          names = Object.keys(m).filter((n) => m[n] === 'comes' && asked.has(n));
        if (!names.length) continue;
        const next = joined(b.state, c.state, names);
        cards.push({ id: c.id, n: put(e, c.id, next), names, sum: sumOf(next, names) });
      }
      const ids = cards.map((c) => c.id);
      along(e, b.from, ids);
      if (ids.length) desk.heard(e);
      return { status: 200, cards };
    });
  }
  /** Take it back, or do it again: each card gets what it had under those names, and keeps whatever else changed since. Nothing is done when one of those names changed. */
  function undo(email, body) {
    const e = who(email),
      asked = Array.isArray(body?.cards) ? body.cards.slice(0, MOST_CARDS) : [],
      locked = new Set(desk.locks.list(e)),
      cards = [];
    if (!asked.length) return bad('There’s nothing to take back.');
    for (const c of asked) {
      const id = String(c?.id ?? ''),
        names = Array.isArray(c?.names) ? c.names.map(String) : [],
        { state } = made.card(e, id);
      if (locked.has(id)) return bad('One of those cards is sensitive now.', 403);
      if (!made.onCard(e, id) || sumOf(state, names) !== c.sum) return { status: 200, changed: true };
      const was = c.n ? made.savedAs(e, id, Number(c.n)) : null;
      if (c.n && was === undefined) return bad('What a card had before isn’t kept any more.', 409);
      const next = { ...state };
      for (const n of names) delete next[n];
      const back = joined(was, next, names);
      cards.push({ id, names, back: was === null && !Object.keys(back).length ? null : back });
    }
    return all(() => ({
      status: 200,
      cards: cards.map(({ id, names, back }) => ({ id, n: put(e, id, back), names, sum: sumOf(back, names) })),
    }));
  }
  /** The marks of the card it comes from go to these too. */
  function along(e, from, ids) {
    desk.alike(
      e,
      ids.map((id) => [from, id]),
    );
    if (strange(e, from)) desk.markGiven(e, ids);
    if (uses?.outside(e, from)) for (const id of ids) uses.mark(e, id);
  }
  const strange = (e, id) => {
    const theirs = desk.given(
      e,
      new Set(
        made
          .list(e)
          .filter((a) => a.given)
          .map((a) => a.id),
      ),
    );
    return desk.list(e).some((b) => b.layout.panes.some((p) => p.id === id && theirs.card(p, b)));
  };
  function put(e, id, state) {
    const r = made.replace(e, id, state);
    if (r.error) throw new No(r.error);
    return r.n;
  }
  /** Every card or none. */
  function all(go) {
    db.exec('SAVEPOINT pasting');
    try {
      const r = go();
      db.exec('RELEASE pasting');
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO pasting; RELEASE pasting');
      if (err instanceof No) return bad(err.message, 409);
      throw err;
    }
  }
  return { look, paste, undo, along, strange, sumOf };
}
