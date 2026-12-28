// Which presses count once a page that stood still goes on (desk/shared/pile.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePile } from '../../desk/shared/pile.js';

function page() {
  let t = 0,
    frames = [];
  const drop = makePile({ now: () => t, frame: (f) => frames.push(f) });
  return {
    paint() {
      for (const f of frames.splice(0)) f();
    },
    at: (ms) => {
      t = ms;
    },
    /** A whole press made then. Answers which of its events are dropped. */
    press: (made, on = 'button') =>
      ['pointerdown', 'pointerup', 'click'].map((type) =>
        drop({ type, timeStamp: made, detail: 1, target: { closest: () => (on === 'button' ? {} : null) } }),
      ),
    key: () => drop({ type: 'click', timeStamp: t, detail: 0 }),
  };
}
const COUNTS = [false, false, false],
  DROPPED = [true, true, true];

test('of the presses that piled up only the first counts, and the next one after it does too', () => {
  const p = page();
  p.at(3000);
  assert.deepEqual(p.press(1000), COUNTS);
  p.at(3010);
  assert.deepEqual(p.press(1300), DROPPED);
  assert.equal(p.key(), false, 'a key is no press');
  assert.deepEqual(p.press(2000), DROPPED);
  p.at(3200);
  p.paint();
  p.at(3300);
  assert.deepEqual(p.press(3290), COUNTS);
});

test('fast presses on a page that keeps up all count', () => {
  const p = page();
  for (const ms of [100, 180, 260, 340]) {
    p.at(ms + 150);
    assert.deepEqual(p.press(ms), COUNTS);
    p.paint();
  }
});

test('a double press on the board counts, however slow the page is', () => {
  const p = page();
  p.at(3000);
  assert.deepEqual(p.press(1000, 'board'), COUNTS);
  assert.deepEqual(p.press(1200, 'board'), COUNTS);
  p.at(3400);
  assert.deepEqual(p.press(3400, 'board'), COUNTS);
});

test('after a press the next one waits for a frame, and one frame is enough', () => {
  const p = page();
  p.at(1000);
  assert.deepEqual(p.press(1000), COUNTS);
  for (const ms of [1350, 1700]) {
    p.at(ms);
    assert.deepEqual(p.press(ms), DROPPED, `at ${ms}`);
  }
  p.at(1750);
  p.paint();
  p.at(2300);
  assert.deepEqual(p.press(2300), COUNTS, 'the page was busy since, but the press before was seen');
});

test('on a page that gets no frames a press counts again after three seconds', () => {
  const p = page();
  for (const ms of [1000, 4100, 7200]) {
    p.at(ms);
    assert.deepEqual(p.press(ms), COUNTS, `at ${ms}`);
    p.at(ms + 1000);
    assert.deepEqual(p.press(ms + 1000), DROPPED);
  }
});
