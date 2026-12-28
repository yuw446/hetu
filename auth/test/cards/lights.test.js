import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BARS,
  LAMPS,
  NIGHT,
  STEPS,
  luminance,
  mainColours,
  makeRoom,
  rowsOf,
  shareOut,
} from '../../desk/cards/lights.js';
import { portsOf } from '../../desk/cords/patch.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';

const W = 48,
  H = 27;
/** A picture, by what colour (0 to 255) each place in it has. */
const picture = (at) => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...at(x, y), 255], 4 * (y * W + x));
  return d;
};
const plain = (...c) => picture(() => c),
  near = (a, b, by = 0.02) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} is not ${b}`));

test('a picture’s main colours, strongest first', () => {
  const { colours, bright } = mainColours(picture((x) => (x < 30 ? [255, 0, 0] : x < 44 ? [0, 0, 255] : [0, 0, 0])));
  assert.equal(colours.length, 2);
  near(colours[0], [1, 0, 0]);
  near(colours[1], [0, 0, 1]);
  assert.ok(bright > 0.1 && bright < 0.2);
  assert.deepEqual(mainColours(plain(128, 128, 128)).colours, [[1, 1, 1]], 'grey is white light');
  assert.equal(mainColours(plain(0, 0, 0)).bright, 0);
  assert.equal(
    mainColours(picture((x, y) => (x + y === 3 ? [0, 255, 0] : [255, 0, 0]))).colours.length,
    1,
    'a speck isn’t a main colour',
  );
  assert.equal(mainColours(picture((x) => (x % 2 ? [255, 0, 0] : [255, 50, 0]))).colours.length, 1, 'two reds are one');
});

test('lamps keep their colour when the order of the colours turns', () => {
  const r = [1, 0, 0],
    g = [0, 1, 0],
    b = [0, 0, 1];
  assert.deepEqual(shareOut([r, g, b], [b, r, g]), [r, g, b]);
  assert.deepEqual(shareOut([r, g, b], [g]), [g, g, g]);
});

test('each bar follows its own side of the picture, from top to bottom', () => {
  const rows = rowsOf(
    picture((x, y) => (y < H / 2 ? (x < W / 2 ? [255, 0, 0] : [0, 255, 0]) : [0, 0, 255])),
    W,
    H,
  );
  assert.deepEqual([rows.length, rows[0].length], [BARS, STEPS]);
  near(rows[0][0], [1, 0, 0]);
  near(rows[1][0], [0, 1, 0]);
  near(rows[0][STEPS - 1], [0, 0, 1]);
});

/** Each light's values over some seconds of video: frames(t) answers the picture at t, bright(t) the slider. */
function run(seconds, frames, bright = () => 1) {
  const room = makeRoom(),
    seen = [];
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    room.see(frames(t), W, H, t * 1000);
    room.step(1 / 60, bright(t));
    seen.push([...room.lamps, ...room.bars.flat()].map((c) => [...c]));
  }
  return { room, seen };
}
/** The most flashes in any second: pairs of changes, one way and back, of at least `size`. */
function flashes(values, size) {
  let low = values[0],
    high = values[0],
    way = 0;
  const turns = [];
  values.forEach((v, i) => {
    low = Math.min(low, v);
    high = Math.max(high, v);
    if (way <= 0 && v - low >= size) {
      way = 1;
      high = v;
      turns.push(i);
    } else if (way >= 0 && high - v >= size) {
      way = -1;
      low = v;
      turns.push(i);
    }
    if (way > 0) low = high;
    if (way < 0) high = low;
  });
  return Math.max(0, ...turns.map((from) => turns.filter((t) => t >= from && t < from + 60).length / 2));
}

test('nothing flashes, whatever the video or the slider does', () => {
  assert.ok(
    flashes(
      Array.from({ length: 120 }, (_, i) => Math.floor(i / 5) % 2),
      0.1,
    ) >= 5,
    'the measure itself sees a strobe',
  );
  const white = plain(255, 255, 255),
    black = plain(0, 0, 0),
    red = plain(255, 0, 0),
    cyan = plain(0, 255, 255);
  for (const hz of [1, 2, 3, 4, 6, 10, 25])
    for (const [name, a, b] of [
      ['white', white, black],
      ['red', red, black],
      ['red and cyan', red, cyan],
    ]) {
      const { seen } = run(6, (t) => (Math.floor(t * hz * 2) % 2 ? a : b));
      for (const light of [0, LAMPS]) {
        assert.ok(
          flashes(
            seen.map((s) => luminance(s[light])),
            0.1,
          ) <= 3,
          `${name} at ${hz} a second`,
        );
        if (name !== 'white')
          assert.ok(
            flashes(
              seen.map((s) => s[light][0] - s[light][1] - s[light][2]),
              0.0625,
            ) <= 3,
            `${name} at ${hz} a second, by its red`,
          );
      }
    }
  const { seen } = run(
    6,
    () => white,
    (t) => Math.floor(t * 12) % 2,
  );
  assert.ok(
    flashes(
      seen.map((s) => luminance(s[LAMPS])),
      0.1,
    ) <= 3,
    'a square wave on Brightness',
  );
});

test('a room gets to the picture’s colours, goes dark at 0, and back to a low warm light with no video', () => {
  const { room } = run(12, () => plain(0, 0, 255));
  near(room.bars[0][3], [0, 0, 1], 0.03);
  assert.ok(room.lamps[0][2] > 0.4 && room.lamps[0][0] < 0.02);
  for (let i = 0; i < 600; i++) room.step(1 / 60, 0);
  assert.ok(Math.max(...room.lamps.flat(), ...room.bars.flat(2)) < 0.01);
  room.see(null);
  let moves = true;
  for (let i = 0; i < 900 && moves; i++) moves = room.step(1 / 60, 1);
  assert.equal(moves, false, 'it comes to rest');
  assert.ok(room.lamps[0][0] > room.lamps[0][2] && luminance(room.lamps[0]) < 0.15);
});

test('a lamp gets a new colour at most once a second', () => {
  const room = makeRoom(),
    red = plain(255, 0, 0),
    blue = plain(0, 0, 255);
  room.see(red, W, H, 0);
  room.see(blue, W, H, 900);
  for (let i = 0; i < 600; i++) room.step(1 / 60, 1);
  assert.ok(room.lamps[0][0] > 0.4 && room.lamps[0][2] < 0.02, 'still the red');
  room.see(blue, W, H, 1000);
  for (let i = 0; i < 900; i++) room.step(1 / 60, 1);
  assert.ok(room.lamps[0][2] > 0.4 && room.lamps[0][0] < 0.02);
});

test('good night: the bars go first, then one lamp after another, and it stays dark until it’s lit again', () => {
  const { room } = run(8, () => plain(255, 120, 0)),
    out = [],
    before = Math.min(...room.lamps.map(luminance)),
    all = () => [room.bars.flat(), ...[2, 0, 1].map((i) => [room.lamps[i]])];
  assert.ok(before > 0.1);
  room.night(true);
  for (let i = 0; i < 40 * 60; i++) {
    if (i === 600) room.night(true);
    room.step(1 / 60, 1);
    all().forEach((lights, n) => {
      if (out[n] === undefined && Math.max(...lights.map(luminance)) < 0.005) out[n] = i / 60;
    });
  }
  assert.equal(out.length, 4);
  for (let n = 1; n < 4; n++) assert.ok(out[n] - out[n - 1] > 3, `one after another: ${out}`);
  assert.ok(out[3] < NIGHT + 6, `${out}`);
  assert.equal(room.step(1 / 60, 1), false, 'and then it rests');
  room.see(plain(0, 0, 255), W, H, 1e6);
  for (let i = 0; i < 300; i++) room.step(1 / 60, 1);
  assert.ok(Math.max(...room.lamps.map(luminance)) < 0.001, 'new art doesn’t wake it');
  room.night(false);
  for (let i = 0; i < 600; i++) room.step(1 / 60, 1);
  assert.ok(room.lamps[0][2] > 0.3);
});

test('the card takes video and a brightness, gives nothing out, and keeps its slider', () => {
  const { in: ins, out } = portsOf({ app: 'lights' });
  assert.deepEqual(
    ins.map((x) => [x.name, x.type, x.single]),
    [
      ['video', 'video', true],
      ['level', 'number', true],
      ['night', 'trigger', undefined],
    ],
  );
  assert.deepEqual(out, []);
  const [p] = migrate({
    v: 28,
    camera: { x: 0, y: 0, scale: 1 },
    panes: [{ id: 'l', app: 'lights', x: 0, y: 0, w: 360, h: 288, value: 0.3 }],
    deck: ['l'],
    cables: [],
  }).panes;
  assert.equal(p.value, 0.3);
});

test('a page from before the Lights card doesn’t take its brightness away, and one that knows it can change it', () => {
  const card = (value) => ({
      id: 'c-l',
      app: 'lights',
      x: 0,
      y: 0,
      w: 300,
      h: 240,
      ...(value === undefined ? {} : { value }),
    }),
    sent = (v, value) =>
      migrate(keepLook({ v, panes: [card(value)] }, migrate({ v: 34, panes: [card(0.3)] }))).panes[0].value;
  assert.equal(sent(33), 0.3);
  assert.equal(sent(34, 0.8), 0.8);
});
