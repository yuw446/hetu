// The Pure Data patches in Fran's Pd cards (desk/sound/pd.js): each card's files, as text. They're only kept and given back
// here; a patch runs in the browser. A card that's gone from every board keeps its patch for a month, and for as long as it's among a board's closed cards.
import { MAX_PATCH, patchFiles } from '../../desk/sound/pd-patch.js';

const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/,
  MONTH = 30 * 24 * 3600 * 1000,
  MAX_CARDS = 300;
export const MAX_DOC = MAX_PATCH * 4; // bytes, unpacked

export function makePatches({ db, desk, now = Date.now }) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_patches (email TEXT NOT NULL, card TEXT NOT NULL, doc TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (email, card));`,
  );
  const q = {
    get: db.prepare('SELECT doc FROM desk_patches WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card, updated_at FROM desk_patches WHERE email = ?'),
    save: db.prepare(
      'INSERT INTO desk_patches (email, card, doc, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at',
    ),
    drop: db.prepare('DELETE FROM desk_patches WHERE email = ? AND card = ?'),
    people: db.prepare('SELECT DISTINCT email FROM desk_patches'),
  };
  const who = (email) => String(email).toLowerCase();
  /** Forget patches whose card has been on no board for a month since they were saved. */
  function tidy(e) {
    const on = desk.near(e);
    for (const r of q.all.all(e)) if (!on.has(r.card) && r.updated_at < now() - MONTH) q.drop.run(e, r.card);
  }
  /** The same for everyone, once a day: so it doesn't wait until they next save one. */
  function tidyAll() {
    for (const { email } of q.people.all())
      try {
        tidy(email);
      } catch (err) {
        console.error('Pd patches', String(err?.message || err));
      }
  }
  function get(email, card) {
    const r = q.get.get(who(email), String(card));
    return r ? { status: 200, ...JSON.parse(r.doc) } : { status: 404, error: 'There’s no patch in this card yet.' };
  }
  function put(email, card, body) {
    const e = who(email);
    if (!CARD.test(card)) return { status: 400, error: 'That isn’t a card.' };
    const held = desk.locks?.card(e, card);
    if (held) return held;
    const doc = patchFiles(body?.files, String(body?.main ?? ''));
    if (doc.problem) return { status: 400, error: doc.problem };
    if (!q.get.get(e, card)) {
      tidy(e);
      if (q.all.all(e).length >= MAX_CARDS) return { status: 400, error: `${MAX_CARDS} patches is the most.` };
    }
    q.save.run(e, card, JSON.stringify(doc), now());
    desk.asked?.(e, card); // it's part of the board's versions
    return { status: 200 };
  }
  return { get, put, tidyAll };
}
