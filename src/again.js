// A call that changes something, made once more because its answer got lost. An agent's program gives up on a call after a while, or its connection
// breaks, and the change goes on here all the same. Its next try would then make a second card. So a call whose caller went away before the answer
// is remembered, and the same call from the same connection gets that answer instead of being done again.
//
// Two calls that are alike and whose callers are both still there are two calls: someone may want two such cards. What failed isn't given again.
// All of it is in memory only, so a restart forgets it.
import crypto from 'node:crypto';
import { patient, unsent } from './patient.js';

const KEEPS = 10 * 60_000,
  MOST = 100,
  LONG = 100_000; // characters of an answer, over which it isn't kept
/** For a call whose end nobody here heard of. */
export const MAYBE =
  'Fran’s desk didn’t say whether this was done, and it may have been. Look first, with board_get for a board, before you make the call again.';
const DONE_BEFORE =
  'You made this same call before and its answer got lost on the way. It was done then, this is its answer, and it wasn’t done a second time.';

/** An object with its keys in order, so that the same arguments are the same text. */
const inOrder = (v) =>
  Array.isArray(v)
    ? v.map(inOrder)
    : v && typeof v === 'object'
      ? Object.keys(v)
          .sort()
          .map((k) => [k, inOrder(v[k])])
      : v;

/** How the answer to a request fares. res: Node's, which says that it's finished also when it's ended after the caller left, so the first of the two counts. */
export function replyOf(res) {
  let is = '';
  res.once('finish', () => (is ||= 'sent'));
  res.once('close', () => (is ||= 'gone'));
  return { sent: () => is === 'sent', gone: () => is === 'gone' };
}

export function makeAgain({ now = Date.now, keeps = KEEPS, most = MOST } = {}) {
  let calls = []; // { key, whose, id, reply, given: they said they no longer wait, answer, over, failed, long, at }
  const whose = (from) => JSON.stringify([from.who, from.conn]),
    lost = (c) => c.given || c.reply.gone(),
    useful = (c) => !c.over || (!c.failed && !c.long && now() - c.at < keeps && (lost(c) || !c.reply.sent()));
  /** go(), or what the same call gave when nobody was there to hear it. from: { who, conn, reply }. id: the caller's number for this call. */
  async function around({ from, id, tool, args }, go) {
    if (!from?.reply || !from.conn) return go();
    calls = calls.filter(useful);
    const key = crypto
        .createHash('sha256')
        .update(JSON.stringify([whose(from), tool, inOrder(args ?? {})]))
        .digest('hex'),
      had = calls.find((c) => c.key === key && lost(c));
    if (had) {
      Object.assign(had, { reply: from.reply, id, given: false });
      const r = await had.answer;
      return r.isError ? r : { ...r, content: [...(r.content || []), { type: 'text', text: DONE_BEFORE }] };
    }
    const c = {
      key,
      whose: whose(from),
      id,
      reply: from.reply,
      given: false,
      over: false,
      failed: false,
      long: false,
      at: now(),
    };
    c.answer = (async () => go())();
    calls.push(c);
    if (calls.length > most) calls.splice(0, calls.length - most);
    try {
      const r = await c.answer;
      c.failed = !!r?.isError;
      c.long = JSON.stringify(r ?? null).length > LONG;
      return r;
    } catch (err) {
      c.failed = true;
      throw err;
    } finally {
      c.over = true;
      c.at = now();
    }
  }
  /** The caller says that it no longer waits for this call (MCP's notifications/cancelled). Its connection may stay open. */
  function gaveUp(from, id) {
    if (!from || id === undefined) return;
    for (const c of calls) if (c.whose === whose(from) && c.id === id && !c.over) c.given = true;
  }
  return { around, gaveUp };
}

/** Asking the desk for one of these tools: ask(tool, url, options). When no answer comes it throws what to tell the agent, which for a change isn't that nothing was done. */
export function askOnce(fetchImpl, tools) {
  const ask = patient(fetchImpl),
    changing = new Set(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name));
  return async (tool, url, options) => {
    const changes = changing.has(tool);
    try {
      // A change that's given up on goes on there all the same, so it gets longer.
      return await ask(url, { ...options, timeout: changes ? 180_000 : 45_000 });
    } catch (err) {
      throw new Error(changes && !unsent(err) ? MAYBE : 'Fran’s desk isn’t answering.');
    }
  };
}
