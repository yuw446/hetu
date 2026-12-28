// Where on the boards an AI is, by what its call names or gets back: what the icons of who's here (desk/agents/who.js) and the line round the
// board (desk/boards/rim.js) go by. No tool has a rule of its own: a new one is placed by its arguments' names, and
// test/agents/place.test.js fails for one that names a board or a card in a way that isn't known here.
import { safely } from './live.js';

/** How many of a list are looked for. A call may hold a megabyte of made-up ids, and this comes before the tool has looked at them. */
const MOST = 40;
const one = (v) => (typeof v === 'string' && v ? [v.trim()] : []);
const all = (v) => (Array.isArray(v) ? v.slice(0, MOST).flatMap(one) : one(v));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** The arguments that say where a call is, for the test. */
export const NAMED = [
  'board',
  'card',
  'cards',
  'stack',
  'artifact',
  'wish',
  'message',
  'note',
  'cords',
  'plug',
  'unplug',
];
/** The apps whose things have ids like nobody else's, and what a card of one keeps its id in. An item's number could be a box's too. */
const APPS = { pieces: 'piece', garden: 'thought' };

/**
 * { board, card } or null. The board that decides what agents may do isn't told of.
 * open: the board in front of the person, which goes first when a card is on several. wishAt(id): where a wish or a message is, { board, card } or null.
 */
export function placeOf(desk, email, args, result, { open = null, wishAt = () => null } = {}) {
  const a = obj(args),
    r = obj(result),
    boards = desk
      .look(email)
      .filter((b) => !desk.isLocked(email, b.id))
      .sort((x, y) => (y.id === open) - (x.id === open));
  const byId = (id) => boards.find((b) => b.id === id),
    byName = (v) => {
      const w = one(v)[0]?.toLowerCase();
      return (
        w && (boards.find((b) => b.id.toLowerCase() === w) || boards.find((b) => b.name?.trim().toLowerCase() === w))
      );
    };
  // What came back is surer than what was asked: a name can be another board's id, and with none it's the board changed last.
  const wish = [a.wish, a.message].flatMap(one).map(wishAt).find(Boolean),
    first = Array.isArray(r.messages) ? obj(r.messages[0]) : {},
    said = byId(obj(r.board).id) || byId(r.board) || byName(a.board) || byId(first.board) || byId(wish?.board),
    near = said ? [said] : boards;
  const cords = [a.cords, a.plug, a.unplug].flatMap((x) => (Array.isArray(x) ? x.slice(0, MOST) : [])).map(obj),
    cards = [r.card, a.card, a.cards, a.stack, obj(r.where).card, first.card, wish?.card].flatMap(all),
    ends = cords.flatMap((c) => all([c.to, c.from]));
  const on = (is) => {
    for (const b of near) {
      const p = b.layout.panes.find(is);
      if (p) return { board: b.id, card: p.id };
    }
    return null;
  };
  for (const id of cards) {
    const at = on((p) => p.id === id);
    if (at) return at;
  }
  const made = [a.artifact, r.artifact].flatMap(one),
    note = one(a.note)[0],
    at =
      (made.length && on((p) => made.includes(p.made))) ||
      (note && on((p) => p.piece === note)) ||
      (ends.length && on((p) => ends.includes(p.id)));
  return at || (said ? { board: said.id, card: '' } : null);
}

/** The same for a call to an app's own tool, by the ids that the graph reports of it (trail-calls.js): the card that shows that thing. */
export function placeOfThing(desk, email, tool, ids, { open = null } = {}) {
  const key = Object.hasOwn(APPS, String(tool).split('_')[0]) && APPS[String(tool).split('_')[0]];
  if (!key || !Array.isArray(ids) || !ids.length) return null;
  const plain = ids
      .slice(0, MOST)
      .filter((x) => typeof x === 'string')
      .map((x) => x.split(':').at(-1)),
    boards = desk.look(email).filter((b) => !desk.isLocked(email, b.id));
  for (const b of boards.sort((x, y) => (y.id === open) - (x.id === open))) {
    const p = b.layout.panes.find((x) => x[key] && plain.includes(String(x[key])));
    if (p) return { board: b.id, card: p.id };
  }
  return null;
}

/** Tells the open pages where a connection is. Said as a call begins, since some take half a minute, and again with its answer, whether or not
 *  that was a no: it was there either way. Never in the way of the call. */
export function makeSeen({ desk, live, openOn = () => null, wishAt = () => null }) {
  const tell = (email, conn, find) =>
    safely(() => {
      const at = conn && find({ open: openOn(email)?.board ?? null, wishAt: (id) => wishAt(email, id) });
      if (at) live.touched(email, conn, at);
    });
  return {
    call: (email, conn, args, result) => tell(email, conn, (how) => placeOf(desk, email, args, result, how)),
    thing: (email, conn, tool, ids) => tell(email, conn, (how) => placeOfThing(desk, email, tool, ids, how)),
  };
}
