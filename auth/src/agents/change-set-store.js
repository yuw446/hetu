// Where change-sets.js keeps the changes of an AI on the MCP that go in as one.

export function makeStore(db, now) {
  // state: on (a part is missing), waits, applied, cancelled, gone. ids: the artifacts. parts: [{ id, card, offer, version, cords, alone }], alone being whether it would have gone in by itself.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_change_sets (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, board TEXT NOT NULL, agent TEXT NOT NULL, ids TEXT NOT NULL,
      parts TEXT NOT NULL, state TEXT NOT NULL, did TEXT NOT NULL DEFAULT '', heard INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_change_sets_email ON desk_change_sets(email, state);`);
  const q = {
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_change_sets (id, email, conn, board, agent, ids, parts, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    open: db.prepare("SELECT * FROM desk_change_sets WHERE email = ? AND state IN ('on', 'waits') ORDER BY at"),
    byId: db.prepare('SELECT * FROM desk_change_sets WHERE email = ? AND id = ?'),
    end: db.prepare('UPDATE desk_change_sets SET state = ?, did = ?, heard = ?, at = ? WHERE id = ?'),
    done: db.prepare("SELECT * FROM desk_change_sets WHERE email = ? AND state = 'applied' AND did != '' AND at > ?"),
    news: db.prepare(
      "SELECT * FROM desk_change_sets WHERE email = ? AND conn = ? AND heard = 0 AND state IN ('applied', 'cancelled', 'gone')",
    ),
    heard: db.prepare('UPDATE desk_change_sets SET heard = 1 WHERE id = ?'),
    old: db.prepare('DELETE FROM desk_change_sets WHERE at < ?'),
  };
  const read = (r) => r && { ...r, ids: JSON.parse(r.ids), parts: JSON.parse(r.parts) },
    keep = (r) =>
      q.put.run(r.id, r.email, r.conn, r.board, r.agent, JSON.stringify(r.ids), JSON.stringify(r.parts), r.state, r.at),
    end = (r, state, { did = '', heard = 0 } = {}) => q.end.run(state, did, heard, now(), r.id);
  return { q, read, keep, end };
}
