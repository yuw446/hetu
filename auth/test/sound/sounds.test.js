import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETS, MOMENTS, CHOSEN, USUAL, dots, render, loudness, makeSounds } from '../../desk/sound/sounds.js';
import { deskText, wholeDesk } from '../source.js';

const read = deskText;

test('every sound is as loud as it should be, never too much for a speaker, short, and ends in silence', () => {
  for (const set of Object.keys(SETS))
    for (const [name, m] of Object.entries(MOMENTS)) {
      const x = render(set, name),
        what = `${set} ${name}`;
      assert.ok(x.every(Number.isFinite), what);
      assert.ok(Math.abs(loudness(x, 44100) - m.loud) < 0.5, what);
      assert.ok(x.reduce((a, v) => Math.max(a, Math.abs(v)), 0) <= 0.8, what);
      assert.ok(x.length < 44100 * 3, what);
      assert.ok(Math.abs(x.at(-1)) < 1e-4, what);
    }
});
test('a sound is the same each time, and a cord’s says what it carries', () => {
  assert.deepEqual(render('wood', 'plug'), render('wood', 'plug'));
  assert.notDeepEqual(render('wood', 'plug', { kind: 'video' }), render('wood', 'plug', { kind: 'text' }));
});
test('the desk asks only for sounds there are, and each has one', () => {
  const asked = new Set(
    [...(wholeDesk() + read('ai.js')).matchAll(/\b(?:sfx|ran)\(([^;]*)\)/g)].flatMap(([, x]) =>
      [...x.matchAll(/'([a-z]+)'/g)].map((m) => m[1]),
    ),
  );
  asked.delete('video'); // what a cord carries
  assert.deepEqual([...asked, 'tick'].sort(), Object.keys(MOMENTS).sort()); // over() plays the ticks
  for (const [moment, set] of Object.entries(CHOSEN)) {
    assert.ok(moment === 'all' || MOMENTS[moment], moment);
    assert.ok(set === 'off' || SETS[set], set);
  }
});

/** A browser's speaker, as far as sounds.js asks it. */
function speaker(t, { state = 'running', kept = null } = {}) {
  const played = [],
    store = new Map(kept ? [['hetu-sounds', kept]] : []),
    was = {
      AudioContext: globalThis.AudioContext,
      localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      addEventListener: globalThis.addEventListener,
      removeEventListener: globalThis.removeEventListener,
    };
  globalThis.AudioContext = class {
    state = state;
    sampleRate = 8000;
    resume() {
      return new Promise(() => {});
    }
    suspend() {
      return Promise.resolve();
    }
    createGain() {
      return { gain: {}, connect() {} };
    }
    createBuffer() {
      return { copyToChannel() {} };
    }
    createBufferSource() {
      return {
        playbackRate: {},
        connect() {},
        start() {
          played.push(1);
        },
      };
    }
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
  });
  globalThis.addEventListener = globalThis.removeEventListener = () => {};
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    Object.assign(globalThis, {
      AudioContext: was.AudioContext,
      addEventListener: was.addEventListener,
      removeEventListener: was.removeEventListener,
    });
    if (was.localStorage) Object.defineProperty(globalThis, 'localStorage', was.localStorage);
    else delete globalThis.localStorage;
  });
  return { played, store };
}
test('off is silent and stays so, and so is a board that listens or plays', (t) => {
  const { played, store } = speaker(t);
  let quiet = false;
  const s = makeSounds({ quiet: () => quiet });
  assert.equal(s.on, USUAL.on);
  s.turn(true);
  played.length = 0;
  s.play('plug', 'text');
  s.play('plug', 'text');
  assert.equal(played.length, 1, 'closing ten cards at once sounds once');
  quiet = true;
  s.play('drop');
  assert.equal(played.length, 1);
  quiet = false;
  s.turn(false);
  s.play('close');
  s.sample();
  assert.equal(played.length, 1);
  assert.deepEqual(JSON.parse(store.get('hetu-sounds')).on, false);
  assert.equal(makeSounds().on, false, 'kept on this device');
});
test('a dragged card ticks once for each dot it passes, and never buzzes', (t) => {
  const go = (ms, px) => {
    const step = dots(48, 48, 24),
      out = [];
    for (let x = 0, now = 0; x <= 24 * 20; x += px, now += ms) {
      const k = step(48 + x, 48, now);
      if (k) out.push({ ...k, now });
    }
    return out;
  };
  const slow = go(16, 1),
    fast = go(4, 24);
  assert.equal(slow.length, 20);
  assert.ok(slow.every((k) => k.soft === 1 && k.high === 0));
  assert.ok(fast.length < 4, 'twenty dots in 80 ms');
  assert.ok(fast.slice(1).every((k) => k.soft < 0.5));
  const still = dots(48, 48, 24);
  for (let i = 0; i < 50; i++) assert.equal(still(48 + (i % 2 ? 11 : 13), 48, i * 100), null, 'a hand that trembles');
  const up = dots(0, 0, 24);
  assert.ok(up(0, -24, 100).high > 0);
  assert.ok(up(0, 24 * 90, 900).high >= -3);
  const { played } = speaker(t);
  let quiet = false;
  const s = makeSounds({ quiet: () => quiet });
  s.turn(true);
  played.length = 0;
  s.over(0, 0, 24)(24, 0);
  assert.equal(played.length, 1);
  quiet = true;
  s.over(0, 0, 24)(24, 0);
  quiet = false;
  s.turn(false);
  s.over(0, 0, 24)(24, 0);
  assert.equal(played.length, 1);
});
test('what this browser kept can be broken', (t) => {
  speaker(t, { kept: '{"on":"yes","volume":900}' });
  const s = makeSounds();
  assert.equal(s.on, USUAL.on);
  assert.equal(s.volume, USUAL.volume);
});
test('before a press the browser gives no speaker, and nothing breaks', (t) => {
  const { played } = speaker(t, { state: 'suspended' });
  const s = makeSounds();
  s.play('done');
  assert.equal(played.length, 0);
});
