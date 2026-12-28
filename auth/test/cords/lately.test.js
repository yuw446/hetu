import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewiring, saysOf, unshown, within } from '../../desk/cords/lately.js';

const cord = (from, to) => ({ from, out: 'level', to, in: 'speed' }),
  board = (ids, ...cables) => ({ panes: ids.map((id) => ({ id, app: 'slider' })), cables });

test('a cord counts as changed unless its cards came or went with it', () => {
  const was = board(['a', 'b', 'x'], cord('a', 'b'), cord('a', 'x')),
    now = board(['a', 'b', 'c', 'd'], cord('b', 'a'), cord('a', 'c'), cord('c', 'd'));
  assert.deepEqual(
    rewiring(was, now).map((m) => [m.cable.from, m.cable.to, m.gone]),
    [
      ['a', 'b', true], // a to x went with x
      ['b', 'a', false],
      ['a', 'c', false], // c to d came with both
    ],
  );
  assert.deepEqual(rewiring(now, structuredClone(now)), []);
});
test('what changed is said in a line', () => {
  const [on, off] = [{ gone: false }, { gone: true }];
  assert.equal(saysOf([on]), '1 cord plugged in');
  assert.equal(saysOf([on, on, off]), '2 cords plugged in, 1 unplugged');
  assert.equal(saysOf([off, off]), '2 cords unplugged');
});
test('a card says it only where no line does', () => {
  const l = board(['a', 'b'], cord('a', 'b'));
  assert.deepEqual(unshown(l, l.cables), []);
  assert.equal(unshown(l, l.cables, true).length, 1);
  assert.equal(unshown(l, [{ ...cord('a', 'b'), wireless: true }, cord('gone', 'b')]).length, 2);
});
test('how much of a cord is in view', () => {
  const way = [
    { x: 0, y: 0 },
    { x: 0, y: 100 },
    { x: 200, y: 100 },
  ];
  assert.equal(within(way, { x: -10, y: 50, w: 60, h: 100 }), 100);
  assert.equal(within(way, { x: 300, y: 0, w: 50, h: 50 }), 0);
});
