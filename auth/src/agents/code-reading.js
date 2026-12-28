// Whether the AIs may read Hetu's own code (hetu_code, ../../../src/code/), and how much. The graph has the code; what's asked here is only who may.
//
// - One switch for all of a person's connected AIs and Work chats, in Connected AIs, on until it's turned off. Off counts from the next call.
// - Each connection, and all Work chats together, get HOURLY calls an hour and DAILY characters in 24 hours, so a loop can't carry all of it off unseen.
//   Both are kept, so a restart doesn't begin them anew.
// - The graph asks before each call of a connected AI (trail-calls.js), and doesn't give anything without an answer (../../../src/trail.js).
import { NO_TRAIL } from '../system/trail.js';

const HOUR = 3600_000,
  DAY = 24 * HOUR;
export const CODE_TOOL = 'hetu_code',
  HOURLY = 120,
  DAILY = 3_000_000;
const CHATS = 'chats'; // stands for the Work chats where a connection's id would be
const soon = (ms) => {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min < 100 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.ceil(min / 60)} hours`;
};

/** together(space): every profile of its person, Personal first: the switch is for all of them. told(email): the pages that are open hear of it. */
export function makeCodeReading({
  db,
  trail = NO_TRAIL,
  told = () => {},
  together = (email) => [email],
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_code_off (email TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_code_read (email TEXT NOT NULL, conn TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, conn, id))`);
  const q = {
    off: db.prepare('SELECT at FROM desk_code_off WHERE email = ?'),
    hold: db.prepare('INSERT OR IGNORE INTO desk_code_off (email, at) VALUES (?, ?)'),
    let: db.prepare('DELETE FROM desk_code_off WHERE email = ?'),
    lately: db.prepare('SELECT at, size FROM desk_code_read WHERE email = ? AND conn = ? AND at > ? ORDER BY at'),
    add: db.prepare('INSERT OR IGNORE INTO desk_code_read (email, conn, id, at) VALUES (?, ?, ?, ?)'),
    size: db.prepare('UPDATE desk_code_read SET size = ? WHERE email = ? AND conn = ? AND id = ?'),
    old: db.prepare('DELETE FROM desk_code_read WHERE at <= ?'),
  };
  const all = (email) => together(String(email ?? '').toLowerCase()),
    who = (email) => all(email)[0],
    on = (email) => !q.off.get(who(email));

  /** Why that connection may not read it now: { why, message }, or null. */
  function no(email, conn) {
    if (!on(email))
      return {
        why: 'code-off',
        message:
          'Fran turned off reading Hetu’s code (Connected AIs, “Let AIs read Hetu’s code”), so nothing was read. Only Fran can turn it on. Go on without it, and say so if you needed it.',
      };
    const t = now(),
      day = q.lately.all(who(email), conn, t - DAY),
      hour = day.filter((r) => r.at > t - HOUR);
    if (hour.length >= HOURLY)
      return {
        why: 'code-limit',
        message: `Hetu’s code can be read ${HOURLY} times an hour, and that’s used up, so nothing was read. The next time is in ${soon(hour[hour.length - HOURLY].at + HOUR - t)}. Go on with what you have.`,
      };
    let left = day.reduce((n, r) => n + r.size, 0);
    if (left < DAILY) return null;
    // Room comes back as the oldest of it gets a day old.
    const frees = day.find((r) => (left -= r.size) < DAILY);
    return {
      why: 'code-limit',
      message: `That’s as much of Hetu’s code as can be read in a day, so nothing was read. There’s room again in ${soon(frees.at + DAY - t)}. Go on with what you have.`,
    };
  }
  /** A call begins. id: its own, by which took() finds it. */
  function begins(email, conn, id) {
    q.old.run(now() - DAY);
    q.add.run(who(email), conn, id, now());
  }
  /** It's over, and gave this many characters. */
  const took = (email, conn, id, size) => void q.size.run(Number(size) || 0, who(email), conn, id);

  /** The switch. said: more for the trail's entry. Turning it on has to be written down first; turning it off always works. */
  function set(email, b, said = {}) {
    if (typeof b?.on !== 'boolean') return { status: 400, error: 'On, or off?' };
    const e = who(email),
      entry = { do: b.on ? 'code-on' : 'code-off', who: e, ...said };
    if (b.on === on(e)) return { status: 200 };
    if (b.on)
      try {
        trail.act(entry, 'grant');
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
    if (b.on) q.let.run(e);
    else {
      q.hold.run(e, now());
      trail.tell(entry, 'grant');
    }
    all(e).forEach(told);
    return { status: 200 };
  }

  let n = 0;
  /** For the Work chats (agent.js): the same reader as ask (readers.js), behind the switch and the limits. */
  const forChats = (ask) =>
    ask &&
    (async (email, a) => {
      const shut = no(email, CHATS);
      if (shut) return { problem: shut.message };
      const id = `${now()}-${++n}`;
      begins(email, CHATS, id);
      const got = await ask(a);
      took(email, CHATS, id, JSON.stringify(got).length);
      // Turned off while it was looked up: then it isn't given any more.
      return on(email) ? got : { problem: no(email, CHATS).message };
    });
  return { on, no, begins, took, set, forChats };
}
