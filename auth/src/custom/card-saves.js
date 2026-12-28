// Older saves of custom cards, so a bad one isn't the end of what was there (desk/custom/around.md, "Older saves"). desk_made_cards (made.js) has what each card
// has now; here is what it had before that, and when a save starts a version of its own.
//
// - by: 'you' (the page saw a press or a key in the card just before it saved), 'itself' (any other save), 'before' (what it had when its code
//   changed) or 'back' (what it had when someone went back to an older one). It only decides what is joined and what goes first: a card's own code can save right after a press, so it never means that they chose this.
// - Saves with 'you' within two minutes are one version, and what was there before the first of them is kept too. 'itself' gets one an hour.
// - An agent reads one only with its owner's yes for that card (agents/histories.js), and none lists or deletes them before that. They go in no board file, pack, copy or duplicate.
// - Someone who has no room left still saves: only the version is left out.
import crypto from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { shapeOf, merged } from '../../desk/custom/fits.js';
import { makeShapes } from './made-shapes.js';

export const JOIN = 2 * 60_000,
  APART = 60 * 60_000,
  MOST = 2_000_000, // bytes of one card's, packed: large saves have fewer. The newest of all, of 'before' and of 'back' stay whatever they take
  KEEP = { you: 45, itself: 5, before: 5, back: 5 }; // 60 in all, as the privacy notice says (terms/privacy.md)

/** full(email, bytes): why this many more bytes don't fit, or ''. */
export function makeCardSaves({ db, now = Date.now, full = () => '' }) {
  // n counts up for each card. made, code: the artifact and the version of its code that saved this (0: not known). at: its last save, since: its first. size: packed.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_data (email TEXT NOT NULL, card TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, since INTEGER NOT NULL, by TEXT NOT NULL,
      made TEXT NOT NULL DEFAULT '', code INTEGER NOT NULL DEFAULT 0, hash TEXT NOT NULL, size INTEGER NOT NULL, doc BLOB NOT NULL, PRIMARY KEY (email, card, n))`);
  const shapes = makeShapes({ db });
  const q = {
    byCode: db.prepare(
      'SELECT doc FROM desk_made_data WHERE email = ?1 AND made = ?2 AND code IN (SELECT value FROM json_each(?3)) ORDER BY at DESC LIMIT 20',
    ),
    lastBefore: db.prepare(
      'SELECT n, code, doc FROM desk_made_data WHERE email = ? AND card = ? AND made = ? AND code > 0 AND code NOT IN (SELECT value FROM json_each(?)) ORDER BY n DESC LIMIT 1',
    ),
    last: db.prepare(
      'SELECT n, at, since, by, made, code, hash, size FROM desk_made_data WHERE email = ? AND card = ? ORDER BY n DESC LIMIT 1',
    ),
    lastBy: db.prepare(
      'SELECT since FROM desk_made_data WHERE email = ? AND card = ? AND by = ? ORDER BY n DESC LIMIT 1',
    ),
    add: db.prepare(
      'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    join: db.prepare(
      'UPDATE desk_made_data SET at = ?, made = ?, code = ?, hash = ?, size = ?, doc = ? WHERE email = ? AND card = ? AND n = ?',
    ),
    trim: db.prepare(
      'DELETE FROM desk_made_data WHERE email = ?1 AND card = ?2 AND by = ?3 AND n NOT IN (SELECT n FROM desk_made_data WHERE email = ?1 AND card = ?2 AND by = ?3 ORDER BY n DESC LIMIT ?4)',
    ),
    sizes: db.prepare('SELECT n, by, size FROM desk_made_data WHERE email = ? AND card = ? ORDER BY n DESC'),
    dropN: db.prepare('DELETE FROM desk_made_data WHERE email = ? AND card = ? AND n = ?'),
    drop: db.prepare('DELETE FROM desk_made_data WHERE email = ? AND card = ?'),
    list: db.prepare(
      'SELECT n, at, by, made, code, hash, size FROM desk_made_data WHERE email = ? AND card = ? ORDER BY n DESC',
    ),
    one: db.prepare('SELECT n, at, by, made, code, doc FROM desk_made_data WHERE email = ? AND card = ? AND n = ?'),
    dropOne: db.prepare(
      'DELETE FROM desk_made_data WHERE email = ?1 AND card = ?2 AND hash = (SELECT hash FROM desk_made_data WHERE email = ?1 AND card = ?2 AND n = ?3)',
    ),
    dropMade: db.prepare('DELETE FROM desk_made_data WHERE email = ? AND made = ?'),
  };
  const hashOf = (state) => crypto.createHash('sha256').update(state).digest('hex');

  /** The oldest go once a card's take more than MOST together. */
  function thin(e, card) {
    let sum = 0;
    const met = new Set();
    for (const [i, r] of q.sizes.all(e, card).entries()) {
      sum += r.size;
      const stays = i === 0 || (['before', 'back'].includes(r.by) && !met.has(r.by));
      met.add(r.by);
      if (sum <= MOST || stays) continue;
      q.dropN.run(e, card, r.n);
      sum -= r.size;
    }
  }
  /** Keep this as a version, unless the newest one is the same. state: as JSON text. */
  function add(e, card, state, { by, made = '', code = 0, at = now() }) {
    const last = q.last.get(e, card),
      hash = hashOf(state);
    if (state === 'null' || last?.hash === hash) return;
    const doc = gzipSync(state);
    if (full(e, doc.length)) return;
    q.add.run(e, card, (last?.n || 0) + 1, at, at, by, made, code, hash, doc.length, doc);
    q.trim.run(e, card, by, KEEP[by]);
    thin(e, card);
  }
  /** A card saved something. had, hadAt: what it had until now, and since when. */
  function saved(e, card, state, { by, made = '', code = 0, had = 'null', hadAt = now() }) {
    if (state === had) return;
    // Not kept until now, or other code saves here for the first time: what was there would be gone for good.
    const last = q.last.get(e, card),
      first = !last || code > last.code || made !== last.made;
    if (first) add(e, card, had, { by: 'before', made: last?.made || made, code: last?.code || 0, at: hadAt });
    if (by === 'you') {
      if (!first && last.by === 'you' && now() - last.since < JOIN && state !== 'null') {
        const doc = gzipSync(state);
        if (!full(e, doc.length - last.size)) {
          q.join.run(now(), made, code, hashOf(state), doc.length, doc, e, card, last.n);
          thin(e, card);
        }
        return;
      }
      add(e, card, had, { by: 'itself', made: last?.made || made, code: last?.code || 0, at: hadAt });
    } else if (!first && now() - (q.lastBy.get(e, card, 'itself')?.since ?? -Infinity) < APART) {
      // One an hour. But the card emptied itself: what it had isn't in a version yet if it came by itself.
      if (state === 'null') add(e, card, had, { by: 'itself', made, code, at: hadAt });
      return;
    }
    add(e, card, state, { by, made, code });
  }
  /** Those of one card, newest first, without what's in them. state: what it has now; the newest that is the same says so (now). */
  function list(e, card, state) {
    const hash = hashOf(state),
      all = q.list.all(e, card),
      same = all.find((r) => r.hash === hash);
    return all.map(({ hash: _, ...r }) => ({ ...r, ...(r.n === same?.n ? { now: true } : {}) }));
  }
  /** One of them: { n, at, by, made, code, state }, state as JSON text, or null. */
  function one(e, card, n) {
    const r = q.one.get(e, card, n);
    return r ? { n: r.n, at: r.at, by: r.by, made: r.made, code: r.code, state: gunzipSync(r.doc).toString() } : null;
  }
  /** Keep what a card has now, before it goes back to an older one. Answers which one holds it: 0 when it has nothing, null when there's no room. */
  function before(e, card, state, { made, code, at }) {
    if (state === 'null') return 0;
    add(e, card, state, { by: 'back', made, code, at });
    const last = q.last.get(e, card);
    return last?.hash === hashOf(state) ? last.n : null;
  }
  /** The shape of what these versions of an artifact's code save, from the newest of its saves on any of this person's cards, or null when there are none. */
  function shapeBy(e, made, codes) {
    return q.byCode
      .all(e, made, JSON.stringify(codes))
      .map((r) => shapeOf(JSON.parse(gunzipSync(r.doc))))
      .reduce((a, b) => (a ? merged(a, b) : b), null);
  }
  /** The newest that a card saved by other code than these versions: { n, code, shape }, or null. */
  function lastBefore(e, card, made, codes) {
    const r = q.lastBefore.get(e, card, made, JSON.stringify(codes));
    return r ? { n: r.n, code: r.code, shape: shapeOf(JSON.parse(gunzipSync(r.doc))) } : null;
  }
  /** Whoever hears that all of a card's went: fn(e, card). */
  let dropped = () => {};
  return {
    onDrop: (fn) => {
      dropped = fn;
    },
    shapes,
    shapeBy,
    lastBefore,
    add,
    saved,
    list,
    one,
    before,
    dropOne: (e, card, n) => q.dropOne.run(e, card, n).changes,
    drop: (e, card) => {
      dropped(e, card);
      shapes.drop(e, card);
      return q.drop.run(e, card).changes;
    },
    dropMade: (e, made) => {
      q.dropMade.run(e, made);
    },
  };
}
