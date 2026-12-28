import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  levelAt,
  standing,
  bundles,
  litBundles,
  regionsOf,
  regionName,
  apart,
  makePaths,
  placeNames,
  NEAR,
  SHAPES,
  GROUPS,
} from '../../desk/boards/far.js';
import { fit, MIN_SCALE, READS } from '../../desk/boards/camera.js';
import { joinedTo } from '../../desk/boards/folder.js';
import { migrate } from '../../desk/boards/layout.js';

const p = (id, x, y, more = {}) => ({ id, app: 'note', x, y, w: 240, h: 192, ...more }),
  c = (from, to, more = {}) => ({ from, out: 'text', to, in: 'text', ...more });
const board = {
  panes: [
    p('a', 0, 0),
    p('b', 0, 300),
    p('alone', 900, 0),
    p('open', 0, 0, { app: 'folder', open: true }),
    p('in1', 0, 700, { folder: 'open' }),
    p('in2', 300, 700, { folder: 'open' }),
    p('shut', 600, 300, { app: 'folder' }),
    p('x', 0, 0, { folder: 'shut' }),
    p('y', 0, 0, { folder: 'shut' }),
  ],
  cables: [c('a', 'b'), c('b', 'x'), c('b', 'y'), c('b', 'in1'), c('in1', 'in2')],
};

test('cards, then shapes, then groups, and a wavering hand doesn’t flip between them', () => {
  assert.deepEqual(
    [1, 0.4, 0.3, 0.2, 0.1].map((s) => levelAt(s)),
    [NEAR, NEAR, SHAPES, SHAPES, GROUPS],
  );
  assert.equal(levelAt(0.39, NEAR), NEAR);
  assert.equal(levelAt(0.35, NEAR), NEAR);
  assert.equal(levelAt(0.33, NEAR), SHAPES);
  assert.equal(levelAt(0.39, SHAPES), SHAPES);
  assert.equal(levelAt(0.19, SHAPES), SHAPES);
  assert.equal(levelAt(0.19, GROUPS), GROUPS);
  assert.equal(levelAt(0.4, GROUPS), NEAR);
});
test('what’s folded away has no shape of its own, and its folder says how many cards it has', () => {
  const { cards, frames } = standing(board);
  assert.deepEqual(
    cards.map((x) => [x.p.id, x.count]),
    [
      ['a', 0],
      ['b', 0],
      ['alone', 0],
      ['in1', 0],
      ['in2', 0],
      ['shut', 2],
    ],
  );
  assert.deepEqual(
    frames.map((x) => x.p.id),
    ['open'],
  );
});
test('cords between the same two shapes are one line, whichever way they go; wireless ones have none', () => {
  const at = { a: 'a', b: 'b', x: 'shut', y: 'shut', in1: 'in1', in2: 'in2', alone: 'alone' },
    cables = [...board.cables, c('a', 'alone', { wireless: true })];
  const told = (all) => all.map(({ from, to, count }) => ({ from, to, count }));
  assert.deepEqual(told(bundles({ cables }, (id) => at[id])), [
    { from: 'a', to: 'b', count: 1 },
    { from: 'b', to: 'shut', count: 2 },
    { from: 'b', to: 'in1', count: 1 },
    { from: 'in1', to: 'in2', count: 1 },
  ]);
  assert.deepEqual(
    bundles({ cables: [c('a', 'b'), c('b', 'a')] }, (id) => id),
    [{ from: 'a', to: 'b', out: 'a text', in: 'b text', count: 2 }],
    'with the first one’s sockets',
  );
});
test('an open folder is a group, and so are cards joined by cords; every shape is in one group', () => {
  const all = regionsOf(board),
    name = (id) => id.toUpperCase();
  assert.deepEqual(
    all.map((r) => [r.folder, r.ids, r.count]),
    [
      ['open', ['in1', 'in2'], 2],
      [null, ['a', 'b', 'shut'], 4],
      [null, ['alone'], 1],
    ],
  );
  assert.deepEqual(
    all.map((r) => regionName(r, name)),
    ['OPEN', 'A → SHUT', 'ALONE'],
  );
  assert.equal(
    regionName(all[1], () => 'Step'),
    'Step',
  );
  assert.deepEqual(
    all.flatMap((r) => r.ids).sort(),
    standing(board)
      .cards.map((x) => x.p.id)
      .sort(),
  );
});
test('names don’t lie on each other, and one without room isn’t shown', () => {
  const box = { x: 0, y: 0, w: 100, h: 40 },
    names = placeNames([1, 2, 3, 4].map(() => ({ box, w: 60, h: 20 })));
  assert.deepEqual(names, [{ x: 20, y: 10 }, { x: 20, y: 44 }, { x: 20, y: -24 }, null]);
});
test('how far apart two cards are: the cord between the nearest two stands for all between their groups', () => {
  const at = (x, y = 0) => ({ x, y, w: 10, h: 10 });
  assert.equal(apart(at(0), at(500)), 490);
  assert.equal(apart(at(400), at(500)), 90);
  assert.equal(apart(at(0), at(5)), 0);
  assert.equal(apart(at(0), at(40, 50)), 50);
});
test('cords far away run as on the board: along the grid, from socket to socket, side by side, and round the cards', () => {
  const panes = [p('a', 0, 0), p('b', 600, 0), p('mid', 0, 300), p('d', 0, 600), p('e', 600, 600)],
    cables = [c('a', 'd'), c('b', 'd'), c('a', 'e')],
    layout = { panes, cables };
  const cards = standing(layout).cards,
    cords = bundles(layout, (id) => id),
    paths = makePaths(),
    all = paths(layout, cards, cords);
  assert.equal(all.length, 3);
  const points = all.map((d) => {
    assert.doesNotMatch(d, /[CQ]|NaN/);
    return [...d.matchAll(/(?:[ML]|A[\d.]+ [\d.]+ 0 0 [01] )(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  });
  points.forEach((w, i) => {
    const from = cards.find((x) => x.p.id === cords[i].from).box,
      to = cards.find((x) => x.p.id === cords[i].to).box;
    assert.equal(w[0][1], from.y + from.h, 'out at the bottom');
    assert.equal(w.at(-1)[1], to.y, 'in at the top');
    for (const [x, y] of w.slice(1, -1))
      assert.ok(!cards.some(({ box: b }) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h), 'round the cards');
  });
  assert.ok(Math.abs(points[0][0][0] - points[2][0][0]) >= 7, 'two from one socket lie side by side');
  assert.equal(paths(layout, cards, cords), all, 'worked out once');
  panes[4].x += 24;
  assert.notEqual(paths(layout, standing(layout).cards, cords), all, 'and again when a card moved');
});
test('the whole of a big board fits, unless the cards themselves are to be seen; and that zoom is saved', () => {
  const big = [{ x: 0, y: 0, w: 9000, h: 6000 }];
  assert.ok(fit(big, 1200, 800).scale < READS);
  assert.equal(fit(big, 1200, 800, 48, READS).scale, READS);
  assert.equal(migrate({ camera: { x: 0, y: 0, scale: 0.12 }, panes: [] }).camera.scale, 0.12);
  assert.equal(migrate({ camera: { x: 0, y: 0, scale: 0.001 }, panes: [] }).camera.scale, MIN_SCALE);
});
test('the lines of the card that’s looked at are told apart from far away too, each with its side', () => {
  const at = { a: 'a', b: 'b', x: 'shut', y: 'shut', in1: 'in1', in2: 'in2' },
    of = (id) => at[id] || null,
    layout = { ...board, cables: [...board.cables, c('b', 'a')] };
  const all = bundles(layout, of),
    sides = (id) => {
      const lit = litBundles(all, joinedTo(layout, id).cords, of);
      return all.map((b) => [b.from, b.to, lit.get(b) || null]);
    };
  assert.deepEqual(
    sides('b'),
    [
      ['a', 'b', 'both'],
      ['b', 'shut', 'down'],
      ['b', 'in1', 'down'],
      ['in1', 'in2', null],
    ],
    'one line for cords both ways is both',
  );
  assert.deepEqual(sides('in1'), [
    ['a', 'b', null],
    ['b', 'shut', null],
    ['b', 'in1', 'up'],
    ['in1', 'in2', 'down'],
  ]);
});
test('wireless cords are left out, unless they are asked for', () => {
  const layout = { cables: [c('a', 'b'), c('a', 'd', { wireless: true })] };
  assert.deepEqual(
    bundles(layout, (id) => id).map((b) => b.to),
    ['b'],
  );
  assert.deepEqual(
    bundles(
      layout,
      (id) => id,
      (x) => x.wireless,
    ).map((b) => b.to),
    ['d'],
  );
});
test('a name that has to leave its shape clear goes beside it', () => {
  const name = { box: { x: 0, y: 0, w: 200, h: 100 }, w: 60, h: 20 };
  assert.deepEqual(placeNames([name]), [{ x: 70, y: 40 }]);
  assert.deepEqual(placeNames([{ ...name, clear: true }]), [{ x: 70, y: 104 }]);
  assert.deepEqual(
    placeNames([{ ...name, clear: true }], [{ x: 0, y: 110, w: 200, h: 50 }]),
    [{ x: 70, y: -24 }],
    'nor on a card that’s marked',
  );
});

test('while cards move, a cord between two of them goes along as it is, and all are worked out again after', () => {
  const at = (dx) => ({
      panes: [p('a', dx, 0), p('b', dx + 30, 400), p('still', 1200, 0), p('there', 1200, 500)],
      cables: [c('a', 'b'), c('b', 'still'), c('still', 'there')],
    }),
    of = (l, paths, moving) => paths(l, standing(l).cards, l.cables, false, moving),
    numbers = (d) => d.match(/-?[\d.]+/g).map(Number);
  const paths = makePaths(),
    was = of(at(0), paths),
    now = of(at(100), paths, true);
  assert.equal(now[2], was[2]);
  assert.equal(numbers(now[0])[0], numbers(was[0])[0] + 100);
  assert.equal(numbers(now[0]).at(-2), numbers(was[0]).at(-2) + 100);
  assert.equal(now[0].replace(/[\d.-]+/g, ''), was[0].replace(/[\d.-]+/g, ''), 'the same shape');
  assert.notEqual(now[1], was[1]);
  assert.deepEqual(of(at(100), paths), of(at(100), makePaths()));
});
