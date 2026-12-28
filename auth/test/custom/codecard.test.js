// The code editor as a card (desk/custom/codecard.js): where it goes, and the view it's opened in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besideOf, viewOfBoth } from '../../desk/custom/codecard.js';
import { tallAs } from '../../desk/shared/leaf.js';

const card = { x: 0, y: 0, w: 480, h: 288 },
  size = { w: 624, h: 528 },
  at = ({ x, y }) => [x, y];

test('the editor goes beside its card: right, left, under, over, and on the right over the others when all are taken', () => {
  const right = { x: 600, y: 0, w: 240, h: 240 },
    left = { x: -400, y: 100, w: 240, h: 240 },
    under = { x: 0, y: 400, w: 240, h: 240 },
    over = { x: 0, y: -300, w: 240, h: 240 };
  assert.deepEqual(at(besideOf(card, size, [card])), [504, 0]);
  assert.deepEqual(at(besideOf(card, size, [card, right])), [-648, 0]);
  assert.deepEqual(at(besideOf(card, size, [card, right, left])), [0, 312]);
  assert.deepEqual(at(besideOf(card, size, [card, right, left, under])), [0, -552]);
  assert.deepEqual(at(besideOf(card, size, [card, right, left, under, over])), [504, 0]);
  const chat = { x: 504, y: 0, w: 360, h: 480 };
  assert.deepEqual(at(besideOf(card, size, [card], chat)), [-648, 0], 'not over the chat it was opened from');
  assert.deepEqual(
    at(besideOf(card, size, [card, right, left, under, over], chat)),
    [-648, 0],
    'over other cards before that',
  );
});

test('the view stays when both are in it, and otherwise shows both, or the code where they don’t fit', () => {
  const code = { x: 504, y: 0, ...size },
    room = { width: 1440, height: 800 };
  const shown = (b, cam, r = room) =>
    b.x * cam.scale + cam.x >= 0 &&
    b.y * cam.scale + cam.y >= 0 &&
    (b.x + b.w) * cam.scale + cam.x <= r.width &&
    (b.y + b.h) * cam.scale + cam.y <= r.height;
  assert.equal(viewOfBoth(card, code, { x: 100, y: 100, scale: 1 }, room), null);
  for (const from of [
    { x: -5000, y: 0, scale: 1 },
    { x: 100, y: 100, scale: 0.4 },
  ]) {
    const cam = viewOfBoth(card, code, from, room);
    assert.ok(shown(card, cam) && shown(code, cam) && cam.scale >= 0.8 && cam.scale <= 1, JSON.stringify(cam));
  }
  const small = { width: 700, height: 700 },
    cam = viewOfBoth(card, code, { x: 0, y: 0, scale: 1 }, small);
  assert.ok(shown(code, cam, small) && cam.scale === 0.8, JSON.stringify(cam));
  const far = viewOfBoth(card, { ...code, x: 6000 }, { x: 0, y: 0, scale: 1 }, room);
  assert.ok(shown({ ...code, x: 6000 }, far), 'put far away: the code is what shows');
});

test('what opens beside a card is as high as it, but never too low to use or too high for the screen', () => {
  assert.equal(tallAs(480, 320, 740), 480);
  assert.equal(tallAs(40, 320, 740), 320, 'a collapsed or small card');
  assert.equal(tallAs(1200, 320, 740), 740, 'a card higher than the screen');
  assert.equal(tallAs(480, 320, 240), 240, 'a very low window: what fits comes first');
});
