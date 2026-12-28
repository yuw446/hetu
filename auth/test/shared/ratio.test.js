import test from 'node:test';
import assert from 'node:assert/strict';
import { inShape, landInShape } from '../../desk/shared/ratio.js';
import { snap } from '../../desk/boards/space.js';

const same = ([w, h], [a, b]) => assert.ok(Math.abs(w / h - a / b) < 0.01, `${w} by ${h} is not like ${a} by ${b}`);

test('a size keeps its shape, whichever way the hand goes', () => {
  for (const to of [
    [500, 200],
    [400, 500],
    [300, 200],
    [380, 260],
  ])
    same(inShape([400, 200], to), [400, 200]);
  assert.deepEqual(inShape([400, 200], [400, 200]), [400, 200]);
  assert.deepEqual(inShape([400, 200], [800, 400]), [800, 400], 'along the diagonal it’s right under the hand');
});

test('the side that comes to its least first stops both', () => {
  assert.deepEqual(inShape([400, 200], [0, 0], [240, 160]), [320, 160]);
  assert.deepEqual(inShape([240, 480], [0, 0], [240, 160]), [240, 480]);
});

test('let go, a card’s width is on the grid and its shape is as it was', () => {
  const [w, h] = landInShape([384, 216], [500, 281], [240, 160], snap);
  assert.deepEqual([w, h], [504, 284]);
  assert.deepEqual(landInShape([400, 200], [320, 160], [240, 160], snap), [320, 160], 'never under its least');
});
