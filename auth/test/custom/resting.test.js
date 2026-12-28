// A custom card out of sight: its frames wait (made-frame.js), and the desk can ask for one at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const whole = fs.readFileSync(new URL('../../desk/custom/made-frame.js', import.meta.url), 'utf8');
const part = whole.slice(whole.indexOf('  const frames = new Map()'), whole.indexOf('  const { port1: wire'));

function card() {
  const real = new Map(),
    timers = new Map(),
    told = [];
  let n = 0,
    now = 1000;
  const window = {
    requestAnimationFrame: (fn) => {
      real.set(++n, fn);
      return n;
    },
    cancelAnimationFrame: (id) => {
      real.delete(id);
    },
    setTimeout: (fn) => {
      timers.set(++n, { fn });
      return n;
    },
    setInterval: (fn) => {
      timers.set(++n, { fn, again: true });
      return n;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    clearInterval: (id) => {
      timers.delete(id);
    },
  };
  const said = [],
    { rest, nudged, beat, gave, keepsUp, firstFrame } = vm.runInNewContext(
      `(() => { ${part}\n return { rest, nudged, beat, gave, keepsUp, firstFrame }; })()`,
      {
        window,
        wire: { postMessage: (m) => told.push(m) },
        performance: { now: () => now },
        say: (e) => said.push(e.message),
      },
    );
  return {
    window,
    rest,
    nudged,
    beat,
    gave,
    keepsUp,
    firstFrame,
    said,
    told,
    ring: () => {
      for (const [id, t] of [...timers]) {
        if (!t.again) timers.delete(id);
        t.fn();
      }
    },
    waiting: () => real.size,
    after: (ms) => {
      now += ms;
    },
    browser: () => {
      now += 16;
      const all = [...real.values()];
      real.clear();
      for (const fn of all) fn(now);
    },
  };
}

test('in sight, the browser asks for each picture', () => {
  const c = card();
  let drawn = 0;
  c.window.requestAnimationFrame(function draw() {
    drawn++;
    c.window.requestAnimationFrame(draw);
  });
  c.browser();
  c.browser();
  assert.equal(drawn, 2);
  c.nudged();
  assert.equal(drawn, 2, 'the browser just asked');
});

test('out of sight nothing is drawn, except what the desk asks for, and in sight it goes on', () => {
  const c = card();
  let drawn = 0;
  c.window.requestAnimationFrame(function draw() {
    drawn++;
    c.window.requestAnimationFrame(draw);
  });
  c.rest(true);
  assert.equal(c.waiting(), 0);
  c.browser();
  assert.equal(drawn, 0);
  c.after(30);
  c.nudged();
  assert.equal(drawn, 1);
  assert.equal(c.waiting(), 0);
  c.after(30);
  c.nudged();
  assert.equal(drawn, 2);
  c.rest(false);
  assert.equal(c.waiting(), 1);
  c.browser();
  assert.equal(drawn, 3);
});

test('one that rests before it ever drew draws its first picture when the desk asks, once, and says it gives its data out there', async () => {
  for (const early of [true, false]) {
    const c = card();
    let drawn = 0;
    const begin = () =>
      c.window.requestAnimationFrame(function draw() {
        drawn++;
        c.gave('level');
        c.window.requestAnimationFrame(draw);
      });
    c.rest(true);
    if (early) c.firstFrame(); // asked before the card's code came to it
    begin();
    assert.equal(drawn, 0);
    if (!early) c.firstFrame();
    await null;
    assert.equal(drawn, 1);
    assert.deepEqual(
      c.told.map((m) => m.framed),
      ['level'],
    );
    c.firstFrame();
    await null;
    assert.equal(drawn, 1);
  }
});

test('a frame taken back is never drawn, resting or not, and one that fails doesn’t stop the others', () => {
  const c = card();
  const seen = [];
  c.rest(true);
  const a = c.window.requestAnimationFrame(() => seen.push('a'));
  c.window.requestAnimationFrame(() => {
    throw new Error('oh');
  });
  c.window.requestAnimationFrame(() => seen.push('b'));
  c.window.cancelAnimationFrame(a);
  c.after(30);
  c.nudged();
  assert.deepEqual(seen, ['b']);
  assert.deepEqual(c.said, ['oh']);
  const d = c.window.requestAnimationFrame(() => seen.push('d'));
  c.rest(false);
  c.window.cancelAnimationFrame(d);
  c.browser();
  assert.deepEqual(seen, ['b']);
});

test('timers held back out of sight: the card says so once, and the desk’s beat runs what is due', () => {
  const c = card();
  let sent = 0,
    once = 0;
  c.window.setInterval(() => sent++, 33);
  c.window.setTimeout(
    (x) => {
      once += x;
    },
    100,
    2,
  );
  c.after(1000);
  c.ring();
  assert.equal(sent, 1);
  assert.equal(once, 2);
  assert.equal(c.told.length, 0, 'in sight it says nothing');
  c.rest(true);
  c.after(34);
  c.ring();
  assert.equal(sent, 2);
  assert.equal(c.told.length, 0, 'on time');
  c.after(1000);
  c.ring();
  c.after(1000);
  c.ring();
  assert.equal(sent, 4);
  assert.equal(c.told.length, 1);
  assert.equal(c.told[0].slow, true);
  for (let i = 0; i < 30; i++) {
    c.after(33);
    c.beat();
  }
  assert.equal(sent, 34);
  c.after(5);
  c.ring();
  assert.equal(sent, 34, 'the browser’s own comes too soon after a beat');
  c.rest(false);
  c.after(33);
  c.beat();
  assert.equal(sent, 34, 'in sight no beat counts');
  c.ring();
  assert.equal(sent, 35);
});

test('a beat runs a timeout once, never one that was taken back, and one that fails doesn’t stop the others', () => {
  const c = card();
  const ran = [];
  c.rest(true);
  c.window.setTimeout(() => ran.push('a'), 50);
  const b = c.window.setInterval(() => ran.push('b'), 50);
  c.window.clearInterval(String(b)); // a browser takes its number as text too
  c.window.setTimeout(() => {
    throw new Error('oh');
  }, 50);
  c.window.setTimeout(() => ran.push('c'), 50);
  c.window.setTimeout(() => ran.push('later'), 5000);
  c.beat();
  assert.deepEqual(ran, []);
  c.after(60);
  c.beat();
  c.beat();
  assert.deepEqual(ran, ['a', 'c']);
  assert.deepEqual(c.said, ['oh']);
});

test('a card that gives out data only while it draws says so once, and the desk can keep it going out of sight', () => {
  const c = card();
  let sent = 0;
  c.window.requestAnimationFrame(function draw() {
    sent++;
    c.gave('level');
    c.window.requestAnimationFrame(draw);
  });
  c.browser();
  c.browser();
  assert.deepEqual(
    c.told.map((m) => m.framed),
    ['level'],
  );
  c.keepsUp();
  assert.equal(sent, 2, 'in sight the browser does it');
  c.after(600);
  c.rest(true);
  c.keepsUp();
  c.after(33);
  c.keepsUp();
  assert.equal(sent, 4);
  c.gave('level');
  c.after(33);
  c.keepsUp();
  assert.equal(sent, 4, 'a timer of its own gives it too, so its drawing rests');
  c.after(600);
  c.keepsUp();
  assert.equal(sent, 5);
});
