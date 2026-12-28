// How often a card that another computer draws may draw there: client-go/draw/pace.js decides, and paced.js, in the card's frame, keeps to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { MOST, makePace } from '../../client-go/draw/pace.js';

/** Seconds of a card that would draw `wants`, over a line that brings at most `most`. */
function run(p, { wants = 100, most = Infinity, seconds }) {
  let pace = MOST;
  const all = [];
  for (let n = 0; n < seconds; n++) {
    const drawn = Math.min(wants, pace),
      shown = Math.min(drawn, most);
    pace = p.look({ drawn, sent: drawn, shown });
    all.push(pace);
  }
  return all;
}

test('it draws as many as arrive, and more again once there is room', () => {
  const p = makePace();
  assert.deepEqual(run(p, { seconds: 5 }), [60, 60, 60, 60, 60]);
  const slow = run(p, { most: 40, seconds: 60 }).slice(2);
  assert.ok(slow.filter((n) => n <= 48).length > 50, slow.join(' ')); // now and then it tries a little more
  assert.equal(run(p, { seconds: 90 }).at(-1), 60);
});

test('a card that draws slowly itself, or hardly moves, isn’t held back', () => {
  const p = makePace();
  for (const wants of [50, 20, 1, 0]) assert.ok(run(p, { wants, seconds: 5 }).every((n) => n === 60));
  // It begins to move: for one second fewer were shown than drawn.
  assert.equal(p.look({ drawn: 40, sent: 40, shown: 3 }), 60);
  assert.equal(p.look({ drawn: 60, sent: 60, shown: 59 }), 60);
  assert.equal(p.look({ drawn: 60, sent: 60 }), 60, 'a screen that doesn’t tell');
});

test('nothing is drawn while nobody sees it, and never fewer than 15 while somebody does', () => {
  const p = makePace();
  assert.equal(p.seen(false), 0);
  assert.equal(p.look({ drawn: 60, sent: 60 }), 0);
  assert.equal(p.seen(true), 60);
  assert.equal(run(p, { most: 2, seconds: 30 }).at(-1) >= 15, true);
});

/** paced.js in a page whose screen steps `hz` times a second. */
function page(hz) {
  let at = 0,
    asked = [];
  const wrong = [],
    top = {},
    heard = [],
    w = { top, parent: top, reportError: (e) => wrong.push(e.message) };
  w.window = w;
  w.requestAnimationFrame = (f) => asked.push(f);
  w.addEventListener = (_, f) => heard.push(f);
  vm.runInNewContext(fs.readFileSync(new URL('../../client-go/draw/paced.js', import.meta.url), 'utf8'), w);
  return {
    w,
    wrong,
    asks: () => asked.length,
    pace(n, source = top) {
      let stopped = false;
      heard[0]({ source, data: { hetuPace: n }, stopImmediatePropagation: () => (stopped = true) });
      return stopped;
    },
    steps(n) {
      for (; n; n--) {
        at += 1000 / hz;
        const now = asked;
        asked = [];
        for (const f of now) f(at);
      }
    },
  };
}
/** How often a card that draws all the time draws in a second. */
function rate(p) {
  let n = 0,
    on = true;
  const f = () => {
    if (!on) return;
    n++;
    p.w.requestAnimationFrame(f);
  };
  p.w.requestAnimationFrame(f);
  p.steps(p.hz);
  on = false;
  p.steps(3);
  return n;
}

test('in the card’s frame: 60 a second on any screen, and what it’s told', () => {
  for (const hz of [60, 75, 99, 120, 144]) {
    const p = Object.assign(page(hz), { hz }),
      n = rate(p);
    assert.ok(n >= 58 && n <= 62, `${n} on ${hz}`);
    p.pace(30);
    const half = rate(p);
    assert.ok(half >= 28 && half <= 32, `${half} on ${hz}`);
    p.pace(0);
    assert.equal(rate(p), 0);
    assert.equal(p.asks(), 0, 'it doesn’t even ask the screen');
    p.pace(60);
    assert.ok(rate(p) > 56);
  }
});

test('in the card’s frame: only Hetu’s page sets it, one may be taken back, and one mistake doesn’t stop the rest', () => {
  const p = Object.assign(page(60), { hz: 60 });
  assert.equal(p.pace(0, {}), false);
  assert.equal(p.pace(60), true);
  const did = [];
  let c = 0;
  p.w.requestAnimationFrame(() => {
    did.push('a');
    p.w.cancelAnimationFrame(c);
    throw new Error('oh');
  });
  p.w.requestAnimationFrame(() => did.push('b'));
  c = p.w.requestAnimationFrame(() => did.push('c'));
  p.steps(3);
  assert.deepEqual(did, ['a', 'b']);
  assert.deepEqual(p.wrong, ['oh']);
});
