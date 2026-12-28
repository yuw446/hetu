// Where a board came from, and which card is which between two copies of it.
//
// A copy gets ids of its own, so a file carries tags instead (boardfile.js): random, made only for sharing, and the first time a
// board is. A card keeps its tag in every copy, and in copies of those. A board has its own, and a copy remembers the tag and the
// version of the one it was made from.
//
// Whoever writes a file can put any tag in it. So a tag only says what to compare with what. It proves nothing about who made a
// file, and nothing may be allowed because of one.
import crypto from 'node:crypto';

export const TAG = /^[a-f0-9]{32}$/;

export function makeOrigins({ db, now = Date.now }) {
  // kind: 'board' or 'card'. A deleted card's tag stays, since going back to a version can bring the card back.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_tags (email TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (email, kind, id));
    CREATE TABLE IF NOT EXISTS desk_origins (email TEXT NOT NULL, board TEXT NOT NULL, tag TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board))`);
  const q = {
    tag: db.prepare('SELECT tag FROM desk_tags WHERE email = ? AND kind = ? AND id = ?'),
    setTag: db.prepare('INSERT OR REPLACE INTO desk_tags (email, kind, id, tag) VALUES (?, ?, ?, ?)'),
    origin: db.prepare('SELECT tag, version, name, by, at FROM desk_origins WHERE email = ? AND board = ?'),
    setOrigin: db.prepare(
      'INSERT OR REPLACE INTO desk_origins (email, board, tag, version, name, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    // A board that's gone, and whose versions are gone too, can't come back.
    prune:
      db.prepare(`DELETE FROM desk_origins AS o WHERE email = ? AND NOT EXISTS (SELECT 1 FROM desk_boards b WHERE b.email = o.email AND b.id = o.board)
      AND NOT EXISTS (SELECT 1 FROM desk_history h WHERE h.email = o.email AND h.board = o.board)`),
  };
  const low = (email) => String(email).toLowerCase();
  /** Its tag, made now if it has none. taken: tags that another card in the same file has already. */
  function tagOf(email, kind, id, taken = new Set()) {
    const have = q.tag.get(low(email), kind, id)?.tag;
    if (have && !taken.has(have)) return have;
    const tag = crypto.randomBytes(16).toString('hex');
    q.setTag.run(low(email), kind, id, tag);
    return tag;
  }
  return {
    tagOf,
    setTag: (email, kind, id, tag) => {
      q.setTag.run(low(email), kind, id, tag);
    },
    /** What a board was made from, as its file said: { tag, version, name, by, at }, or null. */
    of: (email, board) => q.origin.get(low(email), board) || null,
    set(email, board, { tag, version, name, by = '' }) {
      q.prune.run(low(email));
      q.setOrigin.run(low(email), board, tag, version, name, by, now());
    },
  };
}
