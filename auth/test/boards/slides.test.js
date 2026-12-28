// Cards that glide to their places (boards/slides.js), without a page: what they tell of themselves on the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slideTo, slidOff, sliding, endSlide } from '../../desk/boards/slides.js';

/** A stand-in for a card. A slide of it is as far as `at` says, and goes no further by itself, as in a tab that's out of sight. */
const card = (left) => ({
  style: { left: `${left}px`, top: '0px' },
  classList: { contains: () => false },
  at: 0,
  animate() {
    const run = { playState: 'running', finished: new Promise(() => {}), cancel: () => {} };
    run.effect = { getComputedTiming: () => ({ progress: this.at }) };
    return run;
  },
});
const to = (n, x, ms = 240) => slideTo([n], () => (n.style.left = `${x}px`), { ms, easing: 'linear' });

test('a card on its way says how far from its place it is, and goes on from there to another', () => {
  const n = card(0);
  to(n, 100);
  assert.deepEqual(slidOff(n), { x: -100, y: 0 });
  n.at = 0.75;
  assert.deepEqual(slidOff(n), { x: -25, y: 0 });
  to(n, 200); // seen at 75
  n.at = 0;
  assert.deepEqual(slidOff(n), { x: -125, y: 0 });
  endSlide(n);
  assert.deepEqual(slidOff(n), { x: 0, y: 0 });
  assert.equal(sliding(), false);
});

test('nothing waits for a slide that stands still, as in a tab that’s out of sight', (t) => {
  t.mock.method(performance, 'now', () => 1000);
  const n = card(0);
  to(n, 100);
  assert.equal(sliding(), true);
  performance.now.mock.mockImplementation(() => 1000 + 240 + 501);
  assert.equal(sliding(), false);
  endSlide(n);
});
