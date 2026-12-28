// The trail's entries for the tools a connected AI calls. The graph (../../src/trail.js) takes the calls and reports each one
// here, over the admin address. What an entry may hold is fixed below: anything else it sends is left out.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Unwritten } from './trail.js';
import { NO_LIVE, safely } from '../agents/live.js';

const ID = /^[0-9a-f]{16}$/,
  TRACE = /^[0-9a-f]{32}$/,
  CONN = /^(c-[0-9a-f]{16}|legacy|token|old)$/,
  TOOL = /^[A-Za-z0-9_-]{1,64}$/,
  THING = /^[A-Za-z0-9:_-]{1,64}$/,
  WORD = /^[a-z_-]{1,24}$/;
const EFFECTS = ['looks', 'changes', 'deletes'],
  ENDS = ['done', 'failed', 'refused'];
const match = (re, v) => (typeof v === 'string' && re.test(v) ? v : undefined);
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : undefined);
const things = (v) => (Array.isArray(v) ? v.filter((x) => match(THING, x)).slice(0, 10) : undefined);

/** The call another part of Hetu is working for: { trace, id, conn }, or null. */
export function callOf(v) {
  return match(TRACE, v?.trace) && match(ID, v.id) && match(CONN, v.conn)
    ? { trace: v.trace, id: v.id, conn: v.conn }
    : null;
}

const saidAt = new Map();
/** A connection that's refused may go on trying: that's one entry a minute, not one for each. */
function tellOnce(who, conn) {
  const key = `${who} ${conn}`,
    t = Date.now();
  if (t - (saidAt.get(key) ?? -Infinity) < 60_000) return false;
  if (saidAt.size > 500) saidAt.clear();
  saidAt.set(key, t);
  return true;
}

/** One report: { phase: 'ask' | 'begin' | 'end' | 'look' | 'refused', … }. Answers { status }: 200 when it's written down, 503 when it couldn't be.
 *  Before a call that only looks, it asks (phase 'ask'); a change asks with its beginning. 403 when the person paused that AI or it's at its limit.
 *  from: which of Hetu's MCPs took it, the graph's or the one for people's own boards (own.js), by whoever calls this and never by the report.
 *  rules: ai-rules.js. live: hears of what was written down, for the pages that are open (live.js). */
export function fromGraph(trail, b, live = NO_LIVE, rules = null, from = 'graph') {
  if (b?.phase === 'refused') {
    trail.refused('mcp', { ip: String(b.ip ?? '') });
    return { status: 200 };
  }
  const call = callOf(b),
    tool = match(TOOL, b?.tool);
  if (!call || !tool || !['ask', 'begin', 'end', 'look'].includes(b.phase))
    return { status: 400, error: 'That isn’t a call.' };
  const how = {
    ended: ENDS.includes(b.ended) ? b.ended : undefined,
    state: match(WORD, b.state),
    ms: count(b.ms),
    gave: count(b.gave),
    made: things(b.made),
    lost: count(b.lost) || undefined,
  };
  const what = {
    ...call,
    do: 'tool',
    from,
    build: match(ID, b.build),
    who: typeof b.who === 'string' ? b.who : undefined,
    tool,
    effect: EFFECTS.includes(b.effect) ? b.effect : 'changes',
    on: things(b.on),
    size: count(b.size),
    claim: match(TRACE, b.claim),
    says: typeof b.says === 'string' ? b.says : undefined,
    place: b.ip ? { ip: String(b.ip) } : undefined,
  };
  const shown = {
    id: call.id,
    conn: call.conn,
    who: what.who,
    says: what.says,
    title: b.title,
    effect: what.effect,
    ended: how.ended,
  };
  let gate = null;
  if (['ask', 'begin'].includes(b.phase) && rules) {
    if (!what.who) return { status: 400, error: 'Whose call?' };
    gate = rules.enter(what.who, call.conn, tool, call.id);
    if (!gate.ok) {
      safely(() => live.refused(shown));
      if (tellOnce(what.who, call.conn)) trail.look({ ...what, ended: 'refused', why: gate.why });
      return { status: 403, why: gate.why, error: gate.message };
    }
  }
  if (b.phase === 'ask') {
    gate?.count();
    return { status: 200, limited: !!gate?.limited };
  }
  if (b.phase === 'end') {
    trail.tell({ ...call, do: 'tool', phase: 'end', ...how });
    safely(() => live.end(shown));
    return { status: 200 };
  }
  if (b.phase === 'look') {
    trail.look({ ...what, ...how });
    if (what.who) rules?.gave?.(what.who, call.conn, tool, call.id, how.gave);
    safely(() => live.look(shown));
    return { status: 200 };
  }
  try {
    trail.act({ ...what, lost: how.lost, phase: 'begin' });
    gate?.count();
    safely(() => live.begin(shown));
    return { status: 200, limited: !!gate?.limited };
  } catch (err) {
    if (err instanceof Unwritten) return { status: 503, error: err.message };
    throw err;
  }
}

/** Which version of a part of Hetu is running: stands for its source files as they are. */
export function buildOf(dir) {
  const h = crypto.createHash('sha256');
  for (const f of fs
    .readdirSync(dir, { recursive: true })
    .filter((x) => x.endsWith('.js'))
    .sort())
    h.update(f).update(fs.readFileSync(path.join(dir, f)));
  return h.digest('hex').slice(0, 16);
}
