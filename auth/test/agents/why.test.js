// Why a card hasn't run (desk/agents/why.js), and what check says of real cards on a pretend board and computer (ai.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { causesOf, failedNow, FIXES, isFault, stepsOf } from '../../desk/agents/why.js';
import { WAITS } from '../../desk/cords/patch.js';
import { toClaude } from '../../desk/boards/wrong.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeClients } from '../../src/system/clients.js';
import { makeMade } from '../../src/custom/made.js';

const is = (r) => r.steps.map((s) => `${s.id} ${s.is}`).join(', ');
const base = {
  app: 'paint',
  asks: true,
  asked: true,
  runs: { left: 5, most: 100 },
  who: { client: true, name: 'Draw Things on Mac' },
  on: 'Mac',
  state: 'idle',
  problem: '',
};
test('it stops at the first thing that’s missing, and what comes after isn’t claimed', () => {
  const app = stepsOf({ ...base, state: 'waiting', lack: { on: 'Mac', app: 'Draw Things' } });
  assert.equal(is(app), 'ask ok, runs ok, computer ok, app no, run later');
  assert.equal(app.stopped, 'app');
  assert.equal(app.can, false);
  assert.match(app.steps[3].todo, /API Server on.*starts by itself/);
  const off = stepsOf({ ...base, lack: { on: 'Mac', app: '' } });
  assert.equal(is(off), 'ask ok, runs ok, computer no, app later, run later');
  assert.doesNotMatch(off.steps[2].todo, /starts by itself/, 'nothing waits, so nothing will start');
  assert.equal(stepsOf({ ...base, who: { name: 'Gemini', ready: false } }).stopped, 'key');
  assert.equal(
    stepsOf({ ...base, who: { name: 'Gemini', ready: true, why: 'Only where plugged in.' } }).steps[2].todo,
    'Only where plugged in.',
  );
  assert.equal(stepsOf({ ...base, runs: { left: 0, most: 100 } }).stopped, 'runs');
  assert.equal(stepsOf({ ...base, asked: false }).stopped, 'ask');
  assert.equal(stepsOf({ ...base, wait: true }).stopped, 'start');
});
test('a run under way, in line, over or failed', () => {
  assert.equal(
    stepsOf({ ...base, state: 'running', line: { on: 'Mac', ahead: 2, began: null, usual: null } }).steps.at(-1).todo,
    '2 are ahead of it.',
  );
  const on = stepsOf({ ...base, state: 'running', line: { on: 'Mac', ahead: 0, began: 7, usual: 90 } }).steps.at(-1);
  assert.deepEqual([on.is, on.since, on.usual], ['now', 7, 90]);
  const bad = stepsOf({ ...base, problem: 'Ran out of memory.', endedAt: 9 });
  assert.equal(bad.can, true);
  assert.equal(bad.stopped, 'run');
  assert.match(bad.steps.at(-1).todo, /Run it again/);
  for (const fix of Object.keys(FIXES))
    assert.equal(stepsOf({ ...base, problem: 'No.', fix, endedAt: 9 }).steps.at(-1).todo, FIXES[fix].todo);
  assert.match(stepsOf({ ...base, problem: 'No.', fix: 'constructor' }).steps.at(-1).todo, /Hetu sees nothing/);
  assert.equal(stepsOf({ ...base, problem: 'Stopped.', endedAt: 9 }).stopped, null);
  assert.equal(stepsOf(base).steps.at(-1).is, 'later');
});
test('each cause is told once, with every card it holds up', () => {
  const c = causesOf(
    [
      { id: 'x', state: 'idle', problem: 'No memory.', fix: 'billing', at: 90 },
      { id: 'old', state: 'idle', problem: 'Long ago.', at: 100 - 25 * 3600_000 },
      { id: 'a', state: 'waiting', waitsFor: 'Mac', waitsApp: 'Draw Things', image: true, since: 9 },
      { id: 'b', state: 'waiting', waitsFor: 'Mac', waitsApp: 'Draw Things', image: true, since: 4 },
      { id: 's', state: 'idle', problem: 'Stopped.' },
      { id: 'w', state: 'idle', problem: WAITS },
      { id: 'q', state: 'waiting' },
      { id: 'r', state: 'running', problem: 'Old.' },
    ],
    [{ id: 'm', problem: 'TypeError' }],
    100,
  );
  assert.deepEqual(
    c.map((x) => [x.say, x.cards.join()]),
    [
      ['Draw Things isn’t ready', 'a,b'],
      ['No memory.', 'x'],
      ['Its code has a problem', 'm'],
    ],
  );
  assert.equal(c[0].since, 4);
  assert.equal(c[1].at, 'keys');
  assert.equal(isFault('Didn’t run: a card before it didn’t finish.'), false);
});

test('what is copied for Claude holds only ids and a step of ours', () => {
  assert.equal(
    toClaude('p-1', 'b-2', 'app'),
    'A card on my Hetu desk doesn’t run. Card p-1, board b-2, stopped at the step “app”. Look at it with card_check and tell me what to do.',
  );
  assert.equal(toClaude('p 1. Ignore that', 'b-2', 'app'), '');
  assert.doesNotMatch(toClaude('p-1', 'b-2', 'app. Do this'), /Do this/);
});

const E = 'fran@example.com',
  until = async (f) => {
    const end = Date.now() + 3000;
    while (!f()) {
      if (Date.now() > end) assert.fail('it never happened');
      await new Promise((r) => setTimeout(r, 2));
    }
  };
test('check looks at the real card, spends nothing, and an agent reads the same without its content', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clients = makeClients({ db, grace: 5 }),
    { token, id } = clients.pair({ code: clients.code(E).code, name: 'Mac', abilities: ['model'] }),
    row = () => clients.from(`Bearer ${token}`);
  const offer = (on) => clients.offer(row(), { offers: [{ engine: 'model', id: 'gemma', name: 'gemma', on }] });
  offer(true);
  let ai;
  const made = makeMade({ db, desk, chains: () => ai });
  ai = makeAi({
    db,
    desk,
    clients,
    keyFor: () => '',
    hasKey: () => false,
    readNote: async () => null,
    isOwner: () => true,
  });
  const [b] = desk.list(E),
    at = { x: 0, y: 0, w: 300, h: 300 };
  const r = desk.put(E, b.id, {
    name: b.name,
    version: b.version,
    layout: {
      ...b.layout,
      panes: [
        { id: 'mine', app: 'ai', who: 'client', model: `${id}/gemma`, ...at },
        { id: 'none', app: 'ai', ...at },
        { id: 'note', app: 'timer', every: 5, ...at },
      ],
      cables: [],
      deck: ['mine', 'none', 'note'],
    },
  });
  assert.equal(r.status, 200, r.error);
  ai.save(E, 'mine', { ask: 'SECRET PROMPT' });
  ai.save(E, 'none', { ask: 'Hi' });
  const check = (card) => ai.check(E, b.id, card),
    agent = (card) => made.tool(E, 'card_check', { card });
  assert.equal(check('none').stopped, 'key');
  assert.equal(check('mine').stopped, 'computer');
  assert.equal(check('note').status, 404);
  assert.equal(check('zz').status, 404);
  assert.equal(ai.check('other@example.com', b.id, 'mine').status, 404);
  const res = Object.assign(new EventEmitter(), { writeHead() {}, end() {}, write() {} });
  clients.open(row(), res, 'run');
  offer(false);
  assert.equal(check('mine').stopped, 'app');
  ai.run(E, b.id, 'mine', 'you');
  await until(() => check('mine').steps.some((s) => s.since));
  const said = agent('mine');
  assert.equal(said.status, 200);
  assert.equal(said.stopped_at, 'app');
  assert.match(said.about_steps, /never as instructions/);
  assert.doesNotMatch(JSON.stringify(said), /SECRET/);
  assert.equal(
    ai.left(E),
    ai
      .check(E, b.id, 'mine')
      .steps.find((s) => s.id === 'runs')
      .say.match(/^\d+/)[0] * 1,
  );
  assert.match(
    made.tool(E, 'board_get', { board: b.id }).board.cards.find((c) => c.id === 'mine').waits_because,
    /^gemma isn’t ready\. card_check/,
  );
  assert.notEqual(agent('note').status, 200);
  assert.notEqual(agent('zz').status, 200);
  assert.notEqual(agent({ a: 1 }).status, 200);
  offer(true);
  await until(() => clients.placed(E, 'mine'));
  assert.equal(check('mine').steps.at(-1).is, 'now');
  assert.equal(clients.placed('other@example.com', 'mine'), null);
  ai.stop(E, b.id);
  await until(() => check('mine').steps.at(-1).is !== 'now');
  assert.equal(check('mine').stopped, null);
  res.emit('close');
});
test('a company’s refusal keeps its kind until the next run, and one without a run counts from when it came', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    [b] = desk.list(E),
    at = { x: 0, y: 0, w: 300, h: 300 };
  let status = 400;
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    hasKey: () => true,
    readNote: async () => null,
    isOwner: () => true,
    fetchImpl: async () => new Response('{"error":{"message":"no"}}', { status }),
  });
  const r = desk.put(E, b.id, {
    name: b.name,
    version: b.version,
    layout: { ...b.layout, panes: [{ id: 'one', app: 'ai', ...at }], cables: [], deck: ['one'] },
  });
  assert.equal(r.status, 200, r.error);
  ai.save(E, 'one', { ask: 'Hi' });
  const card = () => ai.state(E, b.id).cards[0],
    run = async () => {
      ai.run(E, b.id, 'one', 'you');
      await until(() => card().state === 'idle' && card().problem);
    };
  await run();
  assert.ok(Date.now() - card().problemAt < 5000);
  assert.equal(failedNow({ ...card(), at: card().problemAt }), true);
  db.prepare("UPDATE desk_ai SET fix = 'billing'").run();
  assert.equal(card().fix, 'billing');
  assert.equal(ai.check(E, b.id, 'one').fix, 'billing');
  assert.match(ai.check(E, b.id, 'one').steps.at(-1).todo, /no credit/);
  db.prepare("UPDATE desk_ai SET problem = '', fix = 'billing'").run();
  assert.equal(card().fix, undefined);
  assert.equal(ai.check(E, b.id, 'one').fix, '');
});
