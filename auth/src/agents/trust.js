// An agent Fran trusts, so code it writes for a custom card opens without a press in a browser that can't fully
// seal such a card (desk/custom/made.js says which, and why it asks there).
//
// - Only the desk page gives trust or ends it. No tool of the MCP does, and no agent is told whether it's trusted.
// - It's for one connection (conn, from the sign-in's token), not for a program's name. Two Claude Codes are two connections. All
//   chats of one Claude account come through one, so they're trusted together: the desk says so.
// - It's for one browser: that browser keeps the trust's id, and opens a version only when it holds one that covers it.
// - It covers what the connection wrote and writes, and lasts until they end it, signs out or pauses the agent, the connection ends, or it
//   hasn't used the desk for 30 days. It was 2 hours and 12 at most, from then on only: that asked them many times a day.
// - It lets code open, and that's all. A key, a use that costs money or sends something, and code from a stranger's file ask as ever,
//   and so does a card that got something of theirs plugged in since they last said yes to it (desk/custom/made.js).
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';

export const QUIET = 30 * 86_400_000;
const CONN = /^c-[0-9a-f]{16}$/; // 'old', 'legacy' and 'token' stand for more than one connection
const MOST = 20;

/** paused(email, conn): whether they paused it (ai-rules.js), which wins over trust.
 * wary(email, conn, at): whether what it wrote then may follow a connected app's words (app-after.js): that opens with a press.
 * programOf(email, conn): what a connection's program calls itself, or null when there's no such connection now. */
export function makeTrust({
  db,
  programOf,
  paused = () => false,
  wary = () => false,
  trail = NO_TRAIL,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_trust (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, used_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_trust_email ON desk_trust(email)`);
  // What they trusted for 12 hours at most isn't trusted for longer without asking them again.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_trust') WHERE name = 'stays'").get())
    db.exec('DELETE FROM desk_trust; ALTER TABLE desk_trust ADD COLUMN stays INTEGER NOT NULL DEFAULT 1');
  const q = {
    all: db.prepare('SELECT * FROM desk_trust WHERE email = ? ORDER BY at'),
    add: db.prepare('INSERT INTO desk_trust (id, email, conn, at, used_at) VALUES (?, ?, ?, ?, ?)'),
    used: db.prepare('UPDATE desk_trust SET used_at = ? WHERE id = ?'),
    drop: db.prepare('DELETE FROM desk_trust WHERE id = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  /** Whether a connection can be trusted: it has a name of its own, and is still connected. */
  const known = (email, conn) =>
    CONN.test(conn || '') && programOf(who(email), conn) !== null && !paused(who(email), conn);
  /** What's still on. What has run out goes for good, so nothing the connection does later brings it back. */
  function live(email) {
    return q.all.all(who(email)).filter((r) => {
      if (r.used_at + QUIET > now() && known(r.email, r.conn)) return true;
      q.drop.run(r.id);
      return false;
    });
  }
  const shown = (r) => ({ id: r.id, conn: r.conn, name: programOf(r.email, r.conn) || '', at: r.at });

  const list = (email) => live(email).map(shown);
  /** For the desk: who wrote a version, if that connection can be trusted, and the trusts in it. */
  function about(email, { conn, at }) {
    if (!known(email, conn) || wary(who(email), conn, at)) return {};
    return {
      agent: { id: conn, name: programOf(who(email), conn) },
      trusts: live(email)
        .filter((r) => r.conn === conn)
        .map((r) => r.id),
    };
  }
  /** Fran trusts the connection that wrote a version. said: more for the trail's entry. */
  function give(email, conn, said = {}) {
    if (paused(who(email), conn)) return { status: 409, error: 'You paused this agent. Let it call again first.' };
    if (!known(email, conn))
      return { status: 409, error: 'This agent isn’t connected any more, so it can’t be trusted.' };
    const mine = live(email);
    if (mine.length >= MOST) return { status: 409, error: 'That’s a lot of trust at once. End some first.' };
    const r = { id: `t${crypto.randomBytes(8).toString('hex')}`, email: who(email), conn, at: now(), used_at: now() };
    trail.act({ do: 'agent-trusted', who: r.email, to: conn, trust: r.id, ...said }, 'grant');
    q.add.run(r.id, r.email, r.conn, r.at, r.used_at);
    return { status: 200, trust: shown(r) };
  }
  const gone = (r, why) => {
    q.drop.run(r.id);
    trail.tell({ do: 'trust-ended', who: r.email, to: r.conn, trust: r.id, why }, 'grant');
  };
  function end(email, id) {
    const r = q.all.all(who(email)).find((x) => x.id === id);
    if (r) gone(r, 'person');
    return { status: 200 };
  }
  /** One connection's trust ends, because they paused it. */
  function endFor(email, conn, why) {
    for (const r of q.all.all(who(email))) if (r.conn === conn) gone(r, why);
  }
  /** They signed out. */
  function endAll(email) {
    for (const r of q.all.all(who(email))) gone(r, 'signed-out');
  }
  /** The connection used the desk, so what's on goes on. */
  function used(email, conn) {
    for (const r of live(email)) if (r.conn === conn) q.used.run(now(), r.id);
  }
  return { list, about, give, end, endFor, endAll, used };
}
