// A small change that an agent suggests on a desk of many boards: it's tried out in time, and when Hetu is slow the agent hears that and tries again (src/agents/board-play.js, agent-board.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAi } from '../../src/agents/ai.js';
import { makeBoardPlay } from '../../src/agents/board-play.js';
import { closedTo, makeXray } from '../../src/agents/xray.js';
import { bootAuth } from '../helpers.js';
import { E, boot } from './agent-boot.js';

const chained = (x) =>
  makeAi({
    ...x,
    keyFor: () => 'k',
    readNote: async () => null,
    fetchImpl: async () => new Response('{}', { status: 500 }),
  });
const pane = (id, app, k = 0, more = {}) => ({
  id,
  app,
  x: (k % 10) * 500,
  y: Math.floor(k / 10) * 500,
  w: 400,
  h: 400,
  ...more,
});

test('all cards of a board are looked at in one go, however many there are', async (t) => {
  const { desk, made } = await bootAuth(t, { records: true, chained });
  const board = (id, n) => {
    const panes = Array.from({ length: n }, (_, k) => pane(`${id}-${k}`, k % 2 ? 'paint' : 'ai', k)),
      cables = panes
        .slice(1)
        .map((p, k) => ({ from: panes[k].id, out: k % 2 ? 'image' : 'text', to: p.id, in: 'text' }));
    assert.equal(
      desk.put(E, id, { name: id, version: 0, layout: { panes, deck: panes.map((p) => p.id), most: 80, cables } })
        .status,
      200,
    );
  };
  board('big', 80);
  board('small', 10);
  const asked = { isClosed: 0 },
    counting = { ...made, isClosed: (...a) => (asked.isClosed++, made.isClosed(...a)) },
    play = makeBoardPlay({ desk, made, shut: (e) => closedTo(desk, counting, e), slow: () => 60_000 }),
    set = (b, args) =>
      play.tryOut(E, {
        id: 'x',
        board: b,
        conn: 'c-0000000000000001',
        why: '',
        steps: JSON.stringify([{ tool: 'board_set_card', args }]),
      });
  const [line] = set('big', { card: 'big-1', prompt: 'A stronger perspective' }).lines;
  assert.equal(line.do, 'set');
  assert.equal(asked.isClosed, 0, 'not once for each card: that goes over every board');
});

test('which cards are closed is the same asked card by card and all in one go, also right after a change', async (t) => {
  const { desk, made } = await bootAuth(t, { records: true, chained });
  const layout = (cables) => ({
      panes: [pane('r', 'records'), pane('a', 'ai', 1), pane('b', 'ai', 2), pane('p', 'ai', 3)],
      deck: ['r', 'a', 'b', 'p'],
      cables,
    }),
    all = () => desk.list(E).find((b) => b.id === 'one').layout.panes,
    same = () => {
      const shut = closedTo(desk, made, E);
      const now = all()
        .filter(shut.now)
        .map((p) => p.id);
      assert.deepEqual(
        now,
        all()
          .filter((p) => shut(p))
          .map((p) => p.id),
      );
      return now;
    };
  desk.put(E, 'one', { name: 'One', version: 0, layout: layout([]) });
  const before = same();
  assert.ok(!before.includes('b') && !before.includes('a'));
  const held = closedTo(desk, made, E);
  desk.put(E, 'one', {
    name: 'One',
    version: 1,
    layout: layout([
      { from: 'p', out: 'text', to: 'a', in: 'text' },
      { from: 'a', out: 'text', to: 'b', in: 'text' },
    ]),
  });
  desk.locks.set(E, ['p'], 'private');
  const after = same();
  for (const id of ['p', 'a', 'b']) assert.ok(after.includes(id), id);
  assert.ok(held({ id: 'b', app: 'ai' }), 'whoever holds on to it hears of what closed since');
});

test('when Hetu is slow, one small change is tried again by itself', async (t) => {
  let left = 1;
  const b = await boot(t, { slow: () => (left-- > 0 ? -1 : 60_000) });
  await b.join();
  await b.offers();
  await b.write('Make it red');
  const job = await b.next(0);
  await b.use(job, 'card_read', { board: true });
  const got = await b.use(job, 'card_suggest', {
    board: [{ tool: 'board_card_look', args: { card: b.one, colour: 'red' } }],
    why: 'x',
  });
  assert.equal(got.suggested, true, JSON.stringify(got));
});

test('and when it stays slow the agent hears that it was Hetu, and nothing waits', async (t) => {
  const b = await boot(t, { slow: () => -1 });
  await b.join();
  await b.offers();
  await b.write('Make it red');
  const job = await b.next(0);
  await b.use(job, 'card_read', { board: true });
  const step = { tool: 'board_card_look', args: { card: b.one, colour: 'red' } };
  const got = await b.use(job, 'card_suggest', { board: [step], why: 'x' });
  assert.match(got.problem, /Hetu was too slow/);
  assert.doesNotMatch(got.problem, /fewer/);
  assert.match(
    (
      await b.use(job, 'card_suggest', {
        board: [step, { tool: 'board_card_look', args: { card: b.two, colour: 'red' } }],
        why: 'x',
      })
    ).problem,
    /fewer steps/,
  );
  assert.deepEqual((await b.api('/desk/api/talks')).boards, []);
});

test('an agent reads the prompt of a Picture card, and how Hetu’s own cards are set', async (t) => {
  const { desk, made, ai } = await bootAuth(t, { chained }),
    x = makeXray({ desk, made, ai, isOwner: () => true });
  const panes = [
    pane('pic', 'paint', 0, { frame: 'tall' }),
    pane('loop', 'loop', 1, { rounds: 4 }),
    pane('way', 'route', 2, { ways: ['yes', 'no'], question: 'Is it red?' }),
  ];
  desk.put(E, 'one', { name: 'One', version: 0, layout: { panes, deck: panes.map((p) => p.id), cables: [] } });
  assert.equal(
    made.tool(E, 'board_set_card', { board: 'one', card: 'pic', prompt: 'A girl in the street' }).status,
    200,
  );
  const text = (id) =>
    x.textOf(
      E,
      'one',
      desk
        .list(E)
        .find((b) => b.id === 'one')
        .layout.panes.find((p) => p.id === id),
    );
  assert.match(await text('pic'), /Its prompt:\nA girl in the street/);
  assert.match(await text('pic'), /"shape":"tall"/);
  assert.match(await text('loop'), /"rounds":4/);
  assert.match(await text('way'), /"question":"Is it red\?","ways":\["yes","no"\]/);
});

test('a prompt that the owner changed meanwhile is never written over by an older suggestion', async (t) => {
  const { desk, made } = await bootAuth(t, { chained });
  desk.put(E, 'one', { name: 'One', version: 0, layout: { panes: [pane('pic', 'paint')], deck: ['pic'], cables: [] } });
  const set = (prompt) => made.tool(E, 'board_set_card', { board: 'one', card: 'pic', prompt }),
    play = makeBoardPlay({ desk, made, shut: (e) => closedTo(desk, made, e) }),
    trial = () =>
      play.tryOut(E, {
        id: 'x',
        board: 'one',
        conn: 'c-0000000000000001',
        why: '',
        steps: JSON.stringify([{ tool: 'board_set_card', args: { card: 'pic', prompt: 'New' } }]),
      });
  set('Old');
  const had = trial();
  assert.equal(had.lines[0].before, 'Old');
  assert.equal(trial().stamp, had.stamp);
  set('Fran’s own words');
  assert.notEqual(trial().stamp, had.stamp, 'so an Apply shows the new list first');
});
