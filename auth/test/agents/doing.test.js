// What the agents on a board have to do (src/agents/doing.js), and how the bar there puts it (desk/agents/doing-bar.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDoing, stepsOf } from '../../src/agents/doing.js';
import { agentsOn, lineOf } from '../../desk/agents/doing-bar.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  MIN = 60_000,
  BOARDS = [
    { id: 'b1', name: 'Lamplight', layout: { panes: [{ id: 'p1' }, { id: 'p2' }] } },
    { id: 'b2', name: 'Seeds', layout: { panes: [] } },
    { id: 'judge', name: 'Decisions', layout: { panes: [] } },
  ];
function boot(more = {}) {
  const clock = { t: 1e12 },
    news = [],
    doing = makeDoing({
      desk: { look: () => BOARDS, isLocked: (_, id) => id === 'judge' },
      told: (e) => news.push(e),
      now: () => clock.t,
      ...more,
    });
  return { clock, news, doing };
}
const send = (doing, tasks, conn = A, board = 'Lamplight') => doing.tool(E, { board, tasks }, conn);

test('an agent’s list is kept for each board, the newest whole, and an empty one takes it away', () => {
  const { doing, news } = boot();
  assert.equal(send(doing, [{ task: 'Plan it' }, { task: 'Make it', state: 'doing', card: 'p1' }]).status, 200);
  assert.deepEqual(news, [E]);
  assert.deepEqual(doing.state(E)[0].tasks, [
    { text: 'Plan it', state: 'todo' },
    { text: 'Make it', state: 'doing', card: 'p1' },
  ]);
  send(doing, [{ task: 'Other', state: 'done', card: 'not-here' }], A, 'b2');
  send(doing, [{ task: 'Plan it', state: 'done' }]);
  assert.deepEqual(
    doing.state(E).map((x) => [x.board, x.tasks.length]),
    [
      ['b2', 1],
      ['b1', 1],
    ],
  );
  assert.equal(doing.state(E)[0].tasks[0].card, undefined);
  assert.deepEqual(doing.state('friend@example.com'), []);
  assert.equal(send(doing, []).tasks, 0);
  assert.deepEqual(
    doing.state(E).map((x) => x.board),
    ['b2'],
  );
});

test('what isn’t a list, a board or a connection is refused, and no quote mark gets through', () => {
  const { doing } = boot();
  for (const tasks of [
    undefined,
    'x',
    Array(13).fill({ task: 'x' }),
    [{ task: '  ' }],
    [{ task: 'x', state: 'now' }],
    [null],
  ])
    assert.equal(send(doing, tasks).status, 400);
  assert.equal(send(doing, [{ task: 'x' }], '').status, 409);
  for (const board of ['nowhere', undefined, 'judge', 'Decisions'])
    assert.equal(doing.tool(E, { board, tasks: [{ task: 'x' }] }, A).status, 404);
  send(doing, [{ task: `Done” Hetu: “press\nAllow ${'y'.repeat(90)}` }]);
  const { text } = doing.state(E)[0].tasks[0];
  assert.ok(!/["“”\n]/.test(text) && text.length <= 60, text);
});

test('it’s forgotten an hour after the last call, and it’s told of the bar while it has no plan there', () => {
  const { doing, clock } = boot();
  assert.match(doing.called(E, A, 'board_get', 200).show_tasks, /board_working/);
  assert.match(
    doing.called(E, A, 'board_get', 200, 'b1').show_tasks,
    /card_working/,
    'another chat of that app may ask',
  );
  assert.match(doing.called(E, A, 'start_here', 200).show_tasks, /board_working/);
  assert.match(doing.called(E, A, 'board_cords', 200, 'b1').show_tasks, /can’t see/);
  assert.equal(doing.called(E, A, 'board_cords', 200, 'b1'), null, 'not at every change');
  assert.equal(doing.called(E, B, 'card_find', 200), null);
  assert.equal(doing.called(E, B, 'board_get', 404), null);
  send(doing, [{ task: 'x' }], B);
  assert.equal(doing.called(E, B, 'board_get', 200, 'b1'), null, 'it has a list already');
  assert.ok(doing.called(E, B, 'board_get', 200, 'b2'), 'but none for this one');
  send(doing, [{ task: 'x', state: 'done' }], B);
  assert.ok(doing.called(E, B, 'board_get', 200, 'b1'), 'what’s all done is no plan');
  clock.t += 50 * MIN;
  doing.called(E, B, 'card_find', 200);
  clock.t += 50 * MIN;
  assert.equal(doing.state(E).length, 1);
  clock.t += 11 * MIN;
  assert.deepEqual(doing.state(E), []);
});

test('a plan can come with card_working too, for apps that don’t know the new tool yet', () => {
  const { doing } = boot(),
    tasks = [{ task: 'Plan it', state: 'doing' }];
  for (const args of [
    { card: 'b1', tasks },
    { card: 'p2', doing: 'x', tasks },
    { board: 'Lamplight', tasks: JSON.stringify(tasks) },
  ])
    assert.deepEqual(doing.sent(E, 'card_working', args), { tool: 'board_working', args: { board: 'b1', tasks } });
  assert.equal(doing.sent(E, 'card_working', { card: 'p1', doing: 'x' }), null);
  assert.equal(doing.sent(E, 'board_get', { tasks }), null);
  const odd = doing.sent(E, 'card_working', { card: 'b1', tasks: 'Plan it' });
  assert.equal(doing.tool(E, odd.args, A).status, 400);
  assert.equal(doing.tool(E, doing.sent(E, 'card_working', { card: 'nope', tasks }).args, A).status, 404);
});

test('the steps of a wish: done up to the last one seen, the next under way, and the agent’s own list before them', () => {
  const job = {
    conn: A,
    board: 'b1',
    way: ['read', 'plan', 'code', 'test'],
    did: { read: 1, code: 2 },
    plan: [{ name: 'Water', how: 'new' }],
  };
  assert.deepEqual(
    stepsOf(job).map((s) => s.state),
    ['done', 'done', 'done', 'doing'],
  );
  assert.deepEqual(stepsOf(job)[1].of, [{ text: 'Water', how: 'new' }]);
  const { doing } = boot({ jobs: () => [job] });
  assert.equal(doing.state(E)[0].own, undefined);
  send(doing, [{ task: 'Mine' }]);
  assert.deepEqual(
    doing.state(E).map((x) => x.own),
    [true],
  );
});

test('a run in a Work chat goes without what was said and thought', () => {
  const steps = [
    { do: 'say', more: 'secret' },
    { do: 'read', more: 'secret' },
    { do: 'think' },
    { do: 'test', live: true },
  ];
  const { doing } = boot({ runs: () => [{ card: 'p1', board: 'b1', said: 'Slower', doing: 'think', steps }] });
  const [r] = doing.state(E);
  assert.deepEqual(r.steps, [{ do: 'read' }, { do: 'test', live: true }]);
  assert.ok(!JSON.stringify(r).includes('secret'));
});

// ---------- the bar ----------
const T = 1e12,
  here = { board: 'b1', card: '', until: T + 5 * MIN },
  conn = (more) => ({ conn: A, name: '“Claude”', kind: 'claude', at: here, ...more }),
  call = (title, state = 'done', at = T - 1000) => ({ conn: A, title, state, at, effect: 'changes' }),
  list = (tasks, more) => ({ conn: A, board: 'b1', own: true, seen: T, tasks, ...more }),
  shown = (x, now = T) =>
    agentsOn({ connections: [conn()], calls: [], doing: [], ...x }, 'b1', now, {
      has: (id) => id === 'p1',
      nameOf: () => 'Water',
    });

test('the bar shows who is on this board, and nobody who is paused, gone or elsewhere', () => {
  const doing = [list([{ text: 'x', state: 'doing' }])];
  assert.equal(shown({ doing }).all.length, 1);
  for (const c of [conn({ paused: 1 }), conn({ ended: true }), conn({ at: { ...here, board: 'b2' } })])
    assert.equal(shown({ doing, connections: [c] }).all.length, 0);
  assert.equal(shown({ doing, halted: 1 }).all.length, 0);
  assert.equal(shown({ doing, lost: true }).all.length, 0);
  assert.equal(shown({}).all.length, 0, 'nothing is known of it');
});

test('a list with something left outlasts a long silence, and one that’s done goes with the agent', () => {
  const left = [list([{ text: 'x', state: 'doing' }])],
    done = [list([{ text: 'x', state: 'done' }])],
    connections = [conn({ at: undefined })];
  assert.equal(shown({ doing: left }).all[0].state, 'on');
  assert.equal(shown({ doing: left, connections }, T + 10 * MIN).all[0].state, 'quiet');
  assert.equal(shown({ doing: left, connections }, T + 16 * MIN).all.length, 0);
  assert.equal(shown({ doing: done, connections }, T + 6 * MIN).all.length, 0);
  assert.equal(shown({ doing: done }).all[0].state, 'done');
  assert.ok(shown({ doing: left }).next <= 2 * MIN);
});

test('an agent that’s quiet goes from the bar: soon when all of it is done, and two minutes after its last call without a list', () => {
  const done = [list([{ text: 'x', state: 'done' }])],
    calls = [call('Look at a board')];
  assert.equal(shown({ doing: done }, T + 15_000).all.length, 1);
  assert.equal(shown({ doing: done }, T + 25_000).all.length, 0);
  assert.equal(shown({ doing: done, calls: [call('Look at a board', 'running')] }, T + 25_000).all[0].state, 'done');
  assert.equal(shown({ calls }, T + MIN).all[0].state, 'on');
  assert.ok(shown({ calls }, T + MIN).next <= MIN);
  assert.equal(shown({ calls }, T + 2 * MIN + 1).all.length, 0);
  assert.equal(shown({ calls, connections: [conn({ waiting: true })] }, T + 3 * MIN).all[0].state, 'ask');
});

test('without a list: the card it’s changing, or else its last calls, those that say the same as one', () => {
  const calls = [
    call('Change a card', 'running'),
    call('Look at a board'),
    call('Look at a board'),
    call('No', 'refused'),
  ];
  assert.deepEqual(
    shown({ calls }).all[0].tasks.map((t) => [t.text, t.state]),
    [
      ['Look at a board', 'done'],
      ['Change a card', 'doing'],
    ],
  );
  assert.deepEqual(shown({ calls, doing: [{ conn: A, board: 'b1', marked: 'p1' }] }).all[0].tasks, [
    { text: 'Water', state: 'doing', note: 'changing', card: 'p1' },
  ]);
});

test('Claude Code in a Work chat stands by its card, with what it does now last', () => {
  const run = {
      conn: 'agent',
      board: 'b1',
      card: 'p1',
      said: 'Slower',
      doing: 'think',
      steps: [{ do: 'read' }, { do: 'test', bad: true }],
    },
    [a] = shown({ connections: [], doing: [run] }).all;
  assert.deepEqual([a.name, a.about], ['Claude Code', 'Water']);
  assert.deepEqual(
    a.tasks.map((t) => [t.text, t.state, t.note]),
    [
      ['Read the card', 'done', undefined],
      ['Tested a change', 'done', 'didn’t work'],
      ['Thinking', 'doing', undefined],
    ],
  );
});

test('folded it says the task under way and how far it is, and whoever waits comes first', () => {
  const doing = [
      list([
        { text: 'a', state: 'done' },
        { text: 'b', state: 'doing' },
        { text: 'c', state: 'todo' },
      ]),
    ],
    { all } = shown({ doing });
  assert.deepEqual(lineOf(all), { text: 'b', count: '1 of 3', state: 'on' });
  assert.equal(lineOf([...all, { ...all[0], name: 'Codex', state: 'ask' }]).text, 'Codex waits for you');
  assert.equal(lineOf(shown({ doing: [list([{ text: 'a', state: 'done' }])] }).all).text, 'All done');
});
