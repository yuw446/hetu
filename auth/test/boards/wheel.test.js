// Telling a mouse's wheel from a trackpad, and what each does to the board (desk/boards/wheel.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byMouse, makeTwice, makeWheel, scrollsIn, usual } from '../../desk/boards/wheel.js';

const HAIR = 4.000244140625; // one slow notch of a mouse on a Mac, in pixels
const e = (deltaY, wheelDeltaY, more) => ({
  deltaMode: 0,
  deltaX: 0,
  deltaY,
  wheelDeltaX: 0,
  wheelDeltaY,
  shiftKey: false,
  ...more,
});

test('a mouse and a trackpad are told apart by their numbers', () => {
  assert.equal(byMouse(e(3, -36, { deltaMode: 1 })), true, 'Firefox');
  assert.equal(byMouse(e(100, -120)), true, 'Chrome on Windows');
  assert.equal(byMouse(e(100, -180), 1.5), true, 'counted in the screen’s pixels');
  assert.equal(byMouse(e(50, -60), 2), true);
  assert.equal(byMouse(e(HAIR, -120), 2), true, 'Chrome on a Mac');
  assert.equal(byMouse(e(HAIR, -12), 2), true, 'Safari');
  assert.equal(byMouse(e(5 * HAIR, -60), 2), true, 'Safari, faster');
  for (const n of [1, 4, 7, 12, 33]) assert.equal(byMouse(e(n, -3 * n), 2), false, `a trackpad, ${n}`);
  for (const zoom of [0.9, 1.1, 1.25]) {
    assert.equal(byMouse(e(8 / zoom, -24), 2 * zoom), false, `a trackpad, page at ${zoom}`);
    assert.equal(byMouse(e((2 * HAIR) / zoom, -24), 2 * zoom), true, `Safari, page at ${zoom}`);
  }
  assert.equal(byMouse(e(2, -6, { deltaX: 1, wheelDeltaX: -3 })), false, 'two ways at once');
  assert.equal(byMouse(e(40, -120), 2), null, 'either');
});

test('on a Mac a trackpad moves the board for someone who never chose, and nowhere else', () => {
  assert.equal(usual({ platform: 'MacIntel', maxTouchPoints: 0 }), 'auto');
  assert.equal(usual({ platform: 'MacIntel', maxTouchPoints: 5 }), 'zoom', 'an iPad');
  assert.equal(usual({ platform: 'Win32', maxTouchPoints: 0 }), 'zoom');
  assert.equal(usual({}), 'zoom');
});

test('it zooms, whatever made the turn, and Settings has two other ways', () => {
  const did = [],
    by = [],
    kept = new Map();
  let now = 0;
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  globalThis.cancelAnimationFrame = () => {};
  Object.defineProperty(globalThis, 'navigator', { value: { platform: 'Win32' }, configurable: true }); // Node says where it runs
  const covered = new Set();
  const make = () =>
    makeWheel({
      stage: { classList: { add: (c) => covered.add(c), remove: (c) => covered.delete(c) } },
      can: () => true,
      zoom: (f) => {
        by.push(f);
        did.push(f > 1 ? 'in' : 'out');
      },
      move: (x, y) => did.push([x, y]),
      calm: { matches: true },
    });
  let w = make();
  const turn = (ev, after = 1000, scrolls) => {
    const took = w.turn({ ...ev, timeStamp: (now += after) }, { x: 0, y: 0 }, scrolls);
    return [took, ...did.splice(0)];
  };
  assert.equal(w.mode, 'zoom');
  assert.deepEqual(
    turn(e(100, -120), 1000, () => true),
    [false],
  );
  assert.equal(covered.size, 0, 'a card that scrolls isn’t covered');
  assert.deepEqual(turn(e(-100, 120)), [true, 'in']);
  assert.ok(covered.has('turning'), 'the cards’ frames are, while the board has it');
  assert.deepEqual(turn(e(100, -120)), [true, 'out']);
  assert.deepEqual(turn(e(5, -15)), [true, 'out'], 'a trackpad, or a mouse that glides');
  assert.deepEqual(turn(e(40, -120, { deltaX: 3 }), 16), [true, 'out'], 'a little sideways changes nothing');
  assert.deepEqual(turn(e(0, 0, { deltaX: 3 }), 16), [true]);
  assert.deepEqual(turn(e(1, -3, { deltaX: 9 })), [true, [-9, -1]], 'sideways it moves');
  assert.deepEqual(turn(e(5, -15), 16), [true, [-0, -5]], 'to the end of the run');
  by.length = 0;
  turn(e(4000, -12000));
  assert.ok(by[0] > 0.9, 'no turn zooms far');
  assert.deepEqual(turn(e(100, -120, { shiftKey: true })), [true, [-100, -0]]);
  assert.deepEqual(
    turn(e(100, -120), 1000, () => true),
    [false],
    'a card scrolls',
  );
  assert.deepEqual(
    turn(e(100, -120), 16, () => false),
    [false],
    'and goes on, at its end',
  );
  assert.deepEqual(
    turn(e(100, -120), 1000, () => false),
    [true, 'out'],
  );
  assert.deepEqual(
    turn(e(100, -120), 16, () => true),
    [true, 'out'],
    'a card that comes under the pointer waits',
  );
  w.set('move');
  assert.deepEqual(turn(e(100, -120)), [true, [-0, -100]]);
  w.set('auto');
  w = make();
  assert.equal(w.mode, 'auto');
  assert.deepEqual(turn(e(100, -120)), [true, 'out']);
  assert.deepEqual(turn(e(5, -15)), [true, [-0, -5]]);
  assert.deepEqual(turn(e(40, -120), 16), [true, [-0, -40]], 'a fast swipe goes on moving');
});

test('two clicks of the middle button in one place, and never a drag, a long press or two slow ones', () => {
  const at = [];
  let now = 0;
  const m = makeTwice(
      (p) => at.push(p.x),
      () => now,
    ),
    click = (x, { after = 150, long = 60, slip = 0 } = {}) => {
      now += after;
      m.down({ x, y: 0 });
      if (slip) m.moved(slip, 0);
      now += long;
      m.up();
      return at.splice(0);
    };
  assert.deepEqual(click(10), []);
  assert.deepEqual(click(12, { slip: 3 }), [12]);
  assert.deepEqual(click(12), [], 'a third begins again');
  assert.deepEqual(click(12), [12]);
  click(10, { after: 2000 });
  assert.deepEqual(click(10, { after: 600 }), [], 'too slow');
  assert.deepEqual(click(10), [10]);
  click(10, { after: 2000 });
  assert.deepEqual(click(60), [], 'somewhere else');
  click(10, { after: 2000 });
  assert.deepEqual(click(10, { slip: 40 }), [], 'it moved the board');
  assert.deepEqual(click(10), []);
  click(10, { after: 2000, slip: 40 });
  assert.deepEqual(click(10), [], 'after a drag');
  click(10, { after: 2000 });
  assert.deepEqual(click(10, { long: 900 }), [], 'held');
});

test('a double middle click counts as made by a hand only when the desk saw both presses itself', () => {
  let now = 0,
    last;
  const m = makeTwice(
      (p, { trusted }) => {
        last = trusted;
      },
      () => now,
    ),
    two = (a, b) => {
      last = undefined;
      now += 5000;
      for (const t of [a, b]) {
        now += 100;
        m.down({ x: 0, y: 0 }, t);
        now += 50;
        m.up();
      }
      return last;
    };
  assert.equal(two(true, true), true);
  for (const [a, b] of [
    [true, false],
    [false, true],
    [false, false],
    [undefined, true],
  ])
    assert.equal(two(a, b), false);
});

test('a text field with more in it than fits scrolls, also in Firefox, which calls its overflow visible', () => {
  class Element {
    constructor(localName, overflow, tall, parentElement = null) {
      Object.assign(this, { localName, overflow, parentElement });
      Object.assign(this, { clientHeight: 100, scrollHeight: tall ? 400 : 100, clientWidth: 100, scrollWidth: 100 });
    }
  }
  const was = [globalThis.Element, globalThis.getComputedStyle];
  globalThis.Element = Element;
  globalThis.getComputedStyle = (n) => ({ overflowX: n.overflow, overflowY: n.overflow });
  try {
    const board = new Element('div', 'auto', true),
      down = (...of) => scrollsIn(new Element(...of, board), board, { x: 0, y: 5 });
    assert.equal(down('textarea', 'visible', true), true, 'Firefox');
    assert.equal(down('textarea', 'auto', true), true, 'Chrome and Safari');
    assert.equal(down('textarea', 'visible', false), false, 'one that all fits in leaves the board its wheel');
    assert.equal(down('textarea', 'hidden', true), false);
    assert.equal(down('div', 'visible', true), false, 'anything else that is visible doesn’t scroll');
  } finally {
    [globalThis.Element, globalThis.getComputedStyle] = was;
  }
});
