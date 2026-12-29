// How often one agent may put words of its own on the owner's boards unasked: work orders (wish-plant.js) and what else goes by the same count. What it
// left counts for a day, also once the owner took it off, and the same words don't come back to the same place for a month, from any agent.
// Only a mark of the words is kept here (a hash), never the words.
import crypto from 'node:crypto';

const DAY = 86_400_000,
  KEPT = 30 * DAY;
export const A_DAY = 20; // for each connection, everything together

export function makeAgentTries({ db, now = Date.now }) {
  // at_id: what it was about, such as the board.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_agent_tries (email TEXT NOT NULL, conn TEXT NOT NULL, at_id TEXT NOT NULL, mark TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_agent_tries_email ON desk_agent_tries (email, at);`);
  const q = {
      add: db.prepare('INSERT INTO desk_agent_tries (email, conn, at_id, mark, at) VALUES (?, ?, ?, ?, ?)'),
      count: db.prepare('SELECT count(*) AS n FROM desk_agent_tries WHERE email = ? AND conn = ? AND at > ?'),
      same: db.prepare('SELECT 1 FROM desk_agent_tries WHERE email = ? AND at_id = ? AND mark = ? AND at > ?'),
      old: db.prepare('DELETE FROM desk_agent_tries WHERE at <= ?'),
    },
    lower = (email) => String(email).toLowerCase(),
    // Capitals, spaces and signs make no other words of them.
    markOf = (email, words) =>
      crypto
        .createHash('sha256')
        .update(
          `${lower(email)}\n${words
            .normalize('NFKC')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .trim()}`,
        )
        .digest('hex');
  /** Why not, or ''. */
  function refuses(email, conn, id, words) {
    if (q.same.get(lower(email), id, markOf(email, words), now() - KEPT))
      return 'The same words were left there before. Don’t leave them again, also if Fran took them off.';
    if (q.count.get(lower(email), String(conn), now() - DAY).n >= A_DAY)
      return `That’s ${A_DAY} today, the most for one agent. Leave the rest for tomorrow, or tell Fran in your chat.`;
    return '';
  }
  function left(email, conn, id, words) {
    q.old.run(now() - KEPT);
    q.add.run(lower(email), String(conn), id, markOf(email, words), now());
  }
  return { refuses, left };
}
