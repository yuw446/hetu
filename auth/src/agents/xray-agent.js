// X-ray answered by Claude Code on the owner's own computer (xray.js), through the Hetu client (clients.js). Like the other AIs it gets the board in words
// and answers in words, but it can also look cards up by itself, with the four tools below.
//
// - Its tools only read. They're at an address made for one question, with a pass of its own, of which only the hash is here. It isn't the pass of a card's
//   chat (agent.js), and neither opens the other, so a trick in a card's text finds nothing here that changes anything.
// - One board, the one that was open when it was asked. Every call looks anew whether the question still waits, and what's closed (tools in xray.js).
// - Nothing is kept: no conversation there, and here none of the words. What the page says was read comes from the calls answered here.
import crypto from 'node:crypto';

export const TOOLS_OF_XRAY = ['xray_board', 'xray_card', 'xray_parts', 'xray_show'];
export const LIMITS = { calls: 15, ms: 3 * 60_000 }; // of one question
const PROTOCOL = '2025-06-18';
/** Something that can't be done, in words for the AI. */
export class No extends Error {}
const hash = (v) => crypto.createHash('sha256').update(v).digest('hex'),
  same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  CARD = { type: 'string', description: 'The short name of a card, such as k3' };
const TOOLS = [
  {
    name: 'xray_board',
    annotations: { title: 'Read the board', ...READS },
    description:
      'The list of the board’s cards and cords, with their short names. You have it already: use this only for the rest of a list that was cut, or if a card you need isn’t in it.',
    inputSchema: {
      type: 'object',
      properties: { from_line: { type: 'integer', description: 'The line to begin at' } },
    },
  },
  {
    name: 'xray_card',
    annotations: { title: 'Read a card', ...READS },
    description:
      'What one card says and how it works: how it’s used, a note’s text, a prompt with its last answer, or a custom card’s code, and its controls and displays with their short names. A closed card gives only its kind.',
    inputSchema: { type: 'object', properties: { card: CARD }, required: ['card'] },
  },
  {
    name: 'xray_parts',
    annotations: { title: 'Open a card up', ...READS },
    description:
      'The parts a card’s code is made of and what uses what. With part, the code of that one and its steps. For Hetu’s own cards this is the only way to their code. Parts have no short names: say in words what they do.',
    inputSchema: {
      type: 'object',
      properties: {
        card: CARD,
        part: { type: 'string', description: 'The name of a part, as this tool gave it' },
        page: { type: 'integer', description: 'The next page of a long list' },
      },
      required: ['card'],
    },
  },
  {
    name: 'xray_show',
    annotations: { title: 'Light cards up', ...READS },
    description:
      'Light up cards, cords, controls or displays on Fran’s board while you work, by their short names. What your answer names lights up by itself, so this is seldom needed.',
    inputSchema: {
      type: 'object',
      properties: { names: { type: 'array', items: { type: 'string' }, maxItems: 12 } },
      required: ['names'],
    },
  },
];

/** may(email): whether they may have this now. */
export function makeXrayRuns({ clients, may = () => true, limits = {} }) {
  const L = { ...LIMITS, ...limits },
    runs = new Map(); // job → run
  /** use(name, args): what a tool gives, or it throws No. still(): whether the question may go on. */
  const mine = (r) => !r.over && !r.signal.aborted && may(r.email) && r.still();
  /**
   * Put a question to it. tell({ text, new }): the answer as it's written; new: what came before was between two steps, and isn't the answer.
   * Answers { answer } or { problem, stopped? }.
   */
  async function ask(email, id, { system, words, use, still, signal, tell }) {
    const late = AbortSignal.timeout(L.ms),
      r = {
        email,
        use,
        still,
        signal: AbortSignal.any([signal, late]),
        calls: 0,
        over: false,
        job: '',
        pass: '',
        computer: '',
      };
    const make = (job, computer) => {
      const pass = `hetu_run_${crypto.randomBytes(32).toString('base64url')}`;
      Object.assign(r, { job, computer, pass: hash(pass) });
      runs.set(job, r);
      return { for: 'look', fresh: true, system, words, pass };
    };
    try {
      const { text } = await clients.run(email, id, make, {
        signal: r.signal,
        onText: (text, anew) => {
          if (mine(r)) tell({ text, ...(anew ? { new: true } : {}) });
        },
      });
      return text.trim() ? { answer: text } : { problem: 'It ended without an answer.' };
    } catch (e) {
      if (signal.aborted) return { problem: 'Stopped.', stopped: true };
      if (late.aborted) return { problem: 'It took too long, so Hetu stopped it. Ask about fewer cards.' };
      if (typeof e?.offline !== 'boolean') console.error('x-ray:', e?.name); // not something a computer said, and none of the words
      return { problem: typeof e?.offline === 'boolean' ? e.message : 'Something went wrong here.' };
    } finally {
      r.over = true;
      runs.delete(r.job);
    }
  }
  /** Whether a computer goes on with a job: only the one that has it. */
  const goesOn = (row, job) => {
    const r = runs.get(job);
    return !!r && r.computer === row.id && mine(r);
  };
  /** The run a pass belongs to, at its own address, or null. */
  function from(job, authorization) {
    const pass = /^Bearer (hetu_run_[\w-]{43})$/.exec(String(authorization || ''))?.[1],
      r = pass && runs.get(job);
    return r && same(r.pass, hash(pass)) && mine(r) ? r : null;
  }
  /** One request of a run (MCP, a single message in JSON). Answers what goes back, or null for one that wants no answer. */
  async function handle(r, msg) {
    const no = (code, message, id = null) => ({ jsonrpc: '2.0', id, error: { code, message } });
    if (
      !msg ||
      typeof msg !== 'object' ||
      Array.isArray(msg) ||
      msg.jsonrpc !== '2.0' ||
      typeof msg.method !== 'string'
    )
      return no(-32600, 'Invalid request');
    if (msg.id === undefined || msg.id === null) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result }),
      said = (x, isError = false) =>
        ok({
          content: [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x) }],
          ...(isError ? { isError } : {}),
        });
    if (msg.method === 'initialize')
      return ok({
        protocolVersion: PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'hetu-xray', title: 'One board in Hetu, to read', version: '1.0.0' },
      });
    if (msg.method === 'ping') return ok({});
    if (msg.method === 'tools/list') return ok({ tools: TOOLS });
    if (msg.method !== 'tools/call') return no(-32601, 'There’s no such method here.', msg.id);
    const name = msg.params?.name,
      a = msg.params?.arguments ?? {};
    if (!TOOLS_OF_XRAY.includes(name) || !a || typeof a !== 'object' || Array.isArray(a))
      return no(-32602, 'There’s no tool by that name.', msg.id);
    if (++r.calls > L.calls)
      return said(
        'That’s as many looks as one question may take. Answer with what you have, and say what you couldn’t look at.',
        true,
      );
    try {
      const got = await r.use(name, a);
      return mine(r) ? said(got) : no(-32000, 'This question is over.', msg.id);
    } catch (e) {
      if (!(e instanceof No)) console.error('x-ray tool:', e?.name);
      return said(e instanceof No ? e.message : 'Something went wrong in Hetu.', true);
    }
  }
  return { ask, goesOn, from, handle };
}
