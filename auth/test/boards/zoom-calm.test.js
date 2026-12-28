// What keeps a zoom smooth on a big board: thin lines that change a few cards at a time, and work that waits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeHairs, nextOf } from '../../desk/boards/hairs.js';
import { makeHush } from '../../desk/boards/hush.js';
import { whenAtRest } from '../../desk/boards/at-rest.js';
import { makeSteady } from '../../desk/boards/steady.js';

const node = (left = 0) => {
  const has = {};
  return {
    has,
    style: { getPropertyValue: (k) => has[k] || '', setProperty: (k, v) => (has[k] = v) },
    getBoundingClientRect: () => ({ left, right: left + 10, top: 0, bottom: 10 }),
  };
};

test('the cards in view get their lines first, a few at a time', () => {
  const all = [1, 2, 3, 4].map((id) => ({ id, seen: id > 2 }));
  const [first, rest] = nextOf(all, 3);
  assert.deepEqual(
    [first, rest].map((l) => l.map((x) => x.id)),
    [[3, 4, 1], [2]],
  );
});

test('another width comes to every card, over several frames, and the last one asked for wins', () => {
  globalThis.window = { innerWidth: 100, innerHeight: 100 };
  const world = node(),
    panes = new Map(Array.from({ length: 20 }, (_, i) => [i, node(i < 10 ? 500 : 0)])),
    frames = [],
    drawn = [];
  const hairs = makeHairs({
    world: () => world,
    panes: () => panes,
    drawn: (id) => drawn.push(id),
    frame: (fn) => frames.push(fn),
  });
  const widths = () => [...panes.values()].map((n) => n.has['--hair']);
  hairs.set('1px');
  assert.equal(world.has['--hair'], '1px');
  assert.equal(drawn.length, 20, 'the first width is there at once');
  hairs.set('2px');
  assert.equal(world.has['--hair'], '2px');
  assert.ok(
    widths().every((w) => w === '1px'),
    'each keeps its own until its turn',
  );
  frames.shift()();
  assert.equal(widths().filter((w) => w === '2px').length, 8);
  assert.ok(
    widths()
      .slice(10)
      .filter((w) => w === '2px').length === 8,
    'those in view first',
  );
  hairs.set('3px');
  panes.delete(0);
  assert.equal(frames.length, 1, 'one frame is asked for at a time');
  while (frames.length) frames.shift()();
  assert.ok(widths().every((w) => w === '3px'));
});

test('the cards are out of the keyboard’s reach once the board stayed far away, and back at once', () => {
  const world = { inert: false };
  let due = null;
  const hush = makeHush(() => world, { later: (fn) => (due = fn), never: () => (due = null) });
  hush(true);
  assert.equal(world.inert, false);
  hush(false);
  assert.equal(due, null, 'zoomed through: never set');
  hush(true);
  due();
  assert.equal(world.inert, true);
  hush(false);
  assert.equal(world.inert, false);
});

test('what waits for the board to rest runs once', () => {
  let due = null,
    ran = 0;
  const ask = whenAtRest(() => ran++, { later: (fn) => (due = fn), never: () => (due = null), soon: (fn) => fn() });
  ask();
  ask();
  assert.equal(ran, 0);
  due();
  assert.equal(ran, 1);
});

test('back from far away, cords keep the ways found for them unless something moved', () => {
  const steady = makeSteady();
  let found = 0;
  const way = [
    { x: 0, y: 0 },
    { x: 0, y: 50 },
  ];
  const step = (y) =>
    steady.step({
      cords: [{ key: 'a', a: way[0], b: { x: 0, y } }],
      cards: [],
      find: () => (found++, [[way[0], { x: 0, y }]]),
      now: 0,
      moving: false,
    });
  step(50);
  steady.settle();
  assert.equal(step(50)[0].points.at(-1).y, 50);
  assert.equal(found, 1);
  steady.settle();
  assert.equal(step(90)[0].points.at(-1).y, 90);
  assert.equal(found, 2);
});
