// The pictures of frozen cards (desk/cards/frozen.js): how each looked when it was frozen. A browser takes them, so this keeps only what it's sent, one for a
// card, and gives it back to the person whose card it is. No tool of an agent's reads or changes them.
//
// A picture is a JPEG, PNG or WebP. For one of the desk's own cards, a browser that may not turn a page into one (Safari) sends the drawing itself, an SVG. That one never goes out as an SVG,
// which could run a script when it's opened by its address, but as plain text; the desk shows it in an <img>, where nothing in it runs or loads.
import { kindOf, sizeOf } from './pictures.js';
import { isFrozen } from '../../desk/cards/frozen-rules.js';

const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/,
  WIDEST = 4096,
  COMING = 20,
  SLOW = 10 * 60_000;
export const MOST = 1.5 * 1024 * 1024; // bytes of one, as in desk/cards/frozen.js
const DRAWN = 'text/plain; charset=utf-8';

/** What kind of picture these bytes are, or ''. */
function kind(b) {
  const k = kindOf(b),
    size = k && sizeOf(b);
  if (k) return size && size.w > 0 && size.h > 0 && size.w <= WIDEST && size.h <= WIDEST ? k : '';
  return b.length > 100 && b.toString('latin1', 0, 5) === '<svg ' && b.toString('latin1', b.length - 6) === '</svg>'
    ? DRAWN
    : '';
}

/** noRoom(email, bytes): why that many more don't fit in what this person may keep, or '' (allowance.js). */
export function makeFrozen({ db, desk, now = Date.now, noRoom = () => '' }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_frozen (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (email, card))',
  );
  const q = {
    get: db.prepare('SELECT * FROM desk_frozen WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card, at FROM desk_frozen WHERE email = ?'),
    people: db.prepare('SELECT DISTINCT email FROM desk_frozen'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_frozen (email, card, at, kind, size, bytes) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    drop: db.prepare('DELETE FROM desk_frozen WHERE email = ? AND card = ?'),
    copy: db.prepare(
      'INSERT OR REPLACE INTO desk_frozen (email, card, at, kind, size, bytes) SELECT email, ?3, at, kind, size, bytes FROM desk_frozen WHERE email = ?1 AND card = ?2',
    ),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error }),
    coming = new Map(); // `<email> <card>` → { at, whole, size, parts, began }
  /** Whether it's a custom card. Its page is its author's, and a drawing from there could take for ever to show (desk/cards/frozen.js). */
  const custom = (e, card) => desk.list(e).some((b) => b.layout.panes.some((p) => p.id === card && p.app === 'made'));
  /** One piece of a picture. at: when the card was frozen. from, whole: where the piece goes, and how large it all is. */
  function put(email, card, at, from, whole, bytes) {
    const e = who(email),
      key = `${e} ${card}`;
    if (
      !CARD.test(card) ||
      !isFrozen(at) ||
      !Number.isInteger(whole) ||
      !(whole > 0) ||
      !Number.isInteger(from) ||
      from < 0 ||
      !bytes.length
    )
      return no(400, 'That isn’t a piece of a picture.');
    if (whole > MOST) return no(413, 'That picture is too big.');
    for (const [k, c] of coming) if (c.began < now() - SLOW) coming.delete(k);
    if (from === 0) {
      if (!desk.cardsOn(e).has(card)) return no(404, 'That card isn’t on a saved board.');
      const full = noRoom(e, whole - (q.get.get(e, card)?.size || 0));
      if (full) return no(409, full);
      if (coming.size >= COMING && !coming.has(key))
        return no(429, 'Too many pictures at once. Try again in a moment.');
      coming.set(key, { at, whole, size: 0, parts: [], began: now() });
    }
    const c = coming.get(key);
    if (!c || c.at !== at || c.whole !== whole || c.size !== from || from + bytes.length > whole) {
      coming.delete(key);
      return no(409, 'Start that picture again.');
    }
    c.parts.push(bytes);
    c.size += bytes.length;
    if (c.size < whole) return { status: 200, size: c.size };
    coming.delete(key);
    const all = Buffer.concat(c.parts),
      is = kind(all);
    if (!is || (is === DRAWN && custom(e, card))) return no(400, 'That isn’t a picture Hetu can use.');
    q.put.run(e, card, at, is, all.length, all);
    return { status: 200, size: whole, done: true };
  }
  /** The picture from when it was frozen at this time: { kind, bytes }, or null. */
  function get(email, card, at) {
    const r = q.get.get(who(email), String(card));
    return r && r.at === at ? { kind: r.kind, bytes: Buffer.from(r.bytes) } : null;
  }
  /** A copy of a frozen card is frozen too, and looks the same. */
  const copy = (email, from, to) => {
    q.copy.run(who(email), from, to);
  };
  /** Once a day: forget those of cards that are gone for good, and of cards that run again. */
  function tidy(e) {
    const near = desk.near(e),
      runs = new Set(desk.list(e).flatMap((b) => b.layout.panes.filter((p) => !p.frozen).map((p) => p.id)));
    for (const { card } of q.all.all(e)) if (!near.has(card) || runs.has(card)) q.drop.run(e, card);
  }
  function tidyAll() {
    for (const { email } of q.people.all())
      try {
        tidy(email);
      } catch (err) {
        console.error('frozen cards', String(err?.message || err));
      }
  }
  return { put, get, copy, tidyAll };
}
