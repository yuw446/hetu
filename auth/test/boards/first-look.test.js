// Where a board opens right after it's installed (firstLook in desk/boards/camera.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstLook, fit, worldToScreen, READS } from '../../desk/boards/camera.js';

const card = (x, y, w = 360, h = 288) => ({ x, y, w, h }),
  W = 1180,
  H = 820;

test('a small board shows whole', () => {
  const few = [card(0, 0), card(408, 0)];
  assert.deepEqual(firstLook(few, W, H), fit(few, W, H));
  assert.deepEqual(firstLook([], W, H), fit([], W, H));
});

test('a large one shows its first card whole, clear of the buttons, near enough to read', () => {
  const first = card(-200, 100, 744, 480),
    cam = firstLook([card(2400, 60), card(0, 1900), first, card(840, 100)], W, H);
  const a = worldToScreen(first.x, first.y, cam),
    b = worldToScreen(first.x + first.w, first.y + first.h, cam);
  assert.equal(cam.scale, 0.7);
  assert.deepEqual([Math.round(a.x), Math.round(a.y)], [96, 96]);
  assert.ok(b.x <= W && b.y <= H);
});

test('a first card larger than the window is made smaller, and still drawn as a card', () => {
  assert.ok(firstLook([card(0, 0, 1800, 400), card(0, 3000)], W, H).scale < 0.7);
  assert.equal(firstLook([card(0, 0, 9000, 400), card(0, 3000)], W, H).scale, READS);
});
