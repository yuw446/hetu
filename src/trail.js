// Tells the trail (../auth/src/system/trail.js) about every tool a connected AI calls: which connection, which tool, on what, and how it
// ended. Ids, sizes and times only, never what was said, but for a few tools whose call may wait for a yes (MAY_WAIT): the person who's asked has to see what
// goes into those. The desk's service shows that and doesn't write it down. The trail is kept by the desk's service on this server, reached at the same
// address and with the same token as the people tools.
//
// A call that changes something is written down before it's made, and refused when it can't be. One that only looks is told afterwards.
// Each asks first whether the person paused this AI, or gave it a limit (../auth/src/agents/ai-rules.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patient } from './patient.js';
import { plainId } from './relay.js';

const FRESH = 60_000,
  UNKNOWN = 'Hetu couldn’t check whether this AI may use it just now, so nothing was done. Try again in a moment.';
const MOST = 10,
  SETTLING = 10 * 60_000,
  REFUSED =
    'Hetu couldn’t write this call down in its log, so nothing was done. Reading still works. Try again in a moment, and tell Fran if it goes on.';
/** Hetu's own code (code/read.js): it has a switch and limits of its own on the desk, so it's never given on an answer of before, or on none. */
const ASKS_EACH = 'hetu_code';
/** Never refused: they take access away. */
const SAFER = new Set(['people_cut_off', 'invento_stop_sharing', 'invento_unshare_box']);
/** Arguments and results that name a thing. Many of them take its name as well as its id (a to-do list, a board), so a value counts only
 *  when it's made the way Hetu or its apps make ids: a number, a box code, an id of random letters and digits, or an id in the graph. */
const NAMES =
  /^(id|ids|.*_ids?|card|cards|artifact|board|note|use|tour|box|boxes|item|items|task|tasks|list|thought|version)$/i;
const OWN = String.raw`\d{1,15}|[A-Z]{1,3}-\d{1,6}|[0-9a-f]{16,40}|[as](?=[a-f]*\d)[0-9a-f]{12,16}|[a-z]{1,2}-(?=[a-z]*\d)[0-9a-z]{12,40}|[k-o](?=[a-z]*\d)[0-9a-z]{12}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}`;
const THING = new RegExp(`^(?:(?:invento|garden|todo|pieces|desk):[a-z]{1,12}:)?(?:${OWN})$`);

/** The ids in a call's arguments, or in what came back. */
export function idsIn(v) {
  const out = new Set();
  for (const [k, x] of Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}))
    if (NAMES.test(k))
      for (const y of Array.isArray(x) ? x.flat(Infinity) : [x])
        if (['string', 'number'].includes(typeof y) && THING.test(String(y)))
          out.add(k === 'version' ? `v${y}` : String(y));
  return [...out].slice(0, MOST);
}
/** The note that a tool of the notes' own service is about, as that service will get it (relay.js), or ''. It's told beside the ids above, which are
 *  shortened: the desk's service says by it whether this AI may write in that note (../auth/src/agents/board-users.js). */
export const noteOf = (tool, args) => {
  const id = String(tool).startsWith('pieces_') ? args?.id : undefined;
  return id === undefined || id === null ? '' : String(plainId('pieces', String(id))?.[1] ?? id).slice(0, 200);
};
/** Deleting and sharing in another app, and cutting somebody off (../auth/src/agents/step-leads.js, CAN_ASK). */
const MAY_WAIT = /^(invento_(delete|remove|share)_\w+|todo_delete_\w+|people_cut_off)$/;
const sizeOf = (v) => {
  try {
    return JSON.stringify(v)?.length ?? 0;
  } catch {
    return 0;
  }
};

const build = () => {
  const dir = path.dirname(fileURLToPath(import.meta.url)),
    h = crypto.createHash('sha256');
  for (const f of fs
    .readdirSync(dir)
    .filter((x) => x.endsWith('.js'))
    .sort())
    h.update(f).update(fs.readFileSync(path.join(dir, f)));
  return h.digest('hex').slice(0, 16);
};

export function makeTrail({ url, token, fetchImpl = fetch, now = Date.now }) {
  const at = `${String(url || '').replace(/\/$/, '')}/admin/trail`,
    reach = patient(fetchImpl),
    running = build(),
    started = now();
  const heard = new Map(); // a connection → what the desk last said of it: { ok, limited, message, at }
  let lost = 0,
    told = -Infinity,
    said = -Infinity;
  /** { how, message }. how: 'written', 'refused' when the person paused that AI or it's at its limit, or 'lost' when it wasn't written. 'early': a deploy starts the graph before the sign-in, so for the graph's first ten minutes a sign-in
   *  that doesn't know the trail yet (404) is no reason to stop. After that it means a wrong address, and is as bad as no answer. */
  async function send(entry) {
    const missing = lost;
    const r = await reach(at, {
      method: 'POST',
      timeout: 5000,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...entry, ...(missing ? { lost: missing } : {}) }),
    }).catch(() => null);
    const reply = await r?.json().catch(() => null),
      key = `${entry.who} ${entry.conn}`;
    // A no to that one tool says nothing about the others.
    if (['ask', 'begin'].includes(entry.phase) && entry.tool !== ASKS_EACH && (r?.ok || r?.status === 403)) {
      if (heard.size > 500) heard.clear();
      heard.set(key, { ok: r.ok, limited: !!reply?.limited, message: String(reply?.error || ''), at: now() });
    }
    if (r?.ok) {
      if (entry.phase !== 'ask') lost -= missing;
      return { how: 'written' };
    }
    if (r?.status === 403) return { how: 'refused', message: String(reply?.error || UNKNOWN) };
    if (now() - said > 60_000) {
      said = now();
      console.error(
        'trail: not written down:',
        r ? `the sign-in answered ${r.status}` : 'the sign-in can’t be reached',
      );
    }
    return {
      how:
        (r?.status === 404 || (entry.phase === 'ask' && r?.status === 400)) && now() - started < SETTLING
          ? 'early'
          : 'lost',
      answered: r?.status === 503,
    }; // answered: it got past the pause, and only the writing down failed
  }
  const later = (entry) =>
    void send(entry).then(({ how }) => {
      if (how !== 'written') lost++;
    });

  /**
   * One call, from its beginning to its end. from: { who, conn, says, ip }, whoever is calling. go(call) makes it and answers the tool's result;
   * call is what to pass on, so that what the desk does for it carries the same trace. claim: the trace the caller says it's part of.
   * title: what the tool is called, for the desk to show. The trail keeps only its name.
   */
  async function around({ from, tool, title, args, effect, claim }, go) {
    const call = {
        trace: crypto.randomBytes(16).toString('hex'),
        id: crypto.randomBytes(8).toString('hex'),
        conn: from.conn,
      },
      began = now(),
      looks = effect === 'looks';
    const what = {
      ...call,
      tool,
      title,
      effect,
      build: running,
      who: from.who,
      says: from.says,
      ip: from.ip,
      on: idsIn(args),
      size: sizeOf(args ?? {}),
      ...(noteOf(tool, args) ? { note: noteOf(tool, args) } : {}),
      ...(claim ? { claim } : {}),
    };
    const input = MAY_WAIT.test(tool) && what.size <= 16_000 ? { input: args ?? {} } : {};
    const no = (text) => ({ content: [{ type: 'text', text }], isError: true });
    // Whoever is calling may have been paused, or have a limit. A change always needs an answer of now. A look may go by one of the last
    // minute when none comes, unless there's a limit to count for; one that was paused stays so for as long as nothing else is heard.
    const { how, message, answered } = await send({ ...what, ...input, phase: looks ? 'ask' : 'begin' }),
      written = how === 'written',
      last = heard.get(`${from.who} ${from.conn}`);
    if (how === 'refused') return no(message);
    if (!written && last && !last.ok && !answered) return no(last.message || UNKNOWN);
    if (tool === ASKS_EACH && !written) return no(UNKNOWN);
    if (looks && how === 'lost' && !(last?.ok && !last.limited && now() - last.at < FRESH)) return no(UNKNOWN);
    if (!looks && !written) {
      lost++;
      // A change to a note is never let by unasked: only the sign-in knows whose notes this AI may write in.
      if ((how === 'lost' || what.note) && !SAFER.has(tool)) return no(REFUSED);
    }
    let result = null;
    try {
      return (result = await go(call));
    } finally {
      const out = result?.structuredContent,
        end = {
          ended: !result || result.isError ? 'failed' : 'done',
          ...(typeof out?.state === 'string' ? { state: out.state } : {}),
          ms: now() - began,
          gave: sizeOf(result?.content),
          made: looks ? [] : idsIn(out),
        };
      if (looks) later({ ...what, ...end, phase: 'look' });
      else if (written) later({ ...call, tool, ...end, phase: 'end' });
    }
  }
  /** Someone's token was turned away: said at most once a second, so that guessing doesn't become work for the desk. */
  function refused(ip) {
    if (now() - told < 1000) return;
    told = now();
    void send({ phase: 'refused', ip });
  }
  return { around, refused };
}

/** The trace id in what a caller sent along (MCP's _meta.traceparent), or ''. Only its own claim. */
export const claimOf = (meta) =>
  /^00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/.exec(String(meta?.traceparent ?? ''))?.[1] ?? '';
