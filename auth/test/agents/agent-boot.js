// For the tests of Claude Code in a card's Work chat: a desk with two cards, joined by a cord, and a pretend Hetu client that does what the contract says.
import assert from 'node:assert/strict';
import { makeClients } from '../../src/system/clients.js';
import { makeAgent } from '../../src/agents/agent.js';
import { makeBoardOffers } from '../../src/agents/board-offers.js';
import { makePromptChat } from '../../src/agents/prompt-chat.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeStory } from '../../src/agents/story.js';
import { bootAuth } from '../helpers.js';
import { makeProcess } from '../../src/agents/process.js';
import { makeSlowLog } from '../../src/boards/slow-log.js';

export const E = 'fran@example.com',
  CODE = '<div id="a">one</div>\n<script>/* v1 */</script>';
export const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 10));
  }
};

export async function boot(
  t,
  {
    limits = {},
    opts = {},
    offer = {},
    slow = undefined,
    records = false,
    outlets = [{ name: 'out', type: 'number' }],
    around = null,
    webs = null,
    code = null,
    editNote = null,
    chained = null,
    pictures = null, // as board-pictures.js
    env = {},
    site: more = {},
  } = {},
) {
  const box = {},
    clock = { add: 0 },
    trail = [],
    wrote = [], // the notes that an agent changed
    now = () => Date.now() + clock.add;
  const clients = Object.fromEntries(
    [
      'code',
      'pair',
      'from',
      'open',
      'offer',
      'say',
      'ask',
      'list',
      'computers',
      'remove',
      'run',
      'agents',
      'agentFor',
      'hears',
      'forget',
      'showDay',
      'onMet',
      'onBack',
      'has',
    ].map((k) => [k, (...a) => box.c[k](...a)]),
  );
  const site = await bootAuth(t, {
    ...more,
    clients,
    records,
    ...(chained ? { chained: (x) => (box.ai = chained(x)) } : {}),
    adminToken: 'a'.repeat(40),
    env: { SIGNIN_EMAILS: 'fran@example.com,friend@example.com', OWNER_EMAILS: E, APP_HETU_EMAILS: E, ...env },
    agented: ({
      db,
      desk,
      access,
      cordValues,
      made,
      wishes,
      talks,
      talkFiles,
      tryouts,
      working,
      jobs,
      news,
      feedback,
      histories,
    }) => {
      box.c = makeClients({ db, allowed: (e) => e === E, grace: 40, ...opts });
      const story = makeStory({
        db,
        talks,
        code: (e, id, n) => made.get(e, id, n)?.code ?? null,
        waits: (e, id) => made.waitsOn(e, id)?.id || '',
      });
      const log = {
        act: (e) => {
          trail.push(e);
          return 'x';
        },
        tell: (e) => {
          trail.push(e);
          return 'x';
        },
      };
      box.talks = talks;
      return {
        story,
        agent: (box.agent = makeAgent({
          db,
          clients: box.c,
          talks,
          wishes,
          made,
          story,
          tryouts,
          files: talkFiles,
          ...(chained ? { textOf: async (e, board, p) => box.ai.asks(e).get(p.id) ?? '' } : {}),
          working,
          jobs,
          news,
          atOnce: (...a) => box.undoing?.take(...a),
          orders: makeProcess({ db: (box.db = db), desk, wishes }).told,
          slow: (box.slow = makeSlowLog({ db, desk, made, now: Date.now })).tool,
          offers: makeBoardOffers({
            slow,
            ownCards: access.own,
            db,
            desk,
            made,
            talks,
            trail: log,
            now,
            clients: box.c,
            editNote,
            prompts: (box.prompts = makePromptChat({
              ...{ db, desk, pictures, now },
              promptOf: (e, card) => box.ai?.asks(e).get(card) ?? '',
            })),
            wrote: (e, note) => wrote.push(note),
            halted: { at: () => box.halted },
            may: () => box.rule?.may ?? 'as', // what agents may do on a board
            setAt: () => box.rule?.at ?? 0,
            mayNote: () => box.rule?.notes !== 'no',
            outside: (e) => (box.uses ??= makeUses({ db, desk, made })).outsideOf(e),
          }),
          histories,
          values: cordValues,
          around,
          code,
          feedback: (box.feedback = feedback),
          webs: webs?.({ db, desk, made }),
          trail: log,
          halted: () => box.halted,
          may: (e) => e === E,
          now,
          limits,
        })),
      };
    },
  });
  box.undoing = site.undoing;
  await site.call('/login?rd=/');
  const made = site.made.tool(E, 'artifact_make', {
      name: 'Dial',
      code: CODE,
      inlets: [{ name: 'in', type: 'number' }],
      outlets,
    }),
    two = site.made.tool(E, 'artifact_make', {
      name: 'Other',
      code: 'other',
      cords: [{ from: made.card, out: 'out', to: 'this', in: 'x' }],
      inlets: [{ name: 'x', type: 'number' }],
    });
  const r = box.c.pair({ code: box.c.code(E).code, name: 'Fran’s Mac', abilities: ['model', 'agent'] }),
    token = r.token,
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const heard = [],
    jobs = [];
  /** The computer's line, held open. */
  async function join() {
    const stop = new AbortController(),
      res = await fetch(`${site.base}/desk/client/jobs?run=r1`, { headers: H, signal: stop.signal });
    t.after(() => stop.abort());
    (async () => {
      let text = '';
      try {
        for await (const c of res.body) {
          text += Buffer.from(c);
          let i;
          while ((i = text.indexOf('\n\n')) >= 0) {
            const m = /^data: (.*)$/m.exec(text.slice(0, i));
            text = text.slice(i + 2);
            if (m) {
              const d = JSON.parse(m[1]);
              heard.push(d);
              if (d.type === 'job') jobs.push(d);
            }
          }
        }
      } catch {}
    })();
    return () => stop.abort();
  }
  const post = async (path, body, headers = H) => {
    const x = await fetch(site.base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: x.status, body: await x.json().catch(() => null) };
  };
  const offers = (more = {}) =>
    post('/desk/client/offer', {
      offers: [
        {
          engine: 'agent',
          id: 'claude-sonnet-5-6',
          name: 'Claude Code',
          on: true,
          away: true,
          plan: true,
          ...offer,
          ...more,
        },
      ],
    });
  const say = (job, ...says) =>
    post('/desk/client/say', { says: says.map((s, n) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...s })) });
  /** A tool of a run, as Claude Code calls it. */
  const use = async (job, name, args = {}, pass = job.request.pass) => {
    const x = await post(
      `/desk/client/live/agent/${job.job}`,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { authorization: `Bearer ${pass}`, 'content-type': 'application/json' },
    );
    const c = x.body?.result?.content?.[0]?.text;
    return c ? { ...JSON.parse(c), wrong: !!x.body.result.isError } : x;
  };
  const api = async (path, method = 'GET', body) =>
    (await site.call(path, { method, body, headers: { origin: site.base } })).json();
  const write = async (words, card = made.card) => {
    const a = await api('/desk/api/talks', 'POST', { card, words });
    return a.talks
      .find((x) => x.card === card)
      .said.filter((m) => m.wish)
      .at(-1).wish;
  };
  const chat = async (card = made.card) =>
    (await api('/desk/api/talks')).talks.find((x) => x.card === card)?.said.map((m) => m.words) ?? [];
  const next = async (n = jobs.length) => until(() => jobs[n]);
  return {
    rule: (is) => (box.rule = is),
    site,
    box,
    talks: box.talks,
    agent: box.agent,
    join,
    offers,
    say,
    use,
    post,
    api,
    write,
    chat,
    next,
    jobs,
    heard,
    H,
    halt: (on) => {
      box.halted = on;
    },
    one: made.card,
    art: made.artifact,
    two: two.card,
    clock,
    trail,
    wrote,
    computer: r.id,
  };
}
