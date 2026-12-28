import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeHearing, makeEar, height, knobName } from '../../desk/sound/midi.js';
import { madePorts, refusal, isLive, portsOf } from '../../desk/cords/patch.js';
import { migrate } from '../../src/boards/desk.js';

const kinds = (list) => list.map((e) => [e.kind, e.channel, e.note]);

test('an ordinary keyboard: keys, a wheel, knobs, and bend for every note', () => {
  const hear = makeHearing();
  assert.deepEqual(hear([0x90, 60, 127]), [
    { kind: 'down', channel: 1, note: 60, value: 1, bend: 0, slide: null, raw: [0x90, 60, 127] },
  ]);
  assert.deepEqual(kinds(hear([0x90, 60, 0])), [['up', 1, 60]]);
  assert.equal(hear([0xe0, 127, 127])[0].value, 1);
  assert.equal(hear([0xe0, 0, 0])[0].value, -1);
  assert.equal(hear([0xe0, 0, 64])[0].value, 0);
  assert.equal(hear([0xe0, 0, 64])[0].note, null);
  assert.deepEqual([hear([0xb0, 74, 127])[0].kind, hear([0xb0, 74, 127])[0].knob], ['knob', 74]);
  assert.deepEqual(kinds(hear([0xa0, 60, 9])), [['press', 1, 60]]);
  assert.deepEqual(kinds(hear([0xd0, 9])), [['press', 1, null]]);
  hear([0x90, 60, 1]);
  hear([0x90, 64, 1]);
  assert.deepEqual(kinds(hear([0xb0, 123, 0])), [
    ['up', 1, 60],
    ['up', 1, 64],
  ]);
  assert.equal(hear([0xf8])[0].kind, 'other');
  assert.deepEqual(hear([0xfe]), []);
  assert.deepEqual(hear(undefined), []);
});
test('an MPE keyboard: each note keeps its own bend, press and slide', () => {
  const hear = makeHearing();
  for (const m of [
    [0xb0, 101, 0],
    [0xb0, 100, 6],
    [0xb0, 6, 15],
  ])
    assert.equal(hear(m)[0].kind, 'other');
  assert.deepEqual(hear([0xe1, 0, 96]), []);
  hear([0xb1, 74, 127]); // before its note: what the note starts with
  const [down] = hear([0x91, 60, 100]);
  assert.ok(down.bend > 0.4);
  assert.equal(down.slide, 1);
  hear([0x92, 64, 100]);
  assert.deepEqual(kinds([...hear([0xe1, 0, 64]), ...hear([0xd2, 5]), ...hear([0xb2, 74, 5])]), [
    ['bend', 2, 60],
    ['press', 3, 64],
    ['slide', 3, 64],
  ]);
  assert.deepEqual(kinds(hear([0xe0, 0, 64])), [['bend', 1, null]]); // the whole keyboard
  hear([0x9f, 70, 1]);
  assert.deepEqual(kinds(hear([0xef, 0, 70])), [['bend', 16, 70]]);
});
test('letting go of a device brings up the keys that were down, once', () => {
  const hear = makeHearing();
  hear([0x90, 60, 9]);
  hear([0x91, 61, 9]);
  assert.deepEqual(kinds(hear.release()), [
    ['up', 1, 60],
    ['up', 2, 61],
  ]);
  assert.deepEqual(hear.release(), []);
});
const plays = (list) => {
  const hear = makeHearing(),
    out = [];
  for (const m of list) out.push(...hear(m));
  return { hear, out };
};
test('MPE is noticed without being told, and what was bent before is put right', () => {
  const ear = makeEar(),
    { hear, out } = plays([
      [0xe4, 0, 64],
      [0x94, 60, 90],
      [0xe4, 0, 96],
      [0x84, 60, 0],
      [0xe5, 0, 64],
      [0x95, 62, 90],
    ]);
  for (const e of out) ear.take({ ...e, device: 'x' });
  assert.equal(ear.read('bend'), 0.5);
  assert.equal(hear([0xe5, 0, 64])[0].note, 62);
});
test('three notes on three channels are MPE too', () => {
  const { hear } = plays([
    [0x91, 60, 9],
    [0x92, 62, 9],
  ]);
  assert.equal(hear([0xe1, 0, 64])[0].note, null);
  hear([0x93, 64, 9]);
  assert.equal(hear([0xe1, 0, 64])[0].note, 60);
});
test('an ordinary keyboard with pads on another channel stays one', () => {
  const { hear } = plays([
    [0x91, 60, 9],
    [0x91, 64, 9],
    [0x99, 36, 9],
  ]);
  assert.deepEqual(kinds(hear([0xe1, 0, 96])), [['bend', 2, null]]);
  assert.equal(hear([0xb1, 74, 5])[0].kind, 'knob');
  const wrong = plays([
    [0xe1, 0, 96],
    [0x91, 60, 9],
    [0xd2, 1],
    [0x92, 62, 9],
  ]).hear; // taken for MPE…
  assert.equal(wrong([0xe1, 0, 96])[0].note, 60);
  assert.deepEqual(
    wrong([0x91, 64, 9]).map((e) => [e.kind, e.note]),
    [
      ['bend', 60],
      ['bend', null],
      ['down', 64],
    ],
  ); // …until a chord on one channel
  assert.equal(wrong([0xe1, 0, 96])[0].note, null);
});
test('a keyboard says what it is: the halves in either order, and each zone by itself', () => {
  const zone = (ch, n) => [
    [0xb0 + ch - 1, 100, 6],
    [0xb0 + ch - 1, 101, 0],
    [0xb0 + ch - 1, 6, n],
  ];
  const { hear } = plays([...zone(1, 14), ...zone(16, 0), [0x91, 60, 9]]);
  assert.equal(hear([0xe1, 0, 96])[0].note, 60);
  assert.deepEqual(kinds(hear([0xb0, 123, 0])), [['up', 2, 60]]); // everything off, said on the first channel, is for its notes
  const off = plays([...zone(1, 15), ...zone(1, 0), [0x91, 60, 9]]).hear;
  assert.equal(off([0xe1, 0, 96])[0].note, null);
  const other = plays([
    [0xb0, 101, 0],
    [0xb0, 100, 6],
    [0xb0, 99, 1],
    [0xb0, 98, 1],
    [0xb0, 6, 15],
    [0x91, 60, 9],
  ]).hear;
  assert.equal(other([0xe1, 0, 96])[0].note, null);
});
test('picking a sound is no knob, and a finer knob is one', () => {
  const hear = makeHearing();
  assert.deepEqual(
    [
      [0xb0, 0, 0],
      [0xb0, 32, 0],
    ].map((m) => hear(m)[0].kind),
    ['other', 'other'],
  );
  assert.equal(hear([0xb0, 39, 64])[0].knob, 39); // by itself, a knob like any other
  hear([0xb0, 7, 127]);
  const [fine] = hear([0xb0, 39, 127]);
  assert.deepEqual([fine.knob, fine.value], [7, 1]);
});
test('the numbers follow the last note', () => {
  const ear = makeEar(),
    hear = makeHearing(),
    say = (m, only) => {
      for (const e of hear(m)) ear.take({ ...e, device: 'x' }, only);
    };
  for (const p of ['knob', 'note', 'force', 'bend', 'slide']) assert.equal(ear.read(p), null);
  say([0x90, 60, 127]);
  say([0x90, 64, 64]);
  assert.equal(ear.read('force'), 64 / 127);
  assert.equal(ear.read('note'), height(64));
  assert.equal(ear.read('bend'), 0.5);
  say([0xd0, 127]);
  assert.equal(ear.read('force'), 1);
  say([0x80, 64, 0]);
  assert.equal(ear.read('note'), height(60));
  assert.equal(ear.read('force'), 1);
  say([0x80, 60, 0]);
  assert.equal(ear.read('force'), 0);
  assert.equal(ear.read('note'), height(60));
  say([0xe0, 127, 127]);
  assert.equal(ear.read('bend'), 1);
  say([0xb0, 1, 127], '1:1');
  say([0xb0, 2, 0], '1:1');
  assert.equal(ear.read('knob'), 1);
  assert.equal(knobName('1:1'), 'Mod wheel');
  assert.equal(knobName('1:20'), 'Knob 20');
});
test('custom cards take the events in, and give none out', () => {
  const ports = { in: madePorts([{ name: 'keys', type: 'midi' }], 'in').ports, out: [] };
  assert.match(madePorts([{ name: 'keys', type: 'midi' }], 'out').problem, /only takes in/);
  const layout = {
    panes: [
      { id: 'm', app: 'midi' },
      { id: 'c', app: 'made', ports },
    ],
    cables: [],
  };
  assert.equal(refusal(layout, { from: 'm', out: 'midi', to: 'c', in: 'keys' }), '');
  assert.notEqual(refusal(layout, { from: 'm', out: 'note', to: 'c', in: 'keys' }), '');
  assert.equal(isLive(portsOf(layout.panes[0]).out[0]), true);
});
test('a board keeps the knob a MIDI card follows, and only there', () => {
  const [a, b, c] = migrate({
    v: 8,
    panes: [
      { id: 'a', app: 'midi', knob: '1:74' },
      { id: 'b', app: 'midi', knob: '<b>' },
      { id: 'c', app: 'slider', knob: '1:74' },
    ],
  }).panes;
  assert.deepEqual([a.knob, b.knob, c.knob], ['1:74', undefined, undefined]);
});
