// Leave for an agent to press Make on Video cards, given by the person who pays, for a while (shots.js makes the clips).
//
// - It's off until they turn it on. Only the desk page gives it, after a check that it's really them (check.js). No tool of the MCP does.
// - It's for one connection (conn, from the sign-in's token), like trust (trust.js): every chat of one Claude account comes through one.
//   One connection at a time has it.
// - It holds an amount and an end, a day away at most. What its clips cost, or may cost while they're being made, counts against the amount.
//   The person's own limit for 24 hours holds as well, and an agent changes neither.
// - It ends when the person ends it, signs out, or pauses the agent, and when the connection ends. It's looked up again for each press, so
//   that's at once. A clip that's being made by then is finished: it's paid for.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';

export const HOURS = [1, 4, 24];
const CONN = /^c-[0-9a-f]{16}$/; // 'old', 'legacy' and 'token' stand for more than one connection
const HOUR = 3600_000;

/** agents(email): the connections that may be given it now, none that's paused or gone: [{ conn, name }]. used(email, id): what its clips came to. */
export function makeLeave({ db, agents = () => [], used, most: highest, trail = NO_TRAIL, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_shot_leave (email TEXT PRIMARY KEY, id TEXT NOT NULL, conn TEXT NOT NULL, most REAL NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL)',
  );
  const q = {
    get: db.prepare('SELECT * FROM desk_shot_leave WHERE email = ?'),
    put: db.prepare('INSERT INTO desk_shot_leave (email, id, conn, most, at, until) VALUES (?, ?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_shot_leave WHERE email = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error });
  const known = (email) => agents(who(email)).filter((a) => CONN.test(a.conn));
  /** The one that's on, or null. What has run out, or whose agent is paused or gone, goes for good, so nothing later brings it back. */
  function on(email) {
    const r = q.get.get(who(email));
    if (!r) return null;
    const agent = known(r.email).find((a) => a.conn === r.conn);
    if (r.until > now() && agent) return { ...r, name: agent.name, spent: used(r.email, r.id) };
    q.drop.run(r.email);
    trail.tell(
      { do: 'clips-leave-ended', who: r.email, to: r.conn, leave: r.id, why: agent ? 'time' : 'agent' },
      'grant',
    );
    return null;
  }
  /** For the card: the one that's on, and who could be given it. */
  function shown(email) {
    const r = on(email);
    return {
      leave: r && { id: r.id, name: r.name, most: r.most, spent: r.spent, until: r.until },
      agents: known(email),
    };
  }
  /** Give it: { conn, most, hours }. said: more for the trail's entry. */
  function give(email, b, said = {}) {
    const e = who(email),
      most = Math.round(b?.most * 100) / 100;
    if (typeof b?.most !== 'number' || !(most > 0 && most <= highest))
      return no(400, `Choose an amount up to $${highest}.`);
    if (!HOURS.includes(b.hours)) return no(400, `Choose ${HOURS.join(', ')} hours.`);
    if (!known(e).some((a) => a.conn === b.conn)) return no(409, 'That AI isn’t connected now, or you paused it.');
    if (on(e)) return no(409, 'An AI may press Make already. End that first.');
    const r = { id: crypto.randomBytes(8).toString('hex'), at: now(), until: now() + b.hours * HOUR };
    trail.act({ do: 'clips-leave', who: e, to: b.conn, leave: r.id, dollars: most, hours: b.hours, ...said }, 'grant');
    q.put.run(e, r.id, b.conn, most, r.at, r.until);
    return { status: 200 };
  }
  /** End it. id: only that one, conn: only if it's that connection's. */
  function end(email, { id, conn, why = 'person' } = {}) {
    const r = q.get.get(who(email));
    if (r && (!id || r.id === id) && (!conn || r.conn === conn)) {
      q.drop.run(r.email);
      trail.tell({ do: 'clips-leave-ended', who: r.email, to: r.conn, leave: r.id, why }, 'grant');
    }
    return { status: 200 };
  }
  return { on, shown, give, end };
}
