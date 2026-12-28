import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { makeAi, reached } from '../../src/agents/ai.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeUsage, paidBy, usesOf, usesIn, tally } from '../../src/agents/usage.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { short, dollars, about, average, each, together, ways } from '../../desk/agents/usage.js';

const E = 'fran@example.com',
  HOUR = 3600_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const cord = (from, to, out = 'text', into = out === 'trigger' ? 'run' : 'text') => ({ from, out, to, in: into });
const sse = (text, tin, tout) =>
  [
    { type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: tin, output_tokens: 1 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: tout } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
/** A desk whose Claude uses 1000 tokens in and 500 out each time: $0.014. boards: { id: { panes, cables } }. */
function boot(boards, more = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    prompts = [],
    clock = { at: Date.UTC(2026, 11, 22, 12) };
  desk.list(E);
  const put = (id, layout) =>
    desk.put(E, id, { name: id, version: desk.list(E).find((b) => b.id === id)?.version, layout });
  for (const [id, layout] of Object.entries(boards)) put(id, layout);
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    pause: async () => {},
    now: () => clock.at,
    readNote: async () => null,
    fetchImpl: async (_, o) => {
      prompts.push(JSON.parse(o.body).messages[0].content);
      return more.reply?.(prompts.at(-1), o) || new Response(sse('done', 1000, 500));
    },
    ...more.ai,
  });
  for (const b of Object.values(boards))
    for (const p of b.panes) if (p.app === 'ai') ai.save(E, p.id, { ask: `ask ${p.id}` });
  const settle = async () => {
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (!db.prepare('SELECT 1 FROM desk_chains').get()) return;
    }
    throw new Error('never settled');
  };
  const go = async (from, board = 'desk') => {
    const r = ai.run(E, board, from);
    assert.equal(r.status, 200, r.error);
    await settle();
  };
  const used = (board = 'desk') => ai.state(E, board).usage;
  return {
    ai,
    db,
    desk,
    put,
    prompts,
    clock,
    settle,
    go,
    used,
    meter: (id, board = 'desk') => ai.state(E, board).meters[id],
    text: (id) => ai.state(E, 'desk').cards.find((c) => c.card === id).answer,
  };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('what an answer used and cost: by model, with the cache, long prompts and a model that took over', () => {
  const [a] = usesOf('claude-opus-5-6', { input_tokens: 1000, output_tokens: 500 });
  assert.deepEqual([a.model, a.in, a.out], ['opus-5-6', 1000, 500]);
  near(a.cost, 0.014);
  const [cached] = usesOf('claude-sonnet-4-5-20250929', {
    input_tokens: 100,
    cache_read_input_tokens: 10_000,
    cache_creation_input_tokens: 2000,
    cache_creation: { ephemeral_1h_input_tokens: 1000 },
    output_tokens: 0,
  });
  assert.equal(cached.in, 12_100);
  near(cached.cost, (100 * 3 + 1000 * 3.75 + 1000 * 6 + 10_000 * 0.3) / 1e6);
  near(usesOf('claude-haiku-5-5', { input_tokens: 100_000, output_tokens: 0 })[0].cost, 0.01);
  near(usesOf('claude-haiku-5-5', { input_tokens: 200_000, output_tokens: 0 })[0].cost, 0.1);
  assert.equal(usesOf('claude-next-9', { input_tokens: 5, output_tokens: 5 })[0].cost, null, 'no price made up');
  const two = usesOf('claude-opus-4-8', {
    input_tokens: 10,
    output_tokens: 20,
    iterations: [
      { type: 'message', model: 'claude-opus-5-6', input_tokens: 10, output_tokens: 1 },
      { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 10, output_tokens: 20 },
    ],
  });
  assert.deepEqual(
    two.map((u) => [u.model, u.in, u.out]),
    [
      ['opus-5-6', 10, 1],
      ['opus-4-8', 10, 20],
    ],
  );
  assert.deepEqual(
    [usesOf('x', null), usesOf('x', { input_tokens: 'many' }), usesOf('constructor', { input_tokens: 1 })[0].cost],
    [[], [], null],
  );
});
test('a stream says the whole so far each time, and one cut off still counts what went in', () => {
  const t = tally('claude-opus-5-6');
  assert.deepEqual(t.uses(), []);
  t.note({ type: 'message_start', message: { usage: { input_tokens: 9, output_tokens: 1 } } });
  assert.deepEqual([t.uses()[0].model, t.uses()[0].in], ['opus-5-6', 9]);
  t.note({ type: 'message_delta', usage: { output_tokens: 5, input_tokens: null } });
  t.note({ type: 'message_delta', usage: { output_tokens: 7 } });
  assert.deepEqual([t.uses()[0].in, t.uses()[0].out], [9, 7]);
  assert.equal(usesIn('text/event-stream; charset=utf-8', sse('hi', 9, 7))[0].out, 7);
  assert.equal(
    usesIn(
      'application/json',
      Buffer.from('{"model":"claude-sonnet-5-6","usage":{"input_tokens":3,"output_tokens":4}}'),
    )[0].model,
    'sonnet-5-6',
  );
  assert.deepEqual(
    [
      usesIn('application/json', '{"usage": oops'),
      usesIn('text/event-stream', 'data: {oops\n'),
      usesIn('application/json', '{"data":[]}'),
    ],
    [[], [], []],
  );
});
test('a day, a week and a month, kept a little longer than that, and each person’s own', () => {
  const clock = { at: Date.UTC(2026, 11, 1) },
    db = new DatabaseSync(':memory:'),
    u = makeUsage({ db, now: () => clock.at });
  const uses = [{ model: 'opus-5-6', in: 100, out: 10, cost: 0.5 }];
  u.add(E, { board: 'desk', card: 'a', uses, runs: 1 });
  clock.at += 3 * 24 * HOUR;
  u.add(E, { board: 'desk', card: 'a', uses, runs: 1 });
  u.add('Friend@example.com', { board: 'desk', card: 'a', uses, runs: 1 });
  const t = u.of('FRAN@example.com', 'desk').total;
  assert.deepEqual([t.day.in, t.week.in, t.month.in, t.month.runs], [100, 200, 200, 2]);
  clock.at += 40 * 24 * HOUR;
  u.add(E, { board: 'desk', card: 'b', runs: 1, failed: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM desk_usage WHERE email = ?').get(E).n, 1);
  assert.deepEqual([u.of(E, 'desk').total.month.failed, u.of(E, 'desk').cards.a], [1, undefined]);
});

test('each card shows what it used, and the board the sum', async () => {
  const b = boot(
    {
      desk: {
        panes: [
          pane('a', 'ai'),
          pane('r', 'route', { ways: ['yes'], by: 'claude' }),
          pane('w', 'route', { ways: ['done'] }),
        ],
        cables: [cord('a', 'r'), cord('a', 'w')],
      },
    },
    { reply: (p) => (/Decide which/.test(p) ? new Response(sse('1', 200, 2)) : null) },
  );
  await b.go('a');
  const u = b.used();
  assert.deepEqual(
    [u.cards.a.day.in, u.cards.a.day.out, u.cards.r.day.in, u.cards.w],
    [1000, 500, 200, undefined],
    'a Switch that looks for words is free',
  );
  assert.deepEqual([u.total.day.runs, u.total.day.in, u.all.day.in], [2, 1200, 1200]);
  near(u.cards.a.day.cost, 0.014);
  assert.equal(b.ai.history(E, 'a')[0].tokens, 1500);
});
test('a chain card shows what its board used, counted once in all; a failure inside is one failure', async () => {
  const b = boot(
    {
      desk: { panes: [pane('c', 'chain', { board: 'inner' })] },
      inner: {
        panes: [pane('in', 'enter'), pane('x', 'ai'), pane('y', 'ai')],
        cables: [cord('in', 'x', 'trigger'), cord('x', 'y')],
      },
    },
    { reply: (p) => (/ask y/.test(p) ? new Response(sse('', 1000, 500)) : null) },
  );
  await b.go('c');
  assert.deepEqual([b.used().cards.c.day.in, b.used().total.day.runs, b.used().total.day.failed], [2000, 2, 1]);
  assert.deepEqual([b.used('inner').total.day.in, b.used().all.day.in, b.used().all.day.failed], [2000, 2000, 1]);
});
test('a pinned answer costs nothing; a call turned away is a failure without tokens; Stop is neither', async () => {
  const b = boot(
    { desk: { panes: [pane('a', 'ai')] } },
    { reply: () => new Response('{"error":{}}', { status: 401 }) },
  );
  await b.go('a');
  assert.deepEqual([b.used().total.day.failed, b.used().total.day.runs, b.used().total.day.in], [1, 0, 0]);
  const p = boot({ desk: { panes: [pane('a', 'ai')] } });
  await p.go('a');
  p.put('desk', { panes: [pane('a', 'ai', { pinned: true })] });
  await p.go('a');
  assert.equal(p.used().total.day.runs, 1);
  const s = boot(
    { desk: { panes: [pane('a', 'ai')] } },
    { reply: (_, o) => new Promise((_r, no) => o.signal.addEventListener('abort', () => no(new Error('stopped')))) },
  );
  s.ai.run(E, 'desk', 'a');
  await new Promise((r) => setTimeout(r, 5));
  s.ai.stop(E, 'desk');
  await s.settle();
  assert.equal(s.used().total.day.failed, 0);
});
test('what a custom card asks Claude with a key counts for that card, and nothing else it asks does', async () => {
  const b = boot({ desk: { panes: [pane('m', 'made', { made: 'abcdef12' })] } }),
    stamp = 'a'.repeat(64);
  let reply = {
    status: 200,
    type: 'application/json',
    body: '{"model":"claude-sonnet-5-6","usage":{"input_tokens":1000,"output_tokens":100}}',
  };
  const keys = makeKeys({
    db: b.db,
    secret: Buffer.alloc(32, 1),
    send: async () => ({ ...reply, body: Buffer.from(reply.body) }),
    spent: b.ai.spent,
  });
  const claude = (await keys.add(E, { service: 'anthropic', key: 'sk-ant-0123456789' })).id,
    other = (await keys.add(E, { service: 'openai', key: 'sk-other-0123456789' })).id;
  for (const id of [claude, other]) keys.allow(E, id, 'm', { title: 'M', stamp });
  const send = (id, path = '/v1/messages') => keys.send(E, id, { card: 'm', stamp, method: 'POST', path, body: '{}' });
  assert.equal((await send(claude)).reply.status, 200);
  await send(other);
  assert.deepEqual([b.used().cards.m.day.in, b.used().cards.m.day.runs], [1000, 1]);
  near(b.used().cards.m.day.cost, 0.003);
  reply = { status: 529, type: 'application/json', body: '{"error":{}}' };
  await send(claude);
  await send(claude, '/v1/models');
  assert.deepEqual([b.used().cards.m.day.failed, b.used().cards.m.day.runs], [1, 1]);
});

const meter = (more = {}) => pane('u', 'usage', { what: 'tokens', limit: 2000, on: true, ...more });
test('a Usage card goes off once when its limit is reached, and what it sets off isn’t in its count', async () => {
  const b = boot({ desk: { panes: [pane('a', 'ai'), meter(), pane('after', 'ai')], cables: [cord('u', 'after')] } });
  await b.go('a');
  assert.equal(b.prompts.length, 1);
  assert.equal(b.meter('u').value, 1500);
  await b.go('a');
  assert.equal(b.prompts.length, 3);
  assert.match(
    b.prompts[2],
    /<incoming from="Usage">\n\*\*3,000 tokens\*\* in the last 24 hours on this board\. The limit is 2,000\./,
  );
  assert.deepEqual(
    [b.meter('u').value, b.meter('u').over, b.used().total.day.in + b.used().total.day.out],
    [3000, true, 4500],
    'the board’s total has it all',
  );
  await b.ai.tick();
  await b.go('a');
  await b.settle();
  assert.equal(b.prompts.length, 4, 'not again while it’s over');
});
test('what a Usage card sets off inside a chain card doesn’t count either', async () => {
  const b = boot({
    desk: {
      panes: [pane('a', 'ai'), meter({ of: 'all' }), pane('c', 'chain', { board: 'inner' })],
      cables: [cord('u', 'c')],
    },
    inner: { panes: [pane('in', 'enter'), pane('x', 'ai')], cables: [cord('in', 'x')] },
  });
  await b.go('a');
  await b.go('a');
  assert.deepEqual([b.prompts.length, b.meter('u').value, b.used('inner').total.day.runs], [3, 3000, 1]);
});
test('it waits for the limit to be reached from below, and rests an hour', async () => {
  const b = boot({ desk: { panes: [pane('a', 'ai')] } }),
    cables = [cord('u', 'after')],
    panes = (m) => ({ panes: [pane('a', 'ai'), m, pane('after', 'ai')], cables });
  await b.go('a');
  await b.go('a');
  b.put('desk', panes(meter()));
  await b.ai.tick();
  await b.settle();
  assert.deepEqual([b.prompts.length, b.meter('u').over, b.meter('u').firedAt], [2, true, null], 'over when turned on');
  b.clock.at += 25 * HOUR;
  await b.ai.tick();
  assert.equal(b.meter('u').over, false);
  await b.ai.save(E, 'after', { ask: 'after' });
  await b.go('a');
  await b.go('a');
  assert.equal(b.prompts.length, 5, 'reached anew');
  // As if it went under and over again within the hour.
  const fired = b.meter('u').firedAt;
  assert.equal(fired, b.clock.at);
  b.db.prepare('UPDATE desk_meters SET over = 0').run();
  await b.ai.tick();
  await b.settle();
  assert.equal(b.prompts.length, 5, 'resting');
  b.clock.at += HOUR;
  await b.ai.tick();
  await b.settle();
  assert.equal(b.prompts.length, 6);
  b.put('desk', panes(meter({ on: undefined })));
  await b.ai.tick();
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_meters').get().n, 0);
});
test('set to something else, it says nothing of when it last went off', async () => {
  const b = boot({ desk: { panes: [pane('a', 'ai'), meter({ limit: 1000 })] } });
  await b.go('a');
  assert.ok(b.meter('u').firedAt);
  b.put('desk', { panes: [pane('a', 'ai'), meter({ limit: 9000 })] });
  assert.deepEqual([b.meter('u').firedAt, b.meter('u').over], [null, false]);
});
test('at the day’s last run it waits for the next one it may do, and then goes off', async () => {
  const b = boot(
    {
      desk: {
        panes: [pane('a', 'ai'), meter({ what: 'runs', limit: 2 }), pane('after', 'ai')],
        cables: [cord('u', 'after')],
      },
    },
    { ai: { perDay: 2 } },
  );
  await b.go('a');
  b.clock.at += 2 * HOUR;
  await b.go('a');
  assert.deepEqual([b.prompts.length, b.meter('u').owed, b.meter('u').firedAt], [2, true, null]);
  b.clock.at += 22.5 * HOUR;
  await b.ai.tick();
  await b.settle();
  assert.equal(b.prompts.length, 3);
  assert.match(b.prompts[2], /\*\*2 AI runs\*\*/);
  assert.equal(b.meter('u').owed, false);
  // What needs no Claude isn't kept waiting.
  const c = boot(
    {
      desk: {
        panes: [pane('a', 'ai'), meter({ what: 'runs', limit: 1 }), pane('ok', 'ask')],
        cables: [cord('u', 'ok')],
      },
    },
    { ai: { perDay: 1 } },
  );
  c.ai.run(E, 'desk', 'a');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.ai.state(E, 'desk').cards.find((x) => x.card === 'ok').asking.length, 1);
});
test('a chain card that’s stopped still shows what its board used', async () => {
  const enc = new TextEncoder(),
    b = boot(
      {
        desk: { panes: [pane('c', 'chain', { board: 'inner' })] },
        inner: { panes: [pane('in', 'enter'), pane('x', 'ai')], cables: [cord('in', 'x', 'trigger')] },
      },
      {
        reply: (_, o) =>
          new Response(
            new ReadableStream({
              start(s) {
                s.enqueue(enc.encode(sse('x', 1000, 1).split('\n\n')[0] + '\n\n'));
                o.signal.addEventListener('abort', () => s.error(new Error('stopped')));
              },
            }),
          ),
      },
    );
  b.ai.run(E, 'desk', 'c');
  await new Promise((r) => setTimeout(r, 20));
  b.ai.stop(E, 'desk', 'c');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([b.used('inner').total.day.in, b.used().cards.c?.day.in], [1000, 1000]);
});
test('a run that joins the queue is seen there at once', async () => {
  const b = boot({
    desk: {
      panes: [pane('a', 'ai'), pane('go', 'button'), meter({ what: 'waiting', limit: 2 })],
      cables: [cord('go', 'a', 'trigger')],
    },
  });
  await b.ai.tick();
  for (let i = 0; i < 3; i++) b.ai.run(E, 'desk', 'go');
  await null;
  assert.ok(b.meter('u').firedAt);
  await b.settle();
});
test('turned on just before the run that crosses the limit, it still goes off', async () => {
  const b = boot({ desk: { panes: [pane('a', 'ai'), meter({ limit: 1000 })] } });
  await b.go('a');
  assert.match(b.text('u'), /1,500 tokens/, 'with nothing plugged in it says so for custom cards and its own text');
  assert.equal(b.ai.run(E, 'desk', 'u').status, 400, 'no one presses it');
});
test('cost, runs, failures and runs waiting', async () => {
  const b = boot({
    desk: {
      panes: [
        pane('a', 'ai'),
        pane('go', 'button'),
        ...['cost', 'runs', 'failed', 'waiting'].map((what) => pane(what, 'usage', { what, limit: 1 })),
      ],
      cables: [cord('go', 'a', 'trigger')],
    },
  });
  for (let i = 0; i < 3; i++) b.ai.run(E, 'desk', 'go');
  assert.equal(b.meter('waiting').value, 2);
  await b.settle();
  near(b.meter('cost').value, 0.042);
  assert.deepEqual([b.meter('runs').value, b.meter('failed').value, b.meter('waiting').value], [3, 0, 0]);
  assert.match(
    reached({ what: 'cost', limit: 1, of: 'all' }, 1.234),
    /About \$1\.23 of metered AI\*\* in the last 24 hours on all boards\. The limit is \$1\.00/,
  );
});
test('a Usage card’s settings and ports', () => {
  const read = (p) => {
    const { what, limit, of, on } = migrate({ v: 9, panes: [pane('u', 'usage', p)] }).panes[0];
    return [what, limit, of, on];
  };
  assert.deepEqual(read({}), ['cost', 1, undefined, undefined]);
  assert.deepEqual(read({ what: 'constructor', limit: -4, of: 'x', on: 'yes' }), ['cost', 0.01, undefined, undefined]);
  assert.deepEqual(read({ what: 'runs', limit: 2.6, of: 'all', on: true }), ['runs', 3, 'all', true]);
  assert.deepEqual(
    portsOf(pane('u', 'usage')).out.map((p) => [p.name, p.type]),
    [
      ['level', 'number'],
      ['text', 'text'],
      ['trigger', 'trigger'],
    ],
  );
  const layout = { panes: [pane('u', 'usage'), pane('f', 'filter')], cables: [] };
  assert.equal(refusal(layout, { from: 'u', out: 'level', to: 'f', in: 'amount' }), '');
});
test('the average per run', () => {
  const no = { in: 0, out: 0, cost: 0, runs: 0, failed: 0, unpriced: 0 },
    day = { in: 42_000, out: 9000, cost: 0.348, runs: 14, failed: 2, unpriced: 0 },
    month = { ...day, in: 91_000, runs: 20 };
  assert.equal(
    each({ day, week: day, month }),
    'Average per run: 3,643 tokens, about $0.025 metered, over 14 runs in the last 24 hours.',
  );
  assert.equal(
    each({ day: no, week: day, month }),
    'Average per run: 5,000 tokens, about $0.017 metered, over 20 runs in the last 30 days.',
    'nothing ran today',
  );
  assert.equal(
    average({ day: { ...no, failed: 1 }, week: no, month: no }),
    null,
    'a failure before any AI was asked is no run',
  );
  assert.equal(
    average({ day: { ...day, unpriced: 10 }, week: day, month }).cost,
    null,
    'a cost for only part of the tokens is no average',
  );
  assert.doesNotMatch(each({ day: { ...day, cost: 0 }, week: day, month }), /\$/, 'on your own computer');
  const both = together(
    { a: { day, week: day, month }, b: { day: { ...day, in: 0, out: 1000, runs: 6 }, week: day, month } },
    ['a', 'b'],
  );
  assert.equal(average(both).tokens, 2600, 'a folder: by run, not by card');
});
test('how figures read', () => {
  assert.deepEqual([0, 940, 999, 1200, 9960, 38_400, 999_600, 1_400_000].map(short), [
    '0',
    '940',
    '999',
    '1.2k',
    '10k',
    '38k',
    '1M',
    '1.4M',
  ]);
  assert.deepEqual([0, 0.004, 1.5, 1234].map(dollars), ['$0.00', 'under $0.01', '$1.50', '$1,234']);
  const one = { in: 1000, out: 204, cost: 0.02, runs: 1, failed: 1, unpriced: 0 },
    u = { day: one, week: one, month: one };
  assert.equal(
    about(u),
    '1,204 tokens in the last 24 hours, about $0.02 metered, 1 run, 1 failed. 30 days: 1.2k, about $0.02 metered.',
  );
  assert.deepEqual([together({ a: u, b: u }, ['a', 'b', 'c']).day.in, together({}, ['a'])], [2000, null]);
});

const PLAN = { client: true, plan: true, away: true, name: 'Claude Opus on Mac' },
  use = (more = {}) => [{ model: 'x', in: 1000, out: 500, cost: 0, ...more }];
test('how tokens are paid for: only an API key’s are money', () => {
  const way = (mind, u) => paidBy(mind, use(u))[0].way,
    openrouter = { base: 'https://openrouter.ai/api/v1', asks: { want: { id: 'key-1' } } },
    router = { base: 'https://llm.example.com/v1', asks: { want: { id: 'key-2' } } };
  assert.equal(
    way({ asks: { want: { service: 'anthropic' } } }, { cost: null }),
    'metered',
    'also without a known price',
  );
  assert.deepEqual(
    [way(openrouter, { cost: null }), way(router, { cost: 0.1 }), way(router, { cost: null })],
    ['metered', 'metered', ''],
  );
  assert.deepEqual(
    [way(PLAN), way({ client: true }), way({ client: true, away: true })],
    ['plan', 'local', ''],
    'a model some service runs could be on any terms',
  );
  const [u] = paidBy(PLAN, use());
  assert.equal(u.cost, 0);
  near(u.worth, 0.014);
  assert.equal(paidBy({ ...PLAN, name: 'Something new' }, use())[0].worth, 0, 'no price made up');
});
test('a plan’s tokens are counted beside the cost, never in it', () => {
  const u = makeUsage({ db: new DatabaseSync(':memory:') }),
    add = (mind, more) => u.add(E, { board: 'desk', card: 'a', uses: paidBy(mind, use(more)), runs: 1 });
  add({ asks: { want: { service: 'anthropic' } } }, { cost: 0.014 });
  add(PLAN);
  add({ client: true });
  add({ client: true, away: true });
  const day = u.of(E, 'desk').total.day;
  near(day.cost, 0.014);
  near(u.lately(E).cost, 0.014);
  near(day.worth, 0.014);
  assert.deepEqual(
    [day.in + day.out, day.plan, day.local, day.unknown, day.unpriced, day.runs],
    [6000, 1500, 1500, 1500, 0, 4],
    'one model in one hour, four ways',
  );
  assert.deepEqual(
    ways(day).map((w) => [w.name, w.tokens, w.says]),
    [
      ['Metered', 1500, 'about $0.01'],
      ['Subscription', 1500, 'included'],
      ['Local', 1500, 'free'],
      ['Not known', 1500, 'no cost shown'],
    ],
  );
  const all = { day, week: day, month: day };
  assert.match(
    about(all),
    /about \$0\.01 metered, 1\.5k in your subscription, 1\.5k free on your computer, 1\.5k not known/,
  );
  assert.equal(average(all).cost, null, 'no price per run over runs that were paid for in different ways');
  const only = { ...day, in: 1000, out: 500, cost: 0, local: 0, unknown: 0 };
  assert.doesNotMatch(about({ day: only, week: only, month: only }), /\$/, 'a plan alone shows no money');
});
test('an estimate from before this was kept stays money only where it had a cost', () => {
  const db = new DatabaseSync(':memory:'),
    hour = Math.floor(Date.now() / HOUR);
  db.exec(`CREATE TABLE desk_usage (email TEXT NOT NULL, hour INTEGER NOT NULL, board TEXT NOT NULL, card TEXT NOT NULL, model TEXT NOT NULL, inside INTEGER NOT NULL, meter INTEGER NOT NULL,
      tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL, cost REAL NOT NULL, unpriced INTEGER NOT NULL, runs INTEGER NOT NULL, failed INTEGER NOT NULL, PRIMARY KEY (email, hour, board, card, model, inside, meter)) WITHOUT ROWID;
    INSERT INTO desk_usage VALUES ('${E}', ${hour}, 'desk', 'a', 'opus-5-6', 0, 0, 1000, 500, 0.014, 0, 1, 0), ('${E}', ${hour}, 'desk', 'a', 'mac/abc', 0, 0, 70, 30, 0, 0, 1, 0)`);
  makeUsage({ db });
  const day = makeUsage({ db }).of(E, 'desk').total.day;
  assert.deepEqual([day.in + day.out, day.unknown, day.plan, day.runs], [1600, 100, 0, 2]);
  near(day.cost, 0.014);
});
