import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueOf, period, loudness, VALUES, SHAPES, shapeOf, wavePath, makeNumbers } from '../../desk/cards/numbers.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { limitsOf, ranged } from '../../desk/cards/number-rules.js';
import { agoMarks, makeTrace } from '../../desk/cords/trace.js';
import { between, refusal, plugged } from '../../desk/cords/patch.js';

test('a wave goes from 30 seconds to a quarter of one', () => {
  assert.equal(period(0), 30);
  assert.ok(Math.abs(period(1) - 0.25) < 1e-9);
  assert.ok(period(0.5) < period(0.4));
});

test('loudness runs from 0 for silence to 1 for loud, and sensitivity brings quiet sounds up', () => {
  const tone = (size) => Float32Array.from({ length: 1024 }, (_, i) => size * Math.sin(i / 5));
  assert.equal(loudness(tone(0), 1), 0);
  assert.equal(loudness(tone(1), 0.5), 1);
  const quiet = [0, 0.5, 1].map((s) => loudness(tone(0.01), s));
  assert.ok(quiet[0] < quiet[1] && quiet[1] < quiet[2], String(quiet));
});

test('a card without a value starts at its own', () => {
  assert.equal(valueOf({ app: 'slider' }), VALUES.slider);
  assert.equal(valueOf({ app: 'slider', value: 0 }), 0);
  assert.equal(valueOf({ app: 'slider', value: 9 }), 1);
});

test("a number goes into a filter's slider beside its video, and sound only into a capture card", () => {
  const panes = ['camera', 'filter', 'capture', 'mic', 'wave'].map((app) => ({ id: app, app, x: 0, y: 0 }));
  const cord = (from, out, to, to_in) => ({ from, out, to, in: to_in }),
    layout = { panes, cables: [cord('camera', 'video', 'filter', 'video')] };
  assert.equal(refusal(layout, cord('mic', 'level', 'filter', 'amount')), '');
  assert.match(refusal(layout, cord('mic', 'level', 'filter', 'video')), /takes video, not number/);
  assert.match(refusal(layout, cord('mic', 'sound', 'filter', 'amount')), /takes number, not sound/);
  assert.equal(refusal(layout, cord('mic', 'sound', 'capture', 'sound')), '');
  const one = plugged(layout, cord('mic', 'level', 'filter', 'amount'));
  assert.deepEqual(
    plugged({ panes, cables: one }, cord('wave', 'level', 'filter', 'amount')).map((c) => c.from),
    ['camera', 'wave'],
    "a second number takes the first one's place, and the video stays",
  );
});

test('every wave shape stays between 0 and 1, reaches both, and is kept with the board', () => {
  for (const [shape, { at }] of Object.entries(SHAPES)) {
    const all = Array.from({ length: 1000 }, (_, i) => at(i / 1000));
    assert.ok(
      Math.min(...all) >= 0 && Math.min(...all) < 0.01 && Math.max(...all) <= 1 && Math.max(...all) > 0.99,
      shape,
    );
    assert.match(wavePath(shape), /^M0 [\d.]+(L[\d.]+ [\d.]+)+$/);
    assert.equal(migrate({ panes: [{ id: 'w1', app: 'wave', shape }] }).panes[0].shape, shape);
  }
  assert.equal(shapeOf({ shape: 'constructor' }), 'sine');
  assert.equal(migrate({ panes: [{ id: 's1', app: 'slider', shape: 'saw' }] }).panes[0].shape, undefined);
});

/** Hetu's numbers without a page: panes, and the cords between them. at(ms): the time it is. */
function patch(t, panes, cables) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  globalThis.window = { addEventListener() {} };
  t.after(() => {
    delete globalThis.window;
  });
  const numbers = makeNumbers(
    {},
    {
      pane: (id) => panes.find((p) => p.id === id),
      save() {},
      numberInto: (id, port) => {
        const c = cables.find((x) => x.to === id && x.in === port);
        return c ? numbers.read(c.from, c.out) : null;
      },
    },
  );
  return {
    read: (id) => numbers.read(id, 'level'),
    at: (ms) => {
      now = ms;
    },
  };
}
const into = (from, to) => ({ from, out: 'level', to, in: 'speed' });

test('a number into Speed takes over from the slider, on the same scale, and the wave never jumps', (t) => {
  const slider = { id: 's', app: 'slider', value: 0 },
    wave = { id: 'w', app: 'wave', shape: 'saw', value: 0.5 },
    cables = [into('s', 'w')],
    b = patch(t, [slider, wave], cables);
  assert.equal(b.read('w'), 0);
  b.at(3000);
  assert.ok(Math.abs(b.read('w') - 0.1) < 1e-9, 'a tenth of 30 seconds');
  slider.value = 1;
  const was = b.read('w');
  assert.ok(Math.abs(was - 0.1) < 1e-9, 'the new speed alone moves nothing');
  b.at(3010);
  assert.ok(Math.abs(b.read('w') - was - 0.04) < 1e-9, 'four a second from there');
  cables.length = 0;
  assert.ok(Math.abs(b.read('w') - 0.14) < 1e-9, 'nor does unplugging');
  b.at(3110);
  assert.ok(Math.abs(b.read('w') - 0.14 - 0.1 / period(0.5)) < 1e-9, 'its own slider again');
});

test("a wave moves another wave's speed smoothly from the slowest to the fastest", (t) => {
  const b = patch(
      t,
      [
        { id: 'a', app: 'wave', value: 0.6 },
        { id: 'w', app: 'wave', shape: 'saw' },
      ],
      [into('a', 'w')],
    ),
    steps = [];
  let last = b.read('w');
  for (let ms = 10; ms <= 20_000; ms += 10) {
    b.at(ms);
    const now = b.read('w');
    steps.push((now - last + 1) % 1);
    last = now;
  }
  const slow = 0.01 / 30,
    fast = 0.01 / 0.25;
  assert.ok(
    Math.min(...steps) >= slow - 1e-9 &&
      Math.min(...steps) < slow * 1.05 &&
      Math.max(...steps) <= fast + 1e-9 &&
      Math.max(...steps) > fast * 0.95,
  );
  for (let i = 1; i < steps.length; i++)
    assert.ok(Math.max(steps[i], steps[i - 1]) / Math.min(steps[i], steps[i - 1]) < 1.1, `step ${i}`);
});

test("what isn't a number leaves the slider in charge, and one out of range stops at the end", (t) => {
  const b = patch(
    t,
    [
      { id: 'm', app: 'mic' },
      { id: 'w', app: 'wave', shape: 'saw', value: 0 },
    ],
    [into('m', 'w')],
  );
  b.read('w');
  b.at(3000);
  assert.ok(Math.abs(b.read('w') - 0.1) < 1e-9, 'a Mic that is off');
  const p = { id: 'x', app: 'wave', shape: 'saw', value: 0 };
  let n = NaN;
  const own = makeNumbers({}, { pane: () => p, save() {}, numberInto: () => n });
  own.read('x', 'level');
  b.at(6000);
  assert.ok(Math.abs(own.read('x', 'level') - 0.1) < 1e-9);
  n = 7;
  b.at(6010);
  assert.ok(Math.abs(own.read('x', 'level') - 0.14) < 1e-9);
});

test("two waves can't set each other's speed, and a board that has them so doesn't hang", (t) => {
  const panes = ['a', 'b'].map((id) => ({ id, app: 'wave', x: 0, y: 0 })),
    one = { panes, cables: [into('a', 'b')] };
  assert.equal(refusal({ panes, cables: [] }, into('a', 'b')), '');
  assert.match(refusal(one, into('b', 'a')), /would make a loop/);
  assert.match(refusal(one, into('a', 'a')), /would make a loop/);
  assert.equal(
    plugged({ panes: [...panes, { id: 's', app: 'slider' }], cables: one.cables }, into('s', 'b')).length,
    1,
    'one number at a time',
  );
  const b = patch(t, panes, [into('a', 'b'), into('b', 'a')]);
  for (const ms of [0, 100, 5000]) {
    b.at(ms);
    for (const id of ['a', 'b']) assert.ok(b.read(id) >= 0 && b.read(id) <= 1);
  }
});

test('an inverted wave is the same wave upside down, at every moment and in its picture', (t) => {
  for (const shape of Object.keys(SHAPES)) {
    const b = patch(
      t,
      [
        { id: 'a', app: 'wave', shape },
        { id: 'z', app: 'wave', shape, flip: true },
      ],
      [],
    );
    for (let ms = 0; ms < 9000; ms += 130) {
      b.at(ms);
      assert.ok(Math.abs(b.read('a') + b.read('z') - 1) < 1e-9, `${shape} ${ms}`);
    }
    const ys = (d) => [...d.matchAll(/ ([\d.]+)/g)].map((m) => Number(m[1])),
      up = ys(wavePath(shape)),
      down = ys(wavePath(shape, true));
    assert.ok(up.length === down.length && up.every((y, i) => Math.abs(y + down[i] - 100) < 0.011), shape);
  }
});

test('a Range card inverts any number, fits it between its lowest and highest, and gives nothing while nothing comes in', (t) => {
  const s = { id: 's', app: 'slider', value: 0.25 },
    r = { id: 'r', app: 'range' },
    two = { id: 'q', app: 'range', flip: true },
    cables = [
      { from: 's', out: 'level', to: 'r', in: 'level' },
      { from: 'r', out: 'level', to: 'q', in: 'level' },
    ];
  const b = patch(t, [s, r, two], cables),
    near = (id, n) => assert.ok(Math.abs(b.read(id) - n) < 1e-9, `${id} ${b.read(id)}`);
  near('r', 0.25);
  near('q', 0.75);
  r.flip = true;
  near('r', 0.75);
  near('q', 0.25);
  Object.assign(r, { low: 0.4, high: 0.6 });
  near('r', 0.55);
  s.value = 0;
  near('r', 0.6);
  s.value = 1;
  near('r', 0.4);
  assert.deepEqual(limitsOf({ low: 0.8, high: 0.2 }), { low: 0.8, high: 0.8 });
  assert.equal(ranged(7, {}), 1);
  cables.shift();
  assert.equal(b.read('r'), null);
  assert.equal(b.read('q'), null);
});

test("Range cards in a circle are refused, and a board that has them so doesn't hang", (t) => {
  const panes = ['a', 'b'].map((id) => ({ id, app: 'range', x: 0, y: 0 })),
    c = (from, to) => ({ from, out: 'level', to, in: 'level' });
  assert.match(refusal({ panes, cables: [c('a', 'b')] }, c('b', 'a')), /would make a loop/);
  assert.equal(patch(t, panes, [c('a', 'b'), c('b', 'a')]).read('a'), null);
});

test("what a Range card, a wave and a Scope are set to stays with the board, also through a page that doesn't know it", () => {
  const panes = [
    { id: 'w', app: 'wave', flip: true },
    { id: 'r', app: 'range', flip: true, low: 0.2, high: 0.7 },
    { id: 'c', app: 'scope', span: 30 },
    { id: 's', app: 'slider', flip: true, low: 1 },
    { id: 'd', app: 'scope', span: 7 },
  ];
  const kept = migrate({ v: LAYOUT_VERSION, panes }),
    of = (l, id) => {
      const { flip, low, high, span } = l.panes.find((p) => p.id === id);
      return JSON.parse(JSON.stringify({ flip, low, high, span }));
    };
  assert.deepEqual(
    ['w', 'r', 'c', 's', 'd'].map((id) => of(kept, id)),
    [{ flip: true }, { flip: true, low: 0.2, high: 0.7 }, { span: 30 }, {}, {}],
  );
  const plain = kept.panes.map(({ flip, low, high, span, ...p }) => p);
  const old = migrate(keepLook({ ...kept, v: 43, panes: plain }, kept));
  assert.deepEqual(old.panes, kept.panes);
  assert.equal(of(migrate(keepLook({ ...kept, panes: plain }, kept)), 'w').flip, undefined, 'taken away on purpose');
});

test('a number goes into a Scope beside its sound, and on from it, as from a Range card in the middle of a cord', () => {
  const panes = ['wave', 'scope', 'range', 'osc', 'filter'].map((app) => ({ id: app, app, x: 0, y: 0 })),
    cord = { from: 'wave', out: 'level', to: 'filter', in: 'amount' };
  for (const app of ['scope', 'range'])
    assert.deepEqual(
      between(
        { panes, cables: [cord] },
        cord,
        panes.find((p) => p.app === app),
      ),
      [
        { from: 'wave', out: 'level', to: app, in: 'level' },
        { from: app, out: 'level', to: 'filter', in: 'amount' },
      ],
    );
  const l = { panes, cables: [{ from: 'osc', out: 'sound', to: 'scope', in: 'sound' }] };
  assert.equal(refusal(l, { from: 'wave', out: 'level', to: 'scope', in: 'level' }), '');
});

test('a Scope remembers a number for a minute, with now at the right, and leaves a gap where there was none', () => {
  const t = makeTrace(),
    at = (i) => i / 60;
  let i = 0;
  for (; at(i) < 90; i++) t.add(at(i), 0.5 - 0.5 * Math.cos((2 * Math.PI * at(i)) / 8));
  const now = at(i - 1),
    [line, ...rest] = t.lines(now, 10);
  assert.equal(rest.length, 0);
  assert.ok(line[0][0] <= 0 && line[0][0] > -0.01);
  assert.equal(line.at(-1)[0], 1);
  for (const [x, n] of line)
    assert.ok(Math.abs(n - (0.5 - 0.5 * Math.cos((2 * Math.PI * (now - (1 - x) * 10)) / 8))) < 1e-6);
  const all = t.lines(now, 60)[0];
  assert.ok(all[0][0] <= 0 && all.length < 3610, 'and forgets what no Scope shows');
  t.add(now + 1, null);
  t.add(now + 1.1, 0.2);
  t.add(now + 5, 0.3);
  t.add(now + 5.1, 0.4);
  assert.deepEqual(
    t.lines(now + 5.1, 10).map((l) => (l.length > 5 ? 'long' : l.length)),
    ['long', 1, 2],
  );
  t.clear();
  assert.deepEqual(t.lines(now, 10), []);
  assert.deepEqual(
    agoMarks(10).map(([x, text]) => [Math.round(x * 10), text]),
    [
      [8, '−2 s'],
      [6, '−4 s'],
      [4, '−6 s'],
      [2, '−8 s'],
    ],
  );
});
