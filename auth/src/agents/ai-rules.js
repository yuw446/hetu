// What a person set for one of the AIs connected to their Hetu: paused, how many calls it may make in an hour, and what they call it.
//
// A rule belongs to the connection, not to the pass it calls with, so a refreshed pass has it too. The graph asks before every tool call
// (../../src/trail.js): enter() looks the rule up and counts the call in one step, so calls made at once can't slip past a limit together.
// Pausing covers reading as well, and works also when it can't be written down in the trail. Letting an AI do more again has to be written first.
import { NO_TRAIL } from '../system/trail.js';
import { plain } from './live.js';
import { CODE_TOOL } from './code-reading.js';

const HOUR = 3600_000,
  CONN = /^(c-[0-9a-f]{16}|legacy|token|old)$/;
export const MOST_AN_HOUR = 2000,
  MAX_LABEL = 40;
const RULED = 'Fran can change that on the desk, and no one else.';

/** may(email, conn): whether that connection is, or lately was, this person's. onPause(email, conn): what's under way has to stop. told(email): the pages that are open hear of it. halted(email): whether this person stopped everything (halt.js). shut(email, conn, tool): why that tool waits after a connected app was read, or '' (app-after.js). code: code-reading.js, for the tool that reads Hetu’s own code. */
export function makeAiRules({
  db,
  trail = NO_TRAIL,
  may = () => true,
  onPause = () => {},
  told = () => {},
  halted = () => 0,
  shut = () => '',
  code = null,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_rules (email TEXT NOT NULL, conn TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, per_hour INTEGER NOT NULL DEFAULT 0,
      label TEXT NOT NULL DEFAULT '', PRIMARY KEY (email, conn))`);
  const q = {
    get: db.prepare('SELECT * FROM ai_rules WHERE email = ? AND conn = ?'),
    all: db.prepare('SELECT * FROM ai_rules WHERE email = ?'),
    put: db.prepare('INSERT OR REPLACE INTO ai_rules (email, conn, paused, per_hour, label) VALUES (?, ?, ?, ?, ?)'),
  };
  const who = (email) => String(email ?? '').toLowerCase(),
    made = new Map(); // `<email> <conn>` → when its calls of the last hour began, oldest first
  const NONE = { paused: 0, per_hour: 0, label: '' },
    rule = (email, conn) => q.get.get(who(email), conn) || NONE;
  const lately = (key) => {
    const all = made.get(key) || [],
      from = all.findIndex((t) => t > now() - HOUR);
    if (from) all.splice(0, from < 0 ? all.length : from);
    return all;
  };

  /** One call wants to begin, id being its own: { ok: true, count(), limited } or { ok: false, why, message }. count(): it did begin. */
  function enter(email, conn, tool = '', id = '') {
    const no = shut(email, conn, tool);
    if (no) return { ok: false, why: 'app-read', message: no };
    const r = rule(email, conn),
      key = `${who(email)} ${conn}`,
      all = lately(key);
    if (halted(who(email)))
      return {
        ok: false,
        why: 'stopped',
        message: `Fran stopped everything that agents do in Hetu, so nothing was done. ${RULED} Say so, and go on without Hetu until Fran tells you it’s back.`,
      };
    if (r.paused)
      return {
        ok: false,
        why: 'paused',
        message: `Fran paused this AI’s access to Hetu, so nothing was done. ${RULED} Say so, and go on without Hetu until Fran tells you it’s back.`,
      };
    if (r.per_hour && all.length >= r.per_hour) {
      const min = Math.max(1, Math.ceil((all[all.length - r.per_hour] + HOUR - now()) / 60_000));
      return {
        ok: false,
        why: 'limit',
        message: `Fran lets this AI make ${r.per_hour} calls an hour in Hetu, and they’re used up, so nothing was done. The next one can be made in ${min} minute${min === 1 ? '' : 's'}. ${RULED}`,
      };
    }
    const reads = tool === CODE_TOOL ? code : null,
      shutCode = reads?.no(email, conn);
    if (shutCode) return { ok: false, ...shutCode };
    return {
      ok: true,
      limited: !!r.per_hour,
      count() {
        reads?.begins(email, conn, id);
        all.push(now());
        if (all.length > MOST_AN_HOUR) all.shift();
        made.set(key, all);
      },
    };
  }
  /** A call that only looked is over, and gave this many characters. */
  const gave = (email, conn, tool, id, size) => {
    if (tool === CODE_TOOL) code?.took(email, conn, id, size);
  };
  const paused = (email, conn) => !!conn && !!rule(email, conn).paused;
  /** Every rule of a person: { conn → { paused (when), perHour, label, next (when it may call again, at its limit) } }. */
  const all = (email) =>
    Object.fromEntries(
      q.all.all(who(email)).map((r) => {
        const its = r.per_hour ? lately(`${who(email)} ${r.conn}`) : [];
        return [
          r.conn,
          {
            ...(r.paused ? { paused: r.paused } : {}),
            ...(r.per_hour ? { perHour: r.per_hour } : {}),
            ...(r.label ? { label: r.label } : {}),
            ...(r.per_hour && its.length >= r.per_hour ? { next: its[its.length - r.per_hour] + HOUR } : {}),
          },
        ];
      }),
    );

  const lets = (was, next) =>
    (!!was.paused && !next.paused) || (!!was.per_hour && (!next.per_hour || next.per_hour > was.per_hour));
  /** Whether this change lets an AI do more again. */
  const loosens = (email, conn, b) => {
    const was = rule(email, String(conn));
    return lets(was, {
      paused: b?.paused === undefined ? was.paused : b.paused,
      per_hour: b?.perHour === undefined ? was.per_hour : b.perHour,
    });
  };
  /** Someone changes a rule on the desk: { paused?: boolean, perHour?: number (0: no limit), label?: text }. said: more for the trail's entry. */
  function set(email, conn, b, said = {}) {
    const e = who(email);
    if (!CONN.test(String(conn)) || !may(e, conn)) return { status: 404, error: 'That AI isn’t connected any more.' };
    const was = rule(e, conn),
      next = { ...was };
    if (b?.paused !== undefined) {
      if (typeof b.paused !== 'boolean') return { status: 400, error: 'Paused, or not?' };
      next.paused = b.paused ? was.paused || now() : 0;
    }
    if (b?.perHour !== undefined) {
      if (!Number.isInteger(b.perHour) || b.perHour < 0 || b.perHour > MOST_AN_HOUR)
        return { status: 400, error: `A limit is a whole number up to ${MOST_AN_HOUR}.` };
      next.per_hour = b.perHour;
    }
    if (b?.label !== undefined) next.label = plain(b.label, MAX_LABEL);
    const more = lets(was, next),
      ruled = next.paused !== was.paused || next.per_hour !== was.per_hour;
    const entry = { do: 'ai-rule', who: e, whose: conn, paused: !!next.paused, perHour: next.per_hour, ...said };
    if (more)
      try {
        trail.act(entry, 'grant');
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
    q.put.run(e, conn, next.paused, next.per_hour, next.label);
    if (ruled && !more) trail.tell(entry, 'grant');
    if (next.paused && !was.paused) onPause(e, conn);
    told(e);
    return { status: 200 };
  }
  return { code, enter, gave, paused, all, loosens, set };
}
