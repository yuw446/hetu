import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeLive, deviceOf } from '../../src/agents/live.js';
import { placeOf } from '../../src/agents/place.js';
import { makeClients } from '../../src/system/clients.js';
import { gist } from '../../desk/agents/ais.js';
import { standing } from '../../desk/agents/who.js';

const me = 'fran@example.com',
  c1 = `c-${'1'.repeat(16)}`,
  c2 = `c-${'2'.repeat(16)}`;
const begin = (more = {}) => {
  const clock = { at: 1e12 };
  return {
    clock,
    live: makeLive({
      connections: () => [
        { conn: c1, name: 'Claude', since: 1 },
        { conn: c2, name: 'Claude Code', since: 2 },
      ],
      now: () => clock.at,
      together: 1,
      ...more,
    }),
  };
};

test('where an AI is on the boards is told for five minutes, to its own person only', () => {
  const { live, clock } = begin();
  live.touched(me.toUpperCase(), c1, { board: 'desk', card: 'p-1' });
  assert.deepEqual(
    live.state(me).connections.map((c) => [c.kind, c.at]),
    [
      ['claude', { board: 'desk', card: 'p-1', until: clock.at + 5 * 60_000 }],
      ['code', undefined],
    ],
  );
  assert.ok(!JSON.stringify(live.state('friend@example.com')).includes('p-1'));
  clock.at += 5 * 60_000;
  assert.equal(live.state(me).connections[0].at, undefined);
});

test('a program can’t go by Hetu’s name or hers, but they may call it what they like', () => {
  for (const name of ['Hetu', ' hetu desk', '“Fran”', '河图', 'You'])
    assert.equal(
      begin({ connections: () => [{ conn: c1, name, since: 1 }] }).live.state(me).connections[0].name,
      'AI',
      name,
    );
  for (const name of ['HetuDesk', '\u0301\u0302', '...', 'Hetu_x', 'Ｈｅｔｕ', '河圖'])
    assert.equal(
      begin({ connections: () => [{ conn: c1, name, since: 1 }] }).live.state(me).connections[0].name,
      'AI',
      name,
    );
  assert.equal(
    begin({ rules: () => ({ [c1]: { label: 'Fran’s helper' } }) }).live.state(me).connections[0].name,
    'Fran’s helper',
  );
});

test('each open page hears of the others, and which of them it is', async () => {
  const { live } = begin(),
    a = [],
    b = [],
    wait = () => new Promise((go) => setTimeout(go, 15));
  const stop = live.watch(me, (x) => a.push(x), 'Mac'),
    stop2 = live.watch(me, (x) => b.push(x), 'iPhone');
  await wait();
  assert.deepEqual(
    a.at(-1).pages.map((p) => p.on),
    ['Mac', 'iPhone'],
  );
  assert.notEqual(a.at(-1).me, b.at(-1).me);
  assert.equal(a.at(-1).pages.find((p) => p.id === a.at(-1).me).on, 'Mac');
  stop2();
  await wait();
  assert.deepEqual(
    a.at(-1).pages.map((p) => p.on),
    ['Mac'],
  );
  const n = a.length;
  stop.again();
  assert.equal(a.length, n + 1);
  stop();
});

test('a browser’s own words never get further than one of a few', () => {
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'iPhone');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac');
  assert.equal(deviceOf('<b>Hetu</b>'), '');
  assert.equal(deviceOf(undefined), '');
});

test('a call’s place is its card, its artifact’s card or its board, and never the board that decides', () => {
  const boards = [
    { id: 'desk', layout: { panes: [{ id: 'p-1', made: 'a1' }, { id: 'p-2' }] } },
    { id: 'judge', layout: { panes: [{ id: 'p-9' }] } },
  ];
  const at = (args, result) => placeOf({ look: () => boards, isLocked: (_, id) => id === 'judge' }, me, args, result);
  assert.deepEqual(at({ card: 'p-2' }), { board: 'desk', card: 'p-2' });
  assert.deepEqual(at({ artifact: 'a1' }), { board: 'desk', card: 'p-1' });
  assert.deepEqual(at({ board: 'desk' }, { board: { id: 'desk' } }), { board: 'desk', card: '' });
  assert.deepEqual(at({}, { card: 'p-1' }), { board: 'desk', card: 'p-1' });
  for (const args of [{ card: 'p-9' }, { board: 'judge' }, { board: 'gone' }, { card: {} }, null, 'x'])
    assert.equal(at(args), null);
});

test('a computer is there while it’s connected, with the cards it answers', async () => {
  const told = [],
    c = makeClients({ db: new DatabaseSync(':memory:'), changed: (e) => told.push(e) }),
    row = c.from(`Bearer ${c.pair({ code: c.code(me).code, name: 'Fran’s Mac', abilities: ['model'] }).token}`);
  const on = () => c.present(me).map((x) => [x.name, x.on, x.cards]);
  assert.deepEqual(on(), [['Fran’s Mac', false, []]]);
  const said = [];
  c.open(row, { writeHead() {}, write: (s) => said.push(s), end() {}, on() {} }, 'r');
  c.offer(row, { offers: [{ id: 'm', engine: 'model' }] });
  const asked = c.ask(me, `${row.id}/m`, { messages: [], maxTokens: 5 }, { card: 'p-1' });
  assert.deepEqual(on(), [['Fran’s Mac', true, ['p-1']]]);
  const job = JSON.parse(said.at(-1).slice(6));
  assert.ok(!JSON.stringify(job).includes('p-1'), 'the computer isn’t told which card');
  c.say(row, {
    says: [
      { job: job.job, n: 0, text: 'hi' },
      { job: job.job, n: 1, done: true },
    ],
  });
  await asked;
  assert.deepEqual(on(), [['Fran’s Mac', true, []]]);
  assert.ok(told.length >= 3 && told.every((e) => e === me));
  assert.deepEqual(c.present('friend@example.com'), []);
  c.remove(me, row.id);
  assert.deepEqual(on(), []);
});

test('the icons keep their order, and who waits or works is never left out', () => {
  const con = (n, more = {}) => ({ conn: `c${n}`, hour: 1, since: 0, ...more }),
    x = {
      now: 1e12,
      connections: [con(1), con(2), con(3, { hour: 0 }), con(4, { waiting: true }), con(5)],
      calls: [{ conn: 'c5', state: 'running' }],
    },
    over = (c) => c.state !== 'running';
  assert.deepEqual(
    standing(x, over, 9).map((c) => c.conn),
    ['c1', 'c2', 'c4', 'c5'],
    'a quiet one is only in the list',
  );
  assert.deepEqual(
    standing(x, over, 3).map((c) => c.conn),
    ['c1', 'c4', 'c5'],
  );
  assert.deepEqual(
    standing({ ...x, connections: [con(3, { hour: 0, paused: 5 })], calls: [] }, over, 3).map((c) => c.conn),
    ['c3'],
  );
});

test('a name they gave is never taken by a program, whichever was connected first', () => {
  const names = (...all) =>
    begin({ connections: () => all, rules: () => ({ [c2]: { label: 'Laptop' } }) })
      .live.state(me)
      .connections.map((c) => [c.conn, c.name, c.label]);
  const hers = { conn: c2, name: 'Claude', since: 2 },
    false1 = { conn: c1, name: 'Laptop', since: 1 },
    false2 = { conn: 'c-3', name: '“Laptop”', since: 3 };
  assert.deepEqual(names(false1, hers, false2), [
    [c1, '“Laptop”', undefined],
    [c2, 'Laptop', 'Laptop'],
    ['c-3', '“Laptop” 2', undefined],
  ]);
  // Two they named alike: the older keeps it. One they called "AI" keeps that before one without a name.
  assert.deepEqual(
    begin({ connections: () => [{ conn: c1, name: 'Hetu', since: 1 }, hers], rules: () => ({ [c2]: { label: 'AI' } }) })
      .live.state(me)
      .connections.map((c) => c.name),
    ['AI 2', 'AI'],
  );
});

test('a name that looks like Hetu’s stays in quotes, also where it says who waits', () => {
  for (const name of ['Нetu', 'Fаye', 'The Hetu', 'He\u200btu', '河 图', '”Hetu”: “x']) {
    const x = begin({ connections: () => [{ conn: c1, name, since: 1 }], waiting: () => [{ conn: c1 }] }).live.state(
        me,
      ),
      says = gist(x, () => true);
    assert.equal(says.is, 'ask');
    assert.equal(says.who, x.connections[0].name);
    assert.match(says.who, /^(“[^“”"']+”|AI)$/, name);
  }
});
