// A few more AI runs once a day's are used up: when the desk asks, what it says they cost, and the yes (src/agents/ai-more.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { AGAIN, MORE_RUNS } from '../../src/agents/ai-more.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  HOUR = 3600_000;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const sse = [
  { type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: 1000, output_tokens: 1 } } },
  { type: 'content_block_delta', delta: { type: 'text_delta', text: 'done' } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 500 } },
]
  .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  .join('');
/** A board of Semantic cards whose Claude costs $0.014 a run, and 2 runs a day. */
function boot(panes, more = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clock = { at: Date.UTC(2026, 11, 22, 12) },
    log = [],
    w = { db, desk, clock, log, asked: 0 };
  desk.list(E);
  desk.put(E, 'desk', { name: 'Desk', version: desk.list(E)[0].version, layout: { panes, cables: [] } });
  const trail = {
    act: (e) => {
      if (w.broken) throw Object.assign(new Error('full'), { unwritten: true });
      log.push(e);
      return 'x';
    },
    tell: () => '',
    look: () => '',
    around: (_, go) => go(),
  };
  w.ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    pause: async () => {},
    now: () => clock.at,
    readNote: async () => null,
    trail,
    perDay: 2,
    fetchImpl: async () => {
      w.asked++;
      return new Response(sse);
    },
    ...more,
  });
  for (const p of panes) w.ai.save(E, p.id, { ask: `ask ${p.id}` });
  w.state = () => w.ai.state(E, 'desk');
  w.card = (id) => w.state().cards.find((c) => c.card === id);
  w.go = async (id) => {
    const r = w.ai.run(E, 'desk', id);
    for (let i = 0; i < 300 && db.prepare('SELECT 1 FROM desk_chains').get(); i++)
      await new Promise((k) => setTimeout(k, 2));
    return r;
  };
  return w;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('it asks only once the runs are used up, with a price from what they cost lately, and a yes runs nothing', async () => {
  const w = boot([pane('a', 'ai'), pane('b', 'ai')]);
  await w.go('a');
  assert.equal(w.state().moreRuns, null);
  assert.equal(w.ai.allowRuns(E).status, 409, 'not before it’s asked');
  await w.go('a');
  const r = await w.go('b');
  assert.equal(r.status, 429);
  assert.match(w.card('b').problem, /2 runs in 24 hours, as many as may run without asking you/);
  const x = w.state().moreRuns;
  assert.deepEqual(
    [x.n, x.more, x.minds.length, x.minds[0].model, x.minds[0].way],
    [2, MORE_RUNS, 1, 'claude-opus-5-6', 'metered'],
  );
  near(x.minds[0].each, 0.014);
  near(x.minds[0].all, 0.014 * MORE_RUNS);
  w.broken = true;
  assert.equal(w.ai.allowRuns(E).status, 503);
  assert.equal(w.state().left, 0, 'not when it can’t be written down');
  w.broken = false;
  const y = w.ai.allowRuns(E, { checked: 'c' });
  assert.deepEqual([y.status, y.left], [200, MORE_RUNS]);
  assert.deepEqual(
    [w.log.at(-1).do, w.log.at(-1).n, w.log.at(-1).ran, w.log.at(-1).checked],
    ['more-runs', MORE_RUNS, 2, 'c'],
  );
  near(w.log.at(-1).cost[0].all, 0.35);
  assert.equal(w.asked, 2, 'nothing ran by itself');
  assert.equal(w.card('b').problem, AGAIN);
  assert.equal(w.state().moreRuns, null);
  assert.equal(w.ai.allowRuns(E).status, 409, 'a second press adds nothing');
  assert.equal(w.state().left, MORE_RUNS);
  await w.go('b');
  assert.equal(w.card('b').answer, 'done');
  assert.equal(w.card('b').problem, '');
  w.clock.at += 24 * HOUR;
  assert.equal(w.state().left, 2, 'they last a day');
});

test('it says so when an AI is in a subscription, on their computer or has no known price', async () => {
  const mine = [
    { id: 'plan', name: 'Claude plan', on: true, plan: true },
    { id: 'own', name: 'Qwen', on: true },
    { id: 'far', name: 'Far model', on: true, away: true },
  ];
  const w = boot(
    [
      pane('a', 'ai'),
      pane('p', 'ai', { who: 'client', model: 'plan' }),
      pane('o', 'ai', { who: 'client', model: 'own' }),
      pane('f', 'ai', { who: 'client', model: 'far' }),
      pane('g', 'ai', { who: 'openai', model: 'gpt-6-luna' }),
      pane('idle', 'ai', { who: 'gemini' }),
      pane('r', 'ai', { who: 'gone' }),
    ],
    { clients: { list: (_, kind) => (kind ? [] : mine), waitsFor: () => null } },
  );
  await w.go('a');
  await w.go('a');
  for (const id of ['p', 'o', 'f', 'g']) await w.go(id);
  const by = Object.fromEntries(w.state().moreRuns.minds.map((m) => [m.model || m.name, [m.way, m.all]]));
  near(by['claude-opus-5-6'][1], 0.35);
  delete by['claude-opus-5-6'];
  assert.deepEqual(
    by,
    { 'gpt-6-luna': ['metered', null], 'Claude plan': ['plan', null], Qwen: ['local', null], 'Far model': ['', null] },
    'and none for a card that wouldn’t run',
  );
});

test('only an owner is asked, and never where AI runs are off', async () => {
  const w = boot([pane('a', 'ai')], { isOwner: () => false });
  await w.go('a');
  await w.go('a');
  await w.go('a');
  assert.match(w.card('a').problem, /the most Hetu will do/);
  assert.equal(w.state().moreRuns, null);
  assert.equal(w.ai.allowRuns(E).status, 409);
  const off = boot([pane('a', 'ai')], { perDay: 0 });
  await off.go('a');
  assert.equal(off.state().moreRuns, null);
  assert.equal(off.ai.allowRuns(E).status, 409);
  assert.equal(off.state().left, 0);
});

test('through the server: their page only, and with a fresh check each time', async (t) => {
  let ai;
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    chained: ({ db, desk }) =>
      (ai = makeAi({
        db,
        desk,
        keyFor: () => 'k',
        readNote: async () => null,
        perDay: 1,
        pause: async () => {},
        fetchImpl: async () => new Response(sse),
      })),
  });
  await w.call('/login?rd=/');
  const press = (origin = w.base) => w.call('/desk/api/ai/more', { method: 'POST', body: {}, headers: { origin } });
  assert.equal((await press()).status, 409);
  w.desk.put(E, 'desk', {
    name: 'Desk',
    version: w.desk.list(E)[0].version,
    layout: { panes: [pane('a', 'ai')], cables: [] },
  });
  ai.save(E, 'a', { ask: 'x' });
  ai.run(E, 'desk', 'a');
  for (let i = 0; i < 100 && ai.left(E); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await press('https://erb.home.test')).status, 403);
  const r = await press();
  assert.equal(r.status, 428);
  assert.equal((await r.json()).check.step, 'runs');
  assert.equal(ai.left(E), 0);
  await w.call('/login?check=clips&rd=/');
  assert.equal((await press()).status, 428, 'a check for something else');
  await w.call('/login?check=runs&rd=/');
  assert.equal((await press()).status, 200);
  assert.equal(ai.left(E), MORE_RUNS);
  assert.equal((await press()).status, 409);
});
