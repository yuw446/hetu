// X-ray answered by Claude Code on the owner's computer (src/agents/xray-agent.js, looksOf in src/agents/xray.js), with a pretend Hetu client that does what the contract says.
import { codeName } from '../../src/agents/first.js';
import { aboutMind, chosen } from '../../desk/agents/xray-parts.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClients } from '../../src/system/clients.js';
import { SYSTEM_AGENT } from '../../src/agents/xray.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  CODE =
    '<p>Dial</p>\n<script>\n/** Turns it. */\nfunction turn(by) {\n  const next = by + 1;\n  return show(next);\n}\nfunction show(n) {\n  document.title = n;\n  return n;\n}\nhetu.on("in", turn);\n</script>';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 10));
  }
};

async function boot(t, { alone = false, on = true, needs, plan = false, planOn = true } = {}) {
  const box = {},
    trail = [],
    ai = {
      minds: () =>
        alone
          ? []
          : [
              { id: 'claude', name: 'Claude', ready: true, models: ['claude-opus-5-6'] },
              ...(plan
                ? [
                    {
                      id: 'client',
                      name: 'Your computer',
                      ready: planOn,
                      models: ['pc/plan', 'pc/gemma'],
                      named: [
                        { id: 'pc/gemma', name: 'Gemma', on: true },
                        { id: 'pc/plan', name: 'Claude on Fran’s Mac', on: planOn, plan: true },
                      ],
                    },
                  ]
                : []),
            ],
      left: () => 9,
      asks: () => new Map(),
      state: () => ({}),
      aside: async (e, { prompt }) => {
        box.aside = prompt;
        return { answer: 'ok', cost: 0 };
      },
    };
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
      'onMet',
      'onBack',
      'has',
    ].map((k) => [k, (...a) => box.c[k](...a)]),
  );
  const site = await bootAuth(t, {
    clients,
    ai,
    adminToken: 'a'.repeat(40),
    env: { SIGNIN_EMAILS: 'fran@example.com,friend@example.com', OWNER_EMAILS: E, APP_HETU_EMAILS: E },
    agented: ({ db }) => {
      box.c = makeClients({ db, allowed: (e) => e === E, grace: 40 });
      return {
        agent: {
          from: () => null,
          goesOn: () => false,
          standing: () => null,
          rev: () => undefined,
          look() {},
          place: { waiting: () => [] },
        },
      };
    },
  });
  await site.call('/login?rd=/');
  const dial = site.made.tool(E, 'artifact_make', {
      name: 'Dial',
      code: CODE,
      inlets: [{ name: 'in', type: 'number' }],
    }),
    b = site.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === dial.card)),
    own = b.layout.panes.find((p) => p.id === dial.card);
  const put = (change) => {
    const x = site.desk.list(E).find((y) => y.id === b.id),
      r = site.desk.put(E, b.id, { name: 'Desk', version: x.version, layout: change(x.layout) });
    assert.equal(r.status, 200, JSON.stringify(r));
  };
  put((l) => ({
    ...l,
    panes: [
      pane('s', 'slider', { name: 'Speed' }),
      own,
      pane('m', 'slider', { name: 'SECRETNAME' }),
      pane('h', 'hook', { name: 'HOOKNAME' }),
    ],
    cables: [{ from: 's', out: 'level', to: own.id, in: 'in' }],
  }));
  site.desk.locks.set(E, ['m'], true);
  const token = box.c.pair({ code: box.c.code(E).code, name: 'Fran’s Mac', abilities: ['model', 'agent'] }).token,
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    jobs = [],
    heard = [],
    stop = new AbortController();
  t.after(() => stop.abort());
  const line = await fetch(`${site.base}/desk/client/jobs?run=r1`, { headers: H, signal: stop.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of line.body) {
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
  const post = async (path, body, headers = H) => {
    const x = await fetch(site.base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: x.status, body: await x.json().catch(() => null) };
  };
  await post('/desk/client/offer', {
    offers: [{ engine: 'agent', id: 'claude-sonnet-5-6', name: 'Claude Sonnet', on, needs, away: true, plan: true }],
  });
  const say = (job, ...says) =>
    post('/desk/client/say', { says: says.map((s) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...s })) });
  const rpc = (job, method, params, pass = job.request.pass) =>
    post(
      `/desk/client/live/agent/${job.job}`,
      { jsonrpc: '2.0', id: 1, method, params },
      { authorization: `Bearer ${pass}`, 'content-type': 'application/json' },
    );
  const use = async (job, name, args = {}) => {
    const x = await rpc(job, 'tools/call', { name, arguments: args }),
      r = x.body?.result;
    return r ? { text: r.content[0].text, wrong: !!r.isError } : x;
  };
  const state = async () => (await site.call(`/desk/api/xray?board=${b.id}`)).json();
  /** Ask, and hear what the page hears. */
  async function ask(words, more = {}) {
    const who = (await state()).minds.find((m) => m.who === 'agent'),
      ctl = new AbortController(),
      told = [],
      res = await fetch(`${site.base}/desk/api/xray`, {
        method: 'POST',
        headers: {
          origin: site.base,
          'content-type': 'application/json',
          cookie: [...site.jar].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        signal: ctl.signal,
        body: JSON.stringify({ board: b.id, say: words, who: who.who, model: who.model, ...more }),
      });
    const all = res.headers.get('content-type')?.startsWith('text/event-stream')
      ? (async () => {
          let text = '';
          try {
            for await (const c of res.body) {
              text += Buffer.from(c);
              let i;
              while ((i = text.indexOf('\n\n')) >= 0) {
                if (text.startsWith('data: ')) told.push(JSON.parse(text.slice(6, i)));
                text = text.slice(i + 2);
              }
            }
          } catch {}
          return told;
        })()
      : null;
    return { told, all, status: res.status, body: all ? null : await res.json(), stop: () => ctl.abort() };
  }
  /** What answers on the board, as chosen by hand in its settings. */
  const words = (ai) => {
    const x = site.desk.list(E).find((y) => y.id === b.id);
    assert.equal(site.desk.put(E, b.id, { ...x, ai: { words: ai } }, 'you', null, 'claude-opus-5-6').status, 200);
  };
  return {
    words,
    site,
    box,
    trail,
    jobs,
    heard,
    H,
    post,
    say,
    rpc,
    use,
    state,
    ask,
    put,
    board: b.id,
    dial: own.id,
    art: dial.artifact,
    next: (n) => until(() => jobs[n]),
  };
}
const goes = (b, job) =>
  fetch(`${b.site.base}/desk/client/live/agent/${job.job}`, { headers: b.H }).then((r) => r.status);

test('Claude Code on the computer is chosen before an AI with a key, looks a card up by itself, and the page hears what Hetu gave it', async (t) => {
  const b = await boot(t),
    s = await b.state();
  assert.deepEqual(
    [s.minds.map((m) => [m.who, m.way, m.ready]), s.first.who],
    [
      [
        ['claude', 'metered', true],
        ['agent', 'plan', true],
      ],
      'agent',
    ],
  );
  assert.match(s.minds.find((m) => m.who === 'agent').name, /^Claude Code \(Sonnet\) on /);
  const a = await b.ask('Why does it turn?', {
      inside: {
        [b.dial]: [{ is: 'control', name: 'at-reach', label: 'Reach', type: 'number' }],
        m: [{ is: 'control', name: 'at-x', label: 'SECRETLABEL', type: 'number' }],
      },
    }),
    job = await b.next(0),
    q = job.request;
  assert.deepEqual([job.engine, q.for, q.fresh, q.chat, q.system], ['agent', 'look', true, undefined, SYSTEM_AGENT]);
  assert.ok(q.system.length <= 8000);
  assert.match(q.words, /k2: custom card "?.*Dial/);
  assert.doesNotMatch(
    q.words,
    /SECRET|HOOKNAME|function turn/,
    'nobody pointed at the card, so its code isn’t sent along',
  );
  await b.say(job, { took: true }, { text: 'Let me look.', new: true });
  assert.equal(await goes(b, job), 200);
  const card = await b.use(job, 'xray_card', { card: 'k2' });
  assert.match(card.text, /^<card name="k2">/);
  assert.match(card.text, /function turn/);
  assert.match(card.text, /t1: control "Reach"/);
  const parts = await b.use(job, 'xray_parts', { card: 'k2' });
  assert.match(parts.text, /- turn/);
  assert.match((await b.use(job, 'xray_parts', { card: 'k2', part: 'turn' })).text, /const next = by \+ 1/);
  assert.equal((await b.use(job, 'xray_parts', { card: 'k2', part: 'nope' })).wrong, true);
  assert.match((await b.use(job, 'xray_parts', { card: 'k1' })).text, /Its parts/, 'one of Hetu’s own cards opens too');
  assert.match((await b.use(job, 'xray_show', { names: ['[[k1]]', 'c1', 'k99'] })).text, /^Lit: k1, c1\.$/);
  assert.match((await b.use(job, 'xray_board')).text, /k1: slider "Speed"/);
  await b.say(job, { text: '[[k1]] turns\u202e it.', new: true }, { done: true, tokens: { in: 5, out: 3 } });
  const told = await a.all;
  assert.deepEqual([...new Set(told.filter((x) => x.read).map((x) => x.read))], [b.dial, 's']);
  assert.deepEqual(told.find((x) => x.show).show, ['k1', 'c1']);
  assert.equal(told.findLast((x) => x.names).names.inside.t1.card, b.dial);
  assert.deepEqual(told.filter((x) => x.text).at(-1), { text: '[[k1]] turns it.', new: true });
  assert.deepEqual(told.at(-1), { done: true, cost: null, way: 'plan' });
  assert.equal(await goes(b, job), 404);
  assert.equal((await b.use(job, 'xray_board')).status, 401, 'its pass is over');
});

test('a closed card is known by its kind only, also one that closes while it’s at work, and other boards aren’t there', async (t) => {
  const b = await boot(t),
    a = await b.ask('What is here?', { cards: ['m'] }),
    job = await b.next(0);
  for (const k of ['k3', 'k4'])
    for (const tool of ['xray_card', 'xray_parts']) {
      const r = await b.use(job, tool, { card: k });
      assert.match(r.text, /This card is closed/);
      assert.doesNotMatch(r.text, /SECRET|HOOKNAME/);
    }
  b.site.desk.locks.set(E, [b.dial], true);
  assert.doesNotMatch((await b.use(job, 'xray_card', { card: 'k2' })).text, /function turn/);
  assert.doesNotMatch((await b.use(job, 'xray_parts', { card: 'k2', part: 'turn' })).text, /const next/);
  assert.match((await b.use(job, 'xray_board')).text, /k2: custom card \(closed/);
  for (const card of ['k9', b.dial, '../x', 7, null])
    assert.equal((await b.use(job, 'xray_card', { card })).wrong, true);
  // A card put in while it's at work gets a new name, and the others keep theirs.
  b.put((l) => ({ ...l, panes: [pane('w', 'wave', { name: 'New wave' }), ...l.panes] }));
  const list = (await b.use(job, 'xray_board')).text;
  assert.match(list, /k5: wave "New wave"/);
  assert.match(list, /k1: slider "Speed"/);
  await b.say(job, { text: 'Done.', new: true }, { done: true });
  const told = await a.all;
  assert.equal(told.filter((x) => x.read).length, 0, 'nothing of a closed card counts as read');
  assert.equal(told.findLast((x) => x.names).names.cards.k5, 'w');
});

test('a pass opens one question, with four tools that read, and ends with it', async (t) => {
  const b = await boot(t),
    a = await b.ask('One'),
    job = await b.next(0);
  assert.deepEqual(
    (await b.rpc(job, 'tools/list')).body.result.tools.map((x) => [x.name, x.annotations.readOnlyHint]),
    [
      ['xray_board', true],
      ['xray_card', true],
      ['xray_parts', true],
      ['xray_show', true],
    ],
  );
  assert.equal((await b.rpc(job, 'ping', {}, `hetu_run_${'x'.repeat(43)}`)).status, 401);
  assert.equal(
    (await b.post(`/desk/client/live/agent/${job.job}`, {}, b.H)).status,
    404,
    'the computer’s own token has no tools',
  );
  for (const name of ['card_read', 'card_suggest', 'artifact_update', 'constructor'])
    assert.equal((await b.rpc(job, 'tools/call', { name, arguments: {} })).body.error.code, -32602, name);
  assert.equal((await b.ask('Two')).status, 429, 'one question at a time');
  for (let i = 0; i < 15; i++) await b.use(job, 'xray_show', { names: ['k1'] });
  assert.equal((await b.use(job, 'xray_board')).wrong, true, 'fifteen looks');
  a.stop();
  await until(() => b.heard.some((x) => x.type === 'stop' && x.job === job.job));
  assert.equal(await goes(b, job), 404);
  assert.equal((await b.use(job, 'xray_board')).status, 401);
});

test('nothing it reads by itself goes on to another AI, and nothing of the talk is kept', async (t) => {
  const b = await boot(t),
    turn = { ask: 'Before?', said: 'LOOKEDUP', cards: [b.dial] };
  const one = await b.ask('Again', { turns: [turn] }),
    job = await b.next(0);
  assert.match(job.request.words, /LOOKEDUP/);
  await b.say(job, { text: 'KEPTWORD', new: true }, { done: true });
  await one.all;
  await (
    await b.ask('Again', { who: 'claude', model: 'claude-opus-5-6', turns: [{ ...turn, looked: true }] })
  ).all;
  assert.match(b.box.aside, /Before\?/);
  assert.doesNotMatch(b.box.aside, /LOOKEDUP/);
  for (const { name } of b.site.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all())
    assert.doesNotMatch(
      JSON.stringify(b.site.db.prepare(`SELECT * FROM "${name}"`).all()),
      /KEPTWORD|LOOKEDUP|Again/,
      name,
    );
});

test('what it said about a card from someone else doesn’t go on into the next question', async (t) => {
  const b = await boot(t);
  b.site.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(b.art);
  assert.equal(
    b.site.made.foreign(E, {
      p: b.site.desk
        .list(E)
        .find((x) => x.id === b.board)
        .layout.panes.find((p) => p.id === b.dial),
      b: b.site.desk.list(E).find((x) => x.id === b.board),
    }),
    true,
  );
  await b.ask('Again', { turns: [{ ask: 'Before?', said: 'THEIRS', cards: [b.dial] }] });
  const { words } = (await b.next(0)).request;
  assert.match(words, /Before\?/);
  assert.doesNotMatch(words, /THEIRS/);
});

test('a subscription comes before a key, and what was chosen for the board by hand before both', async (t) => {
  const b = await boot(t, { on: false, needs: 'limit', plan: true }),
    s = await b.state();
  assert.deepEqual([s.first, s.missed], [{ who: 'client', model: 'pc/plan' }, undefined], 'another model on the plan');
  b.words({ who: 'client', model: 'pc/gemma' });
  assert.deepEqual((await b.state()).first, { who: 'client', model: 'pc/gemma' });
  const c = await boot(t);
  c.words({ who: 'claude' });
  const x = await c.state();
  assert.deepEqual([x.first.who, x.missed], ['claude', undefined], 'the board’s own AI stays');
  c.words({ who: 'client', model: 'pc/gone' });
  assert.equal((await c.state()).first.who, 'agent', 'one that’s gone counts for nothing');
  const d = await boot(t, { on: false, needs: 'limit', plan: true, planOn: false }),
    y = await d.state();
  assert.deepEqual(
    [y.first.who, y.missed],
    ['claude', { why: 'limit', on: 'Fran’s Mac' }],
    'says why it isn’t the plan',
  );
});

test('with the computer off, the usual AI is the one that’s chosen, and Claude Code says so', async (t) => {
  const b = await boot(t, { on: false }),
    s = await b.state();
  assert.deepEqual([s.minds.at(-1).who, s.minds.at(-1).ready, s.first.who], ['agent', false, 'claude']);
  assert.equal(s.missed.on, 'Fran’s Mac');
  const c = await boot(t, { alone: true }),
    only = await c.state();
  assert.equal(only.first.who, 'agent', 'with no other AI it is the one');
  const r = await b.ask('Hi');
  assert.equal(r.status, 409);
  assert.match(r.body.error, /choose another AI/);
  assert.equal(b.box.aside, undefined, 'nobody else is asked');
});

test('the page says what Claude Code may read, or why it isn’t the one, and only beside the one it’s about', () => {
  const agent = { who: 'agent', model: 'a', way: 'plan', looks: true },
    claude = { who: 'claude', model: 'c', way: 'metered' },
    known = { first: claude, missed: { why: 'limit', on: 'Fran’s Mac' } };
  assert.match(aboutMind(agent, { first: agent }), /any card on this board/);
  assert.match(aboutMind(claude, known), /today’s limit on Fran’s Mac/);
  assert.equal(aboutMind({ ...claude, model: 'other' }, known), '');
  assert.equal(aboutMind(claude, { first: claude }), '');
});

test('nobody is moved from the plan to an AI that’s paid by use when the list comes anew', () => {
  const agent = { who: 'agent', model: 'a', way: 'plan' },
    claude = { who: 'claude', model: 'c', way: 'metered' },
    both = { minds: [claude, agent], first: agent },
    key = { minds: [claude], first: claude };
  assert.equal(chosen('', both, null), 'agent a');
  assert.equal(chosen('agent a', { minds: [claude, { ...agent, ready: false }], first: claude }, both), 'agent a');
  assert.equal(chosen('agent a', key, both), '', 'gone from the list: nobody, until Fran chooses');
  assert.equal(chosen('', key, key), '', 'and it stays so');
  assert.equal(chosen('', key, null), 'claude c');
  assert.equal(chosen('claude c', both, key), 'claude c');
});

test('Claude Code is called by its name where they choose, not like the same model without tools', () => {
  assert.equal(codeName('Claude Opus on Fran’s Mac'), 'Claude Code (Opus) on Fran’s Mac');
  assert.equal(codeName('Claude Sonnet on any computer'), 'Claude Code (Sonnet) on any computer');
  assert.equal(codeName('Claude Code on Mac'), 'Claude Code on Mac');
});
