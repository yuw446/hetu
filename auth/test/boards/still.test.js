// A pinch or Ctrl and the wheel never magnifies the desk's page (desk/boards/still.js), against a stand-in for the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

class Wheel extends Event {
  constructor(type, o = {}) {
    super(type, { bubbles: true, cancelable: true });
    for (const k of ['ctrlKey', 'metaKey', 'deltaY', 'clientX', 'clientY'])
      Object.defineProperty(this, k, { value: o[k] ?? 0 });
  }
}
const win = new EventTarget(),
  view = Object.assign(new EventTarget(), { scale: 1 }),
  classes = new Set(),
  seen = [];
let now = 0,
  dialog = null,
  can = true,
  inStage = false;
globalThis.WheelEvent = Wheel;
globalThis.visualViewport = view;
globalThis.addEventListener = win.addEventListener.bind(win);
const meta = { content: 'width=device-width' },
  asked = [];
let content = meta.content;
Object.defineProperty(meta, 'content', {
  get: () => content,
  set: (v) => {
    content = v;
    asked.push(v);
  },
});
globalThis.document = {
  querySelector: (q) => (q.startsWith('meta') ? meta : dialog),
  body: {
    classList: { contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
  },
};
const { keepStill } = await import('../../desk/boards/still.js');
const { letGrow } = await import('../../desk/shared/page-size.js');
const phone = Object.assign(new EventTarget(), { matches: false });
const HELD = 'width=device-width, maximum-scale=1, user-scalable=no';
let changes = 0;
keepStill({
  stage: { contains: () => inStage, getBoundingClientRect: () => ({ left: 0, top: 48, width: 1000, height: 700 }) },
  can: () => can,
  zoom: (...a) => seen.push(a),
  changed: () => {
    changes++;
  },
  phone,
});
/** Turn the wheel as a hand does, ms after the last time. Answers whether the browser was kept from its own zoom. */
const turn = (o, after = 1000) => {
  const e = new Wheel('wheel', o);
  now += after;
  Object.defineProperty(e, 'timeStamp', { value: now });
  Object.defineProperty(e, 'isTrusted', { value: true });
  win.dispatchEvent(e);
  return e.defaultPrevented;
};
const zoomed = () => seen.splice(0).length;

test('over the bars it zooms the board, about the nearest point of it, and elsewhere it does nothing', () => {
  assert.equal(turn({ ctrlKey: true, deltaY: -10, clientX: 300, clientY: 10 }), true);
  assert.deepEqual(seen.splice(0), [[Math.exp(0.1), 300, 0]]);
  assert.equal(turn({ metaKey: true, deltaY: 10 }), true);
  assert.equal(zoomed(), 1);
  dialog = {};
  assert.equal(turn({ ctrlKey: true, deltaY: -10 }), true, 'in a window');
  dialog = null;
  can = false;
  assert.equal(turn({ ctrlKey: true, deltaY: -10 }), true, 'a card fills the window');
  can = true;
  inStage = true;
  assert.equal(turn({ ctrlKey: true, deltaY: -10 }), true, 'the board has its own');
  inStage = false;
  assert.equal(zoomed(), 0);
  assert.equal(turn({ deltaY: 10 }), false, 'plain scrolling goes on');
});

test('a magnified page goes back, and the board waits until the next pinch', () => {
  view.scale = 2;
  view.dispatchEvent(new Event('resize'));
  assert.ok(classes.has('magnified'));
  assert.equal(changes, 1);
  assert.equal(turn({ ctrlKey: true, deltaY: 10 }), false, 'the browser makes it smaller');
  assert.equal(turn({ ctrlKey: true, deltaY: -10 }, 16), true, 'but no bigger');
  view.scale = 1;
  view.dispatchEvent(new Event('resize'));
  assert.ok(!classes.has('magnified'));
  assert.equal(changes, 2);
  assert.equal(turn({ ctrlKey: true, deltaY: 10 }, 16), false);
  assert.equal(zoomed(), 0, 'still the same pinch');
  assert.equal(turn({ ctrlKey: true, deltaY: 10 }), true);
  assert.equal(zoomed(), 1);
});

test('the page asks not to grow, but on a phone, and while a picture is open large', () => {
  assert.equal(content, HELD);
  phone.matches = true;
  phone.dispatchEvent(new Event('change'));
  assert.equal(content, 'width=device-width');
  phone.matches = false;
  phone.dispatchEvent(new Event('change'));
  assert.equal(content, HELD);
  const end = letGrow();
  assert.equal(content, 'width=device-width');
  end();
  end();
  assert.equal(content, HELD);
});

test('Safari magnifies it all the same: it’s put back once the fingers have lifted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const touch = (type, n) => win.dispatchEvent(Object.assign(new Event(type), { touches: { length: n } }));
  const back = ['width=device-width, minimum-scale=1.5000, maximum-scale=1.5000', HELD];
  const grow = () => {
    asked.length = 0;
    view.scale = 1.5;
    view.dispatchEvent(new Event('resize'));
  };
  const shrink = () => {
    view.scale = 1;
    view.dispatchEvent(new Event('resize'));
  };
  grow();
  assert.deepEqual(asked, []);
  t.mock.timers.tick(300);
  assert.deepEqual(asked, back, 'over an app’s frame, which tells nothing');
  shrink();
  touch('touchstart', 2);
  grow();
  t.mock.timers.tick(1000);
  assert.deepEqual(asked, [], 'fingers still there');
  touch('touchend', 0);
  t.mock.timers.tick(300);
  assert.deepEqual(asked, back);
  shrink();
  const end = letGrow();
  grow();
  t.mock.timers.tick(1000);
  assert.deepEqual(asked, [], 'a picture may be magnified');
  end();
  assert.deepEqual(asked, [HELD, ...back], 'and closing it puts the page back');
  shrink();
});
