import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeCalls } from '../../src/cards/api-calls.js';
import { makeWay, PAUSED } from '../../src/system/gate.js';

const E = 'fran@example.com',
  AT = 'api.example.com/now?city={{city: Boston}}',
  KEY = 'sk-test-1234567890abcdef',
  DAY = 24 * 3600_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 408, h: 384, ...more });
const cord = (from, to, out = 'text', into = out === 'trigger' ? 'run' : 'text') => ({ from, out, to, in: into });
const api = (more = {}) =>
  pane('c', 'api', {
    does: 'GET',
    at: AT,
    blanks: [{ port: 'b1', name: 'city' }],
    picks: [{ port: 'p1', name: 'temp', path: ['now', 'temp'] }],
    ...more,
  });
const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
const answers = (is, more = {}) => ({
  status: 200,
  type: 'application/json',
  to: '',
  body: Buffer.from(typeof is === 'string' ? is : JSON.stringify(is)),
  ...more,
});

/** Hetu with one board, and an outside world that answers with reply() and writes down what came (sent). */
async function boot({
  panes = [api()],
  cables = [],
  asks = {},
  notes = {},
  reply = () => answers({ now: { temp: 3.5 } }),
  key = false,
  blocked = () => false,
  limits,
  says = 'hello',
} = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    records = makeRecords({ db, desk }),
    clock = { at: Date.UTC(2026, 11, 28, 12) },
    now = () => clock.at++,
    log = [],
    trail = {
      act: (e, kind) => (log.push({ ...e, kind }), log.length),
      tell: (e, kind) => (log.push({ ...e, kind }), log.length),
    },
    way = makeWay({ db, home: 'hetu.home.test', site: 'home.test', blocked, now }),
    keys = makeKeys({ db, secret: Buffer.alloc(32, 7), now, way }),
    b = { db, desk, made, records, clock, notes, log, way, keys, sent: [], reply, says };
  if (key)
    assert.equal(
      (await keys.add(E, { service: 'other', name: 'Weather', host: 'api.example.com', how: 'bearer', key: KEY }))
        .status,
      200,
    );
  desk.list(E);
  b.put = (layout) => {
    const x = desk.list(E)[0];
    assert.equal(
      desk.put(E, 'desk', { name: 'Desk', version: x.version, layout: { v: LAYOUT_VERSION, ...layout } }).status,
      200,
    );
  };
  b.start = () => {
    b.calls = makeCalls({
      ...{ db, desk, keys, way, trail, now, limits, home: 'hetu.home.test' },
      stampOf: made.stampOf,
      readNote: async (_, id) => notes[id] || null,
      asks: (e) => b.ai?.asks(e) || new Map(),
      strange: (e, c) => b.uses.reached(e, c),
      used: (e, c) => b.uses.forAgents(e, c),
      mine: (e, c) => desk.rowCards(e).has(c),
      holds: keys.inside,
      out: async (o) => {
        b.sent.push(o);
        const r = await b.reply(o);
        if (r instanceof Error) throw r;
        return r;
      },
    });
    b.ai = makeAi({
      ...{ db, desk, now, calls: b.calls, keyFor: () => 'k', pause: async () => {} },
      readNote: async (_, id) => notes[id] || null,
      outsOf: made.outsOf,
      rowsOf: records.textOf,
      fetchImpl: async () => new Response(sse(b.says)),
    });
    b.uses = makeUses({ db, desk, made, records, now });
    b.ai.withTools(b.uses);
  };
  b.start();
  b.put({ panes, cables });
  for (const [id, ask] of Object.entries(asks)) b.ai.save(E, id, { ask });
  b.card = (id = 'c') => b.ai.state(E, 'desk').cards.find((c) => c.card === id);
  b.settle = async () => {
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (b.ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  b.run = async (from = 'c') => {
    const r = b.ai.run(E, 'desk', from);
    await b.settle();
    return r;
  };
  b.answer = async (yes = true, { once = false, a = b.card().asking[0] } = {}) => {
    const r = await b.ai.decide(E, 'desk', 'c', a.chain, yes, null, a.n, 0, once);
    await b.settle();
    return r;
  };
  return b;
}

test('nothing goes out before a yes, which shows the whole request; then it asks by itself', async () => {
  const b = await boot();
  await b.run();
  assert.equal(b.sent.length, 0);
  const [a] = b.card().asking;
  assert.deepEqual([a.does, a.address, a.each, a.key], ['GET', 'https://api.example.com/now?city=Boston', '', null]);
  assert.equal(b.ai.waiting(E)[0].to, 'api.example.com');
  assert.equal(
    (await b.answer(true, { a: { ...a, n: 'other' } })).status,
    409,
    'a yes is for the question that was shown',
  );
  assert.equal(b.sent.length, 0);
  assert.equal((await b.answer()).status, 200);
  assert.equal(b.sent[0].path, '/now?city=Boston');
  assert.deepEqual(b.card().api.hands, { text: '{"now":{"temp":3.5}}', p1: '3.5' });
  assert.deepEqual(b.card().api.parts, [{ path: ['now', 'temp'], value: '3.5' }]);
  await b.run();
  assert.equal(b.sent.length, 2);
  assert.equal(b.calls.yeses(E)[0].host, 'api.example.com');
  const entry = JSON.stringify(b.log.filter((e) => e.do === 'api'));
  assert.ok(
    entry.includes('api.example.com') && !entry.includes('Boston') && !entry.includes('3.5'),
    'the log has the site, not the words',
  );
});

test('just this once, and no', async () => {
  const b = await boot();
  await b.run();
  await b.answer(true, { once: true });
  assert.equal(b.sent.length, 1);
  await b.run();
  assert.equal(b.card().asking.length, 1, 'it asks again');
  await b.answer(false);
  assert.equal(b.sent.length, 1);
  assert.equal(b.card().problem, 'You said no.');
});

test('any change to what was allowed asks again, also when it’s put back; a new outlet or place doesn’t', async () => {
  const first = { panes: [api(), pane('t', 'timer', { every: 60 })], cables: [cord('t', 'c', 'trigger')] },
    b = await boot(first);
  const allowed = async () => {
    const as = await b.calls.wiring(E, 'c');
    return b.calls.allowed(E, 'c', as);
  };
  const yes = async () => {
    b.put(first);
    b.calls.allow(E, 'c', await b.calls.wiring(E, 'c'));
    assert.ok(await allowed());
  };
  for (const more of [
    { at: 'api.example.com/other?city={{city: Boston}}' },
    { at: 'api.example.com/now?city={{city: Paris}}' },
    { does: 'POST' },
    { heads: [{ name: 'accept', value: 'text/csv' }] },
    { keyed: true },
    { most: 400 },
  ]) {
    await yes();
    b.put({ ...first, panes: [api(more), first.panes[1]] });
    b.put(first);
    assert.equal(await allowed(), false, JSON.stringify(more));
  }
  await yes();
  b.put({
    panes: [...first.panes, pane('n', 'note', { piece: 'x1y2' })],
    cables: [...first.cables, cord('n', 'c', 'text', 'b1')],
  });
  b.put(first);
  assert.equal(await allowed(), false, 'a new cord');
  await yes();
  b.put({ ...first, panes: [api({ x: 700, picks: [] }), first.panes[1]] });
  assert.ok(await allowed());
});

test('words that change unseen are asked about each time, a stranger’s too', async () => {
  const each = async (panes, cables, more) => {
    const b = await boot({ panes: [api(more), ...panes], cables });
    return b.calls.eachTime(E, 'c');
  };
  const into = (from) => [cord(from, 'c', 'text', 'b1')],
    number = { fills: [{ name: 'city', is: 'number' }] };
  assert.equal(await each([pane('n', 'note', { piece: 'x1y2' })], into('n')), '');
  assert.equal(await each([pane('r', 'records')], [cord('r', 'c', 'text', 'b1')]), 'others');
  assert.equal(await each([pane('h', 'hook')], into('h')), 'outside');
  assert.equal(await each([pane('h', 'hook')], into('h'), number), 'outside', 'what a webhook gets can be hers');
  assert.equal(
    await each([pane('h', 'hook')], [cord('h', 'c', 'trigger')]),
    '',
    'reading that a stranger only sets off',
  );
  assert.equal(await each([pane('h', 'hook')], [cord('h', 'c', 'trigger')], { does: 'POST' }), 'others');
  assert.equal(await each([], [], { does: 'DELETE' }), 'delete');
});

test('a stranger’s number may fill a request that reads, and nothing else may', async () => {
  const cards = [pane('m', 'made', { made: 'a1', ports: { in: [], out: [{ name: 'n', type: 'text', label: 'N' }] } })];
  const calls = (more, strange = true, mine = false) =>
    makeCalls({
      db: new DatabaseSync(':memory:'),
      desk: {
        list: () => [{ id: 'd', layout: { panes: [api(more), ...cards], cables: [cord('m', 'c', 'n', 'b1')] } }],
      },
      strange: () => strange,
      mine: () => mine,
    }).eachTime(E, 'c');
  const fills = [{ name: 'city', is: 'number' }];
  assert.equal(calls({ fills }), '');
  assert.equal(calls({}), 'outside');
  assert.equal(calls({ fills }, true, true), 'outside', 'something of hers reached that card');
  assert.equal(calls({ fills, does: 'POST' }), 'outside');
  assert.equal(calls({ fills: [{ name: 'city', is: 'one', of: ['a', 'b'] }] }), '');
});

test('changing something: the yes ends after 30 days, or after three failures in a row, and nothing is repeated', async () => {
  const b = await boot({
    panes: [api({ does: 'POST', at: 'api.example.com/x', blanks: [], picks: [], sends: '{"a":1}' })],
  });
  await b.run();
  await b.answer();
  assert.equal(b.sent[0].body, '{"a":1}');
  b.clock.at += 29 * DAY;
  await b.run();
  assert.equal(b.sent.length, 2);
  b.clock.at += 2 * DAY;
  await b.run();
  assert.equal(b.sent.length, 2);
  await b.answer();
  assert.equal(b.sent.length, 3);
  b.reply = () => Object.assign(new Error('t'), { name: 'TimeoutError' });
  for (let i = 0; i < 3; i++) await b.run();
  assert.equal(b.sent.length, 6, 'each was sent once');
  assert.match(b.card().problem, /may have arrived/);
  await b.run();
  assert.equal(b.sent.length, 6);
  assert.equal(b.card().asking.length, 1);
});

test('deleting is asked about every time', async () => {
  const b = await boot({
    panes: [api({ does: 'DELETE', at: 'api.example.com/x/1', blanks: [], picks: [] })],
    reply: () => answers('', { status: 204, type: '' }),
  });
  for (let i = 1; i < 3; i++) {
    await b.run();
    assert.equal(b.card().asking[0].each, 'delete');
    await b.answer();
    assert.equal(b.sent.length, i);
    assert.equal(b.card().answer, 'Done');
  }
});

test('a key goes in on the server, only for its site, and out of nothing', async () => {
  const b = await boot({
    key: true,
    panes: [api({ keyed: true })],
    reply: (o) => answers({ now: { temp: 1 }, you_sent: o.headers }),
  });
  await b.run();
  const [a] = b.card().asking;
  assert.equal(a.key.name, 'Weather');
  assert.equal(b.ai.waiting(E)[0].key, true);
  await b.answer();
  assert.equal(b.sent[0].headers.authorization, `Bearer ${KEY}`);
  assert.ok(!JSON.stringify(b.ai.state(E, 'desk')).includes(KEY));
  assert.match(b.card().answer, /Bearer \[key\]/);
  b.put({ panes: [api({ keyed: true, at: 'api.other.com/x', blanks: [] })], cables: [] });
  await b.run();
  assert.equal(b.sent.length, 1);
  assert.match(b.card().problem, /Add a key for api\.other\.com/);
  b.put({ panes: [api({ at: `api.example.com/x?q=${KEY}`, blanks: [] })], cables: [] });
  await b.run();
  assert.match(b.card().problem, /One of your API keys/);
});

test('the gate: Hetu itself, blocked sites and a pause', async () => {
  const b = await boot({ blocked: (_, h) => h === 'api.bad.com' });
  for (const [at, says] of [
    ['hetu.home.test/x', /Hetu’s own/],
    ['graph.home.test/x', /Hetu’s own/],
    ['api.bad.com/x', /blocked/],
  ]) {
    b.put({ panes: [api({ at, blanks: [] })], cables: [] });
    await b.run();
    assert.match(b.card().problem, says);
  }
  b.put({ panes: [api()], cables: [] });
  await b.run();
  b.way.pause(E, true);
  const r = await b.answer();
  assert.equal(r.status, 409);
  assert.equal(r.error, PAUSED);
  b.way.pause(E, false);
  assert.equal((await b.answer()).status, 200);
  assert.equal(b.sent.length, 1);
});

test('answers it can’t use end in words: a redirect, an error, a file, and limits', async () => {
  const b = await boot({ limits: { perMinute: 4 } });
  await b.run();
  await b.answer();
  for (const [r, says] of [
    [answers('', { status: 302, to: 'https://elsewhere.example/x' }), /to elsewhere\.example \(302\)/],
    [answers('no', { status: 500 }), /trouble of its own/],
    [answers('GIF89a', { type: 'image/gif' }), /isn’t text/],
  ]) {
    b.reply = () => r;
    await b.run();
    assert.match(b.card().problem, says);
  }
  await b.run();
  assert.match(b.card().problem, /4 times a minute/);
  assert.equal(b.sent.length, 4);
  b.clock.at += 60_000;
  b.put({ panes: [api({ most: 4 })], cables: [] });
  await b.run();
  await b.answer();
  assert.match(b.card().problem, /has had its 4/);
});

test('in a chain: what an AI writes fills it, and only the outlets that got something go on', async () => {
  const panes = [
      pane('a', 'ai'),
      api({
        picks: [
          { port: 'p1', name: 'temp', path: ['now', 'temp'] },
          { port: 'p2', name: 'gone', path: ['nope'] },
        ],
      }),
      pane('y', 'ai'),
      pane('z', 'ai'),
    ],
    b = await boot({
      panes,
      cables: [cord('a', 'c', 'text', 'b1'), cord('c', 'y', 'p1'), cord('c', 'z', 'p2')],
      asks: { a: 'A city', y: 'Say it', z: 'Never' },
      says: 'New York',
    });
  await b.run('a');
  assert.equal(b.card().asking[0].address, 'https://api.example.com/now?city=New%20York');
  await b.answer();
  assert.equal(b.card('y').answer, 'New York');
  assert.equal(b.card('z').answer, '');
  assert.match(b.card().problem, /had no “gone”/);
  assert.match(b.ai.history(E, 'y')[0].cameIn[0].text, /^3\.5$/);
  assert.ok(b.desk.rowCards(E).has('y'), 'what it gave is kept from agents');
  assert.ok(b.uses.reached(E, 'y'), 'and counts as from outside');
});

test('a restart sends nothing twice, and a question is still there after it', async () => {
  const b = await boot();
  await b.run();
  b.start();
  assert.equal(b.card().asking.length, 1);
  assert.equal((await b.answer()).status, 200);
  assert.equal(b.sent.length, 1);
  b.reply = () => new Promise(() => {});
  b.ai.run(E, 'desk', 'c');
  while (b.sent.length < 2) await new Promise((r) => setTimeout(r, 2));
  b.reply = () => answers({});
  b.start();
  await b.ai.tick();
  await b.settle();
  assert.equal(b.sent.length, 2);
  assert.match(b.card().problem, /restarted while this was being sent/);
});
