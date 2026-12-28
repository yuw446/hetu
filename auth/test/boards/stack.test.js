import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupsOf } from '../../desk/boards/stack.js';

const p = (id, x, y) => ({ id, x, y }),
  c = (from, to) => ({ from, to, out: 'o', in: 'i' });

test('joined cards come first, in the order things flow; loose ones follow, as they lie on the board', () => {
  const panes = [
    p('todo', 500, 0),
    p('pixels', 0, 0),
    p('trails', 900, 0),
    p('invento', 0, 5),
    p('cam', 0, 900),
    p('glow', 0, 1200),
  ];
  assert.deepEqual(groupsOf({ panes, cables: [c('cam', 'glow'), c('glow', 'trails'), c('trails', 'pixels')] }), [
    { ids: ['cam', 'glow', 'trails', 'pixels'], joined: true },
    { ids: ['todo'], joined: false },
    { ids: ['invento'], joined: false },
  ]);
});
test('a branch is followed to its end, and a card waits for everything that feeds it', () => {
  const panes = [p('a', 0, 0), p('b1', 0, 100), p('b2', 0, 200), p('c1', 300, 100), p('end', 0, 50)];
  const [g] = groupsOf({ panes, cables: [c('a', 'b1'), c('b1', 'b2'), c('a', 'c1'), c('b2', 'end'), c('c1', 'end')] });
  assert.deepEqual(g.ids, ['a', 'b1', 'b2', 'c1', 'end']);
});
test('two chains are two groups, and no card is lost to a loop or a cord to nowhere', () => {
  const panes = [p('a', 0, 0), p('b', 0, 1), p('x', 0, 2), p('y', 0, 3), p('z', 0, 4)];
  const got = groupsOf({ panes, cables: [c('y', 'x'), c('a', 'b'), c('b', 'a'), c('z', 'ghost')] });
  assert.deepEqual(
    got.map((g) => g.ids),
    [['a', 'b'], ['y', 'x'], ['z']],
  );
  assert.deepEqual(groupsOf({ panes: [], cables: [] }), []);
});

test('a guide comes before the groups', () => {
  const p = (id, app, y) => ({ id, app, x: 0, y, w: 240, h: 160 });
  const g = groupsOf({
    panes: [p('a', 'camera', 0), p('b', 'filter', 200), p('n', 'wave', 400), p('g', 'guide', 600)],
    cables: [{ from: 'a', out: 'video', to: 'b', in: 'video' }],
  });
  assert.deepEqual(
    g.map((x) => x.ids),
    [['g'], ['a', 'b'], ['n']],
  );
});
