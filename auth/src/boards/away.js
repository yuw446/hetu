// Boards that were closed and are kept, to bring back (desk.js, close and openAgain). Only the boards that come with Hetu are closed like this (ours.js);
// any other board is deleted.
//
// A closed board is on no list of boards: no agent finds it, nothing on it runs, and it doesn't count towards the most a desk can have. What's kept
// beside its cards, its versions and the cards closed on it stay where they are: every clean-up counts its cards (desk.near, desk.all, away.cards), and so does what guards a card from agents.
import { migrate } from '../../desk/boards/layout.js';

export function makeAway({ db, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_away (email TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (email, id))',
  );
  const q = {
    put: db.prepare('INSERT OR REPLACE INTO desk_away (email, id, at, doc) VALUES (?, ?, ?, ?)'),
    get: db.prepare('SELECT * FROM desk_away WHERE email = ? AND id = ?'),
    all: db.prepare('SELECT * FROM desk_away WHERE email = ? ORDER BY at'),
    drop: db.prepare('DELETE FROM desk_away WHERE email = ? AND id = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    out = (r) => {
      const b = JSON.parse(r.doc);
      return { ...b, layout: migrate(b.layout), closedAt: r.at };
    };
  return {
    put: (email, { id, name, position, version, layout, ai }) => {
      q.put.run(who(email), id, now(), JSON.stringify({ id, name, position, version, layout, ...(ai ? { ai } : {}) }));
    },
    get: (email, id) => {
      const r = q.get.get(who(email), String(id));
      return r ? out(r) : null;
    },
    all: (email) => q.all.all(who(email)).map(out),
    /** The ids of the cards on them. */
    cards: (email) => q.all.all(who(email)).flatMap((r) => JSON.parse(r.doc).layout.panes.map((p) => p.id)),
    drop: (email, id) => {
      q.drop.run(who(email), id);
    },
  };
}
