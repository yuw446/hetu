// What each cord into a custom card has brought so far, as shapes (desk/custom/fits.js): names and kinds, never what's in them. The open page learns them
// and compares (desk/custom/made-fits.js); this only keeps them, so another device knows them too. They go when what the card saved goes.
import { readShape } from '../../desk/custom/fits.js';

const MOST = 8000, // characters, for one card
  CORDS = 24;
const KEY = /^[a-z][a-z0-9_]{0,19} [a-z0-9-]{1,40} \d{1,2}$/; // "inlet card nth", as made-fits.js names a cord

/** What a page sent or what was kept: { key: { s: shape, n: how many texts, v: the version of the code that gave them } }, with only what belongs in it. */
export function readShapes(x) {
  const out = {};
  for (const [key, r] of Object.entries(x && typeof x === 'object' ? x : {}).slice(-CORDS)) {
    const s = KEY.test(key) && readShape(r?.s);
    if (!s) continue;
    const whole = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);
    out[key] = { s, n: Math.min(99, whole(r.n)), v: whole(r.v) };
  }
  return out;
}

export function makeShapes({ db }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_made_shapes (email TEXT NOT NULL, card TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (email, card))',
  );
  const q = {
    get: db.prepare('SELECT doc FROM desk_made_shapes WHERE email = ? AND card = ?'),
    put: db.prepare('INSERT OR REPLACE INTO desk_made_shapes (email, card, doc) VALUES (?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_made_shapes WHERE email = ? AND card = ?'),
  };
  return {
    get: (e, card) => JSON.parse(q.get.get(e, card)?.doc || '{}'),
    put(e, card, shapes) {
      const doc = JSON.stringify(readShapes(shapes));
      if (doc.length <= MOST) q.put.run(e, card, doc);
    },
    drop: (e, card) => {
      q.drop.run(e, card);
    },
  };
}
