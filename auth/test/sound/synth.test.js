import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, VOICES, makeSynth, sampleOf } from '../../desk/sound/synth-dsp.js';
import {
  ENVELOPES,
  FIRST_PAD,
  KNOBS,
  SAMPLER,
  STARTER,
  bendDepth,
  bent,
  bowOf,
  envelopeName,
  heardFrom,
  isSynth,
  knobsOf,
  leadsTo,
  letsThrough,
  micReaches,
  ratioOf,
  seconds,
  soundRole,
  speakersFrom,
  stripOf,
  timeMarks,
  wiring,
} from '../../desk/sound/synth-rules.js';
import {
  FLOOR,
  TOP,
  acrossOf,
  decibels,
  hzAt,
  loudestOf,
  noteOf,
  outline,
  pitchText,
  spectrumOf,
} from '../../desk/sound/spectrum.js';
import { dragged, envelopePath, handles } from '../../desk/sound/envelope.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { rounded, socketsOf } from '../../desk/custom/made-sound.js';
import { DRUMS, moved } from '../../desk/sound/synth-rules.js';
import { drum } from '../../desk/sound/drums.js';
import { shapeAlong, soundOf, trimmed, wavOf } from '../../desk/sound/sample.js';

const RATE = 48_000;
const cord = (from, to, into = 'sound', out = 'sound') => ({ from, out, to, in: into });
const notes = (from, to) => cord(from, to, 'midi', 'midi');
const down = (note, more = {}) => ({ kind: 'down', channel: 1, note, value: 1, bend: 0, ...more }),
  up = (note, more = {}) => ({ kind: 'up', channel: 1, note, value: 0, ...more });
/** A board that sounds. play(seconds) answers its next samples. */
function board(panes, cables, on = ['v']) {
  const layout = { panes, cables },
    s = makeSynth(RATE);
  const wire = (l = layout) => {
    const w = wiring(l);
    s.wire({ ...w, cards: w.cards.map((c) => ({ ...c, knobs: knobsOf(l.panes.find((p) => p.id === c.id)) })) });
  };
  wire();
  s.listen(on);
  return {
    s,
    wire,
    layout,
    play(secs) {
      const out = [];
      for (let n = Math.ceil((secs * RATE) / BLOCK); n > 0; n--) out.push(...s.run());
      return out;
    },
  };
}
const loud = (x) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length);
/** How strong one frequency is in some samples. */
function at(x, f) {
  let a = 0,
    b = 0;
  for (let i = 0; i < x.length; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length),
      p = (2 * Math.PI * f * i) / RATE;
    a += x[i] * w * Math.cos(p);
    b += x[i] * w * Math.sin(p);
  }
  return (4 * Math.hypot(a, b)) / x.length;
}
const steepest = (x) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1])) : 0), 0);
const osc = (id, more = {}) => ({ id, app: 'osc', ...more }),
  V = { id: 'v', app: 'volume', knobs: { level: 1 } },
  K = { id: 'k', app: 'piano' };
const QUICK = { attack: 0, decay: 0.3, sustain: 1, release: 0.3 };

test('an oscillator alone drones on A, and nothing sounds until a Volume card is on', () => {
  const b = board([osc('o'), V], [cord('o', 'v')], []);
  assert.equal(loud(b.play(0.1)), 0);
  b.s.listen(['v']);
  const x = b.play(0.5);
  assert.ok(at(x, 220) > 0.3);
  assert.ok(at(x, 330) < 0.001);
});
test('a note plays at its pitch, bends, and ends without a click', () => {
  const b = board([K, osc('o'), V], [notes('k', 'o'), cord('o', 'v')]);
  assert.equal(loud(b.play(0.1)), 0, 'with keys plugged in it waits for one');
  b.s.hear('k', down(69));
  const x = b.play(0.5);
  assert.ok(at(x, 440) > 0.3);
  b.s.hear('k', { kind: 'bend', channel: 1, note: 69, value: 12 / 48 });
  b.play(0.1);
  assert.ok(at(b.play(0.3), 880) > 0.3, 'its own bend is 48 semitones');
  b.s.hear('k', { kind: 'bend', channel: 1, note: 69, value: 0 });
  b.s.hear('k', { kind: 'bend', channel: 1, note: null, value: 1 });
  b.play(0.1);
  assert.ok(at(b.play(0.3), 440 * 2 ** (2 / 12)) > 0.3, 'the wheel’s is 2');
  const most = steepest(b.play(0.1));
  b.s.hear('k', up(69));
  assert.ok(steepest(b.play(0.1)) <= most * 1.3);
  assert.equal(loud(b.play(0.1)), 0);
});
test('each finger bends its own note', () => {
  const b = board([K, osc('o'), V], [notes('k', 'o'), cord('o', 'v')]);
  b.s.hear('k', down(57, { channel: 2 }));
  b.s.hear('k', down(64, { channel: 3 }));
  b.s.hear('k', { kind: 'bend', channel: 3, note: 64, value: 3 / 48 });
  b.play(0.1);
  const x = b.play(0.5);
  assert.ok(at(x, 220) > 0.1, 'this one stays');
  assert.ok(at(x, 440 * 2 ** (-2 / 12)) > 0.1);
  assert.ok(at(x, 440 * 2 ** (-5 / 12)) < 0.02);
});
test('an envelope starts, holds and lets go of each note by itself, and a pedal holds them', () => {
  const b = board(
    [K, osc('o'), { id: 'e', app: 'env', knobs: { ...QUICK, release: 0.7 } }, V],
    [notes('k', 'o'), cord('o', 'e'), cord('e', 'v')],
  );
  b.s.hear('k', down(57));
  b.s.hear('k', down(69));
  b.play(0.2);
  b.s.hear('k', up(57));
  b.play(0.8);
  const x = b.play(0.3);
  assert.ok(at(x, 440) > 0.2);
  assert.ok(at(x, 220) < at(x, 440) / 10);
  assert.ok(at(x, 220) > 0, 'still ringing');
  b.s.hear('k', { kind: 'knob', channel: 1, note: null, knob: 64, value: 1 });
  b.s.hear('k', up(69));
  b.play(1);
  assert.ok(at(b.play(0.2), 440) > 0.2, 'the pedal holds it');
  b.s.hear('k', { kind: 'knob', channel: 1, note: null, knob: 64, value: 0 });
  b.play(3);
  assert.equal(loud(b.play(0.1)), 0);
  assert.equal(b.s.look().notes, 0, 'and its voice rests');
});
test('a trigger strikes an envelope with no notes', () => {
  const b = board(
    [osc('o'), { id: 'e', app: 'env', knobs: { attack: 0, decay: 0.3, sustain: 0, release: 0.2 } }, V],
    [cord('o', 'e'), cord('e', 'v')],
  );
  assert.equal(loud(b.play(0.1)), 0);
  b.s.strike('e');
  assert.ok(loud(b.play(0.02)) > 0.1);
  b.play(1);
  assert.equal(loud(b.play(0.1)), 0);
});
test('a filter takes away what is over its cutoff, as its card draws it, and an envelope sweeps it', () => {
  const saw = (tone, more = [], cords = []) =>
    board(
      [osc('o', { shape: 'saw' }), { id: 'f', app: 'tone', ...tone }, V, ...more],
      [cord('o', 'f'), cord('f', 'v'), ...cords],
    );
  const f = 30 * 600 ** 0.4,
    low = saw({ knobs: { cutoff: 0.4, peak: 0, sweep: 0 } }),
    open = saw({ knobs: { cutoff: 1, peak: 0, sweep: 0 } });
  low.play(0.1);
  open.play(0.1);
  const x = low.play(0.5),
    y = open.play(0.5);
  assert.ok(at(x, 2200) < at(y, 2200) / 15);
  assert.ok(Math.abs(at(x, 2200) / at(y, 2200) - letsThrough('low', 2200, f, 0)) < 0.02);
  const swept = saw(
    { knobs: { cutoff: 0.3, peak: 0, sweep: 1 } },
    [{ id: 'e', app: 'env', knobs: { ...QUICK, sustain: 1 } }, K],
    [notes('k', 'e'), cord('e', 'f', 'sweep')],
  );
  swept.play(0.1);
  const shut = at(swept.play(0.3), 2200);
  swept.s.hear('k', down(60));
  swept.play(0.1);
  assert.ok(at(swept.play(0.3), 2200) > shut * 20);
});
test('a slow wave gives vibrato, and a fast one gives new tones round the note', () => {
  const vib = board(
      [osc('l', { octave: 'slow', knobs: { tune: 0.8 } }), osc('o', { knobs: { bend: 0.16 } }), V],
      [cord('l', 'o', 'bend'), cord('o', 'v')],
    ),
    x = vib.play(1);
  assert.ok(at(x, 220) < 0.35 && at(x, 226) > 0.01);
  const fm = board(
      [osc('m', { octave: '1' }), osc('o', { knobs: { bend: 0.6 } }), V],
      [cord('m', 'o', 'bend'), cord('o', 'v')],
    ),
    y = fm.play(1);
  assert.ok(at(y, 660) > 0.02 && at(y, 1100) > 0.005, 'at the note plus once and twice the other’s');
  assert.ok(at(y, 500) < 0.001);
  assert.ok(bendDepth(1) === 8);
});
test('high saws don’t whistle', () => {
  const b = board([K, osc('o', { shape: 'saw' }), V], [notes('k', 'o'), cord('o', 'v')]);
  b.s.hear('k', down(96));
  b.play(0.05);
  const x = b.play(0.5),
    f = 440 * 2 ** (27 / 12),
    folded = RATE - 20 * f; // where the 20th overtone would fold back to, well within hearing
  assert.ok(at(x, folded) < at(x, f) / 300, `${at(x, folded)} ${at(x, f)}`);
  for (const s of ['sine', 'triangle', 'saw', 'square'])
    for (let t = 0; t < 1; t += 0.01) assert.ok(Math.abs(sampleOf(s, t, 0.01)) <= 1.01, s);
});
test('more keys than voices, everything at once, never too loud and never broken', () => {
  const b = board(
    [
      K,
      osc('m', { octave: '2', knobs: { bend: 1 } }),
      osc('o', { shape: 'square', knobs: { bend: 1 } }),
      { id: 'f', app: 'tone', knobs: { cutoff: 0.9, peak: 1, sweep: 1 } },
      { id: 'e', app: 'env', knobs: QUICK },
      V,
    ],
    [
      notes('k', 'm'),
      notes('k', 'o'),
      cord('m', 'o', 'bend'),
      cord('o', 'f'),
      cord('m', 'f', 'sweep'),
      cord('f', 'e'),
      cord('e', 'v'),
    ],
  );
  for (let n = 30; n < 30 + 2 * VOICES; n++) {
    b.s.hear('k', down(n));
    b.play(0.02);
  }
  const x = b.play(0.5);
  assert.ok(x.every((s) => Number.isFinite(s) && Math.abs(s) <= 1));
  assert.equal(b.s.look().notes, VOICES);
  for (let n = 30; n < 30 + 2 * VOICES; n++) b.s.hear('k', up(n));
  b.play(2);
  assert.equal(b.s.look().notes, 0, 'none is left hanging');
});
test('a slider moves a knob smoothly, and pulling the keys out ends their notes', () => {
  const b = board([K, osc('o'), V], [notes('k', 'o'), cord('o', 'v')]);
  b.s.hear('k', down(57));
  b.play(0.2);
  const most = steepest(b.play(0.1));
  b.s.turn('v', 'level', 0);
  assert.ok(steepest(b.play(0.1)) < most * 1.3);
  assert.ok(loud(b.play(0.1)) < 1e-6);
  b.s.turn('v', 'level', 1);
  b.wire({ panes: b.layout.panes, cables: [cord('o', 'v')] });
  b.play(0.1);
  assert.equal(b.s.look().notes, 0);
  assert.ok(at(b.play(0.3), 220) > 0.3, 'it drones again');
});
test('sound from a Mic goes through', () => {
  const s = makeSynth(RATE),
    w = wiring({ panes: [{ id: 'mic', app: 'mic' }, V], cables: [cord('mic', 'v')] });
  assert.deepEqual(w.outside, ['mic']);
  s.wire(w);
  s.listen(['v']);
  assert.ok(loud([...s.run([new Float32Array(BLOCK).fill(0.5)])]) > 0.05);
  assert.equal(loud([...s.run([])]), 0);
});
test('the flow is in order, a stored loop ends, and a Piano knows the Volume cards it reaches', () => {
  const l = {
    panes: [V, osc('b'), osc('a'), K],
    cables: [cord('a', 'b', 'bend'), cord('b', 'v'), cord('b', 'a', 'bend'), notes('k', 'a')],
  };
  assert.equal(wiring(l).cards.length, 3);
  assert.equal(wiring(l).cards.at(-1).id, 'v');
  assert.deepEqual(leadsTo(l, 'k', 'volume'), ['v']);
});
test('the synth to start from is a board Hetu takes: every cord fits, no card lies on another, and it plays', () => {
  const l = migrate(STARTER);
  assert.deepEqual(
    l.panes.map((p) => p.knobs),
    STARTER.panes.map((p) => p.knobs),
  );
  assert.equal(l.cables.length, STARTER.cables.length);
  const so = { panes: l.panes, cables: [] };
  for (const c of STARTER.cables) {
    assert.equal(refusal(so, c), '', JSON.stringify(c));
    so.cables.push(c);
  }
  for (const a of l.panes)
    for (const b of l.panes)
      if (a !== b)
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} ${b.id}`);
  const b = board(l.panes, l.cables, ['volume']);
  b.s.hear('keys', down(57));
  assert.ok(loud(b.play(0.3)) > 0.03);
});
test('settings are kept with the board, only those a card has, and a page from before them loses none', () => {
  const p = migrate({
    panes: [
      osc('o', { shape: 'saw', octave: 'slow', knobs: { tune: 3, x: 1 }, mode: 'high' }),
      { id: 'f', app: 'tone', mode: 'band', octave: '1' },
      { id: 's', app: 'slider', knobs: { tune: 1 } },
    ],
  }).panes;
  assert.deepEqual([p[0].shape, p[0].octave, p[0].knobs, p[0].mode], ['saw', 'slow', { tune: 1 }, undefined]);
  assert.deepEqual([p[1].mode, p[1].octave, p[2].knobs], ['band', undefined, undefined]);
  const old = { v: 25, panes: [{ id: 'o', app: 'osc' }], cables: [] };
  {
    const o = migrate(keepLook(old, { panes: [p[0]] })).panes[0];
    assert.deepEqual([o.octave, o.shape], ['slow', 'saw']);
  }
  assert.equal(migrate(keepLook({ ...old, v: LAYOUT_VERSION }, { panes: [p[0]] })).panes[0].octave, undefined);
  for (const app of ['osc', 'env', 'tone', 'scope', 'spectrum', 'volume', 'sample']) {
    assert.ok(isSynth({ app }));
    assert.equal(portsOf({ app }).out[0].type, 'sound');
  }
});
test('a spectrum finds each pitch where it is and as strong as it is, low notes apart too', () => {
  const n = 8192,
    step = RATE / n,
    wave = (...tones) =>
      Float32Array.from({ length: n }, (_, i) =>
        tones.reduce((s, [f, a]) => s + a * Math.sin((2 * Math.PI * f * i) / RATE), 0),
      );
  for (const f of [55, 110, 261.63, 440, 3000, 12_000]) {
    const l = loudestOf(spectrumOf(wave([f, 0.5])), step);
    assert.ok(Math.abs(1200 * Math.log2(l.hz / f)) < 10, `${f}: ${l.hz}`);
    assert.ok(Math.abs(decibels(l.strength) + 6) < 1.6, `${f}: ${l.strength}`);
  }
  const s = spectrumOf(wave([110, 0.5], [146.8, 0.5])),
    dip = Math.min(...s.slice(19, 25));
  assert.ok(dip < 0.05, 'two low notes, five steps apart');
  assert.equal(loudestOf(spectrumOf(new Float32Array(n)), step), null);
  assert.ok(
    Math.abs(loudestOf(spectrumOf(wave([8, 0.9], [700, 0.1])), step).hz - 700) < 2,
    'not a rumble too low to hear',
  );
  const two = spectrumOf(wave([200, 0.5], [400, 0.52]));
  assert.ok(Math.abs(loudestOf(two, step).hz - 400) < 2);
  assert.ok(Math.abs(loudestOf(two, step, { hz: 200 }).hz - 200) < 2, 'it stays with the one it named');
  const line = outline(spectrumOf(wave([1000, 1])), step, 300),
    top = line.indexOf(Math.max(...line));
  assert.ok(Math.abs(top / 300 - acrossOf(1000)) < 0.01);
  assert.ok(Math.abs(line[top] - -FLOOR / (TOP - FLOOR)) < 0.03);
  assert.ok(line.every((y) => y >= 0 && y <= 1));
  assert.ok(Math.abs(acrossOf(hzAt(0.3)) - 0.3) < 1e-9);
  assert.deepEqual([440, 261.63, 27.5, 466.2].map(noteOf), ['A4', 'C4', 'A0', 'A♯4']);
  assert.deepEqual([55, 440, 2500].map(pitchText), ['55.0 Hz', '440 Hz', '2.50 kHz']);
});
test('a Spectrum card sees a saw and all its overtones, and passes the sound on as it came', () => {
  const b = board([osc('o', { shape: 'saw' }), { id: 's', app: 'spectrum' }, V], [cord('o', 's'), cord('s', 'v')]),
    x = b.play(0.3);
  assert.ok(at(x, 220) > 0.2);
  const [, got] = b.s.look().seen.find(([id]) => id === 's'),
    s = spectrumOf(got),
    i = (f) => Math.round((f * got.length) / RATE),
    near = (f) => Math.max(...s.slice(i(f) - 1, i(f) + 2));
  for (const k of [2, 3, 4])
    assert.ok(Math.abs(near(220) / near(220 * k) - k) < 0.35 * k, `${k}: ${near(220) / near(220 * k)}`);
  assert.ok(near(330) < 0.01);
});
test('a Mic is found through the cards before a Spectrum, and a synth alone has none', () => {
  const l = {
    panes: [
      { id: 'mic', app: 'mic' },
      { id: 'f', app: 'tone' },
      { id: 's', app: 'spectrum' },
      osc('o'),
      { id: 't', app: 'spectrum' },
    ],
    cables: [cord('mic', 'f'), cord('f', 's'), cord('o', 't')],
  };
  assert.deepEqual(heardFrom(l, 's'), ['mic']);
  assert.deepEqual(heardFrom(l, 't'), []);
});
test('an envelope goes the way its card draws it, bent or straight, and can be bent while it runs', () => {
  const k = (s) => Math.log(s / 0.003) / Math.log(8 / 0.003),
    close = (x, y, what) => assert.ok(Math.abs(x - y) < 0.01, `${what}: ${x}, not ${y}`);
  for (const bow of [0, 0.3, 0.5, 0.75, 1]) {
    // With no sound plugged in it gives its own shape, which a Scope sees.
    const knobs = {
      attack: k(0.4),
      decay: k(0.4),
      sustain: 0.4,
      release: k(0.4),
      attackBend: bow,
      decayBend: bow,
      releaseBend: bow,
    };
    const b = board(
      [K, { id: 'e', app: 'env', knobs }, { id: 's', app: 'scope' }],
      [notes('k', 'e'), cord('e', 's')],
      ['s'],
    );
    const level = () => {
      const [, got] = b.s.look().seen.find(([id]) => id === 's');
      return got.at(-1);
    };
    b.s.hear('k', down(60));
    b.play(0.1);
    close(level(), bent(0.25, bow), `attack ${bow}`);
    b.play(0.1);
    close(level(), bent(0.5, bow), `attack ${bow}`);
    b.play(0.3);
    close(level(), 1 - 0.6 * bent(0.25, bow), `decay ${bow}`);
    b.play(0.4);
    close(level(), 0.4, 'held');
    b.s.turn('e', 'sustain', 0.7);
    b.play(0.1);
    close(level(), 0.7, 'the level it holds moves');
    b.s.hear('k', up(60));
    b.play(0.2);
    close(level(), 0.7 * (1 - bent(0.5, bow)), `release ${bow}`);
    b.s.turn('e', 'releaseBend', 1 - bow);
    b.play(0.5);
    assert.equal(level(), 0);
  }
});
test('a triggered envelope ends, also with its sustain a hair under the top', () => {
  for (const sustain of [1, 1 - 1e-16, 1 - 1e-9, 0.99])
    for (const decayBend of [0, 0.2, 0.5, 0.75, 1]) {
      const b = board(
        [osc('o'), { id: 'e', app: 'env', knobs: { attack: 0, decay: 0.3, sustain, release: 0.2, decayBend } }, V],
        [cord('o', 'e'), cord('e', 'v')],
      );
      b.s.strike('e');
      assert.ok(loud(b.play(0.02)) > 0.1);
      b.play(1);
      assert.equal(loud(b.play(0.1)), 0, `${sustain} ${decayBend}`);
    }
});
test('dragging a handle of an envelope puts it where the finger is', () => {
  const k = { ...KNOBS.env, attack: 0.4 };
  for (const [which, [x, y]] of Object.entries(handles(k))) {
    const to = { ...k, ...dragged(k, which, [x + 0.01, y - 0.03]) },
      [a, b] = handles(to)[which];
    if (which.endsWith('Bend')) assert.ok(Math.abs(b - (y - 0.03)) < 1e-6 && a === x, which);
    else assert.ok(Math.abs(a - (x + 0.01)) < 1e-6, which);
  }
  assert.deepEqual(dragged(k, 'decay', [0, -3]), { decay: 0, sustain: 0 });
  assert.deepEqual(dragged(k, 'sustain', [0.6, 2]), { sustain: 1 });
  assert.deepEqual(dragged(k, 'release', [9, 0]), { release: 1 });
  assert.equal(handles({ ...k, sustain: 1 }).decayBend, undefined);
  assert.deepEqual(dragged({ ...k, sustain: 1 }, 'decayBend', [0.3, 0.5]), {});
  for (const h of [0.1, 0.5, 0.9]) assert.ok(Math.abs(bent(0.5, bowOf(h)) - h) < 1e-9);
  assert.doesNotMatch(envelopePath({ ...k, attack: 0, sustain: 0 }), /NaN/);
  for (const [name, knobs] of Object.entries(ENVELOPES)) {
    assert.equal(envelopeName(knobs), name);
    assert.deepEqual(Object.keys(knobs), Object.keys(KNOBS.env));
    assert.ok(Object.values(knobs).every((x) => x >= 0 && x <= 1));
  }
  assert.equal(envelopeName(k), '');
  assert.ok(Math.abs(seconds(ENVELOPES.Strings.attack) - 0.35) < 0.005);
});
test('a page from before the bends doesn’t lose them', () => {
  const p = { id: 'e', app: 'env', x: 0, y: 0, w: 336, h: 264, knobs: { attack: 0.2, releaseBend: 0.3 } },
    kept = (v, knobs) => migrate(keepLook({ v, panes: [{ ...p, knobs }] }, { panes: [p] })).panes[0].knobs;
  assert.deepEqual(kept(28, { attack: 0.6 }), { attack: 0.6, releaseBend: 0.3 });
  assert.deepEqual(kept(29, undefined), { releaseBend: 0.3 });
  assert.deepEqual(kept(LAYOUT_VERSION, { attack: 0.6 }), { attack: 0.6 });
});

// ---------- the sampler ----------
const tone = (f, secs, rate = RATE) =>
  Float32Array.from({ length: Math.round(secs * rate) }, (_, i) => 0.8 * Math.sin((2 * Math.PI * f * i) / rate));
const P = { id: 'p', app: 'pads' },
  hit = (n, more = {}) => down(FIRST_PAD - 1 + n, { device: 'Pads', ...more }),
  off = (n) => up(FIRST_PAD - 1 + n, { device: 'Pads' });
/** One Sample card with a sound, between pads or keys and a Volume card. */
function sampler(sound, its = {}, rate = RATE, from = P) {
  const b = board([from, { id: 's', app: 'sample', ...its }, V], [notes(from.id, 's'), cord('s', 'v')]);
  b.s.load('s', sound, rate);
  return b;
}
test('a pad plays its own sample at its own pitch, to the end, and no other pad does', () => {
  const b = sampler(tone(440, 0.5), { pad: 3 });
  b.s.hear('p', hit(1));
  assert.equal(loud(b.play(0.1)), 0);
  b.s.hear('p', off(1));
  b.s.hear('p', hit(3));
  b.play(0.01);
  b.s.hear('p', off(3));
  assert.ok(at(b.play(0.4), 440) > 0.2, 'let go, it plays on');
  b.play(0.12);
  assert.equal(loud(b.play(0.1)), 0);
  assert.equal(b.s.look().notes, 0, 'and its voice rests');
});
test('every key plays it higher or lower, middle C and the first pad as it is, whatever its rate and however it bends', () => {
  const K2 = { id: 'p', app: 'piano' };
  for (const [e, f] of [
    [down(60), 440],
    [down(72), 880],
    [down(53), 440 * 2 ** (-7 / 12)],
    [hit(1), 440],
    [hit(13), 880],
  ]) {
    const b = sampler(tone(440, 2), {}, RATE, K2);
    b.s.hear('p', e);
    b.play(0.05);
    assert.ok(at(b.play(0.4), f) > 0.2, `${e.note} ${f}`);
  }
  const slow = sampler(tone(440, 1, 22_050), {}, 22_050, K2);
  slow.s.hear('p', down(60));
  slow.play(0.05);
  assert.ok(at(slow.play(0.4), 440) > 0.2);
  const b = sampler(tone(440, 2), { knobs: { tune: 1 } }, RATE, K2);
  b.s.hear('p', down(60, { bend: -5 / 48 }));
  b.play(0.1);
  assert.ok(at(b.play(0.4), 440 * 2 ** (7 / 12)) > 0.2);
  assert.deepEqual([moved(60, 'Piano'), moved(36, 'Pads')], [0, 0]);
});
test('held, it ends as the key is let go; over and over, it goes round until then; neither with a click', () => {
  const b = sampler(tone(220, 2), { pad: 1, mode: 'held' });
  b.s.hear('p', hit(1));
  b.play(0.1);
  const most = steepest(b.play(0.2));
  b.s.hear('p', off(1));
  assert.ok(steepest(b.play(0.05)) < most * 1.3);
  assert.equal(loud(b.play(0.05)), 0);
  const l = sampler(tone(220, 0.313), { pad: 1, mode: 'loop' });
  l.s.hear('p', hit(1));
  l.play(0.05);
  const x = l.play(1.5);
  assert.ok(at(x, 220) > 0.1);
  assert.ok(steepest(x) < 0.08, `${steepest(x)}`);
  l.s.hear('p', off(1));
  l.play(0.05);
  assert.equal(loud(l.play(0.1)), 0);
});
test('start and end pick a part, and struck again it starts over without a click', () => {
  const two = Float32Array.from([...tone(300, 0.5), ...tone(1200, 0.5)]),
    b = sampler(two, { pad: 1, knobs: { start: 0.5, end: 0.8 } });
  b.s.hear('p', hit(1));
  b.play(0.01);
  const x = b.play(0.28);
  assert.ok(at(x, 1200) > 0.2);
  assert.ok(at(x, 300) < 0.01);
  b.play(0.05);
  assert.equal(loud(b.play(0.1)), 0);
  const r = sampler(tone(220, 1), { pad: 1 });
  r.s.hear('p', hit(1));
  r.play(0.0511);
  const most = steepest(r.play(0.05));
  r.s.hear('p', hit(1));
  assert.ok(steepest(r.play(0.02)) < most * 3);
  for (const knobs of [
    { start: 1, end: 0 },
    { start: 1, end: 1 },
  ])
    for (const mode of ['loop', 'once']) {
      const e = sampler(tone(220, 0.1), { pad: 1, mode, knobs });
      e.s.hear('p', hit(1));
      assert.ok(e.play(0.2).every(Number.isFinite));
    }
});
test('how hard a pad is hit counts once, through an envelope too, and a trigger plays it with no note', () => {
  const level = (value, env) => {
    const b = board(
      [P, { id: 's', app: 'sample' }, { id: 'e', app: 'env', knobs: QUICK }, V],
      env ? [notes('p', 's'), cord('s', 'e'), cord('e', 'v')] : [notes('p', 's'), cord('s', 'v')],
    );
    b.s.load('s', tone(440, 1), RATE);
    b.s.hear('p', hit(1, { value }));
    b.play(0.05);
    return loud(b.play(0.2));
  };
  assert.ok(level(0.2, false) < level(1, false) * 0.6);
  assert.ok(Math.abs(level(0.2, true) / level(0.2, false) - 1) < 0.05);
  const b = sampler(tone(440, 0.3), { pad: 9 });
  b.s.strike('s');
  assert.ok(at(b.play(0.2), 440) > 0.2);
  b.play(0.15);
  assert.equal(loud(b.play(0.1)), 0);
  const l = sampler(tone(440, 0.3), { mode: 'loop' });
  l.s.strike('s');
  l.play(1);
  assert.ok(loud(l.play(0.1)) > 0.05);
  assert.equal(l.s.look().places[0][2], 1);
  l.s.strike('s');
  l.play(0.05);
  assert.equal(loud(l.play(0.1)), 0, 'a loop is turned off by the next one');
});
test('many pads at once, a sound taken away while it plays, and nothing breaks', () => {
  const b = sampler(tone(440, 1), {});
  for (let n = 1; n <= 16; n++) b.s.hear('p', hit(n));
  assert.ok(b.play(0.2).every((s) => Number.isFinite(s) && Math.abs(s) <= 1));
  b.s.load('s', null, 0);
  b.play(0.05);
  assert.equal(loud(b.play(0.1)), 0);
  assert.deepEqual(b.s.look().places, []);
});
test('it records what is plugged in and lets none of it through', () => {
  const b = board([osc('o'), { id: 's', app: 'sample' }, V], [cord('o', 's'), cord('s', 'v')]);
  b.s.record('s', true);
  assert.equal(loud(b.play(0.2)), 0);
  const got = b.s.look().taken;
  assert.equal(got[0][0], 's');
  assert.ok(Math.abs(got[0][1].length - 0.2 * RATE) <= BLOCK);
  assert.ok(at([...got[0][1]], 220) > 0.5);
  b.play(0.1);
  assert.ok(Math.abs(b.s.look().taken[0][1].length - 0.1 * RATE) <= BLOCK, 'only what is new');
  b.s.record('s', false);
  b.play(0.1);
  assert.deepEqual(b.s.look().taken, []);
});
test('a recording is cut to where it sounds and made louder, and its file says what it holds', () => {
  const quiet = Float32Array.from([
      ...new Float32Array(RATE),
      ...tone(440, 0.5).map((s) => s / 4),
      ...new Float32Array(RATE),
    ]),
    x = trimmed(quiet, RATE);
  assert.ok(x.length > 0.5 * RATE && x.length < 0.57 * RATE, `${x.length / RATE}`);
  assert.ok(Math.abs(Math.max(...x) - 0.9) < 0.01);
  assert.equal(trimmed(new Float32Array(1000), RATE), null);
  const v = new DataView(wavOf(x, RATE));
  assert.equal(v.getUint32(24, true), RATE);
  assert.equal(v.byteLength, 44 + 2 * x.length);
  assert.ok(Math.abs(v.getInt16(44 + 2 * 1000, true) / 32767 - x[1000]) < 1e-4);
  const back = soundOf(wavOf(x, 44_100));
  assert.equal(back.rate, 44_100);
  assert.equal(back.samples.length, x.length);
  assert.ok(back.samples.every((s, i) => Math.abs(s - x[i]) < 1e-4));
  assert.equal(soundOf(wavOf(new Float32Array(3 * 8000), 8000), 2).samples.length, 16_000, 'no more than the longest');
  const lies = wavOf(new Float32Array(100), RATE);
  new DataView(lies).setUint32(40, 4_000_000_000, true);
  assert.equal(soundOf(lies).samples.length, 100, 'and no more than is there');
  const stereo = wavOf(new Float32Array(100), RATE);
  new DataView(stereo).setUint16(22, 8, true);
  for (const no of [stereo, new ArrayBuffer(10), new TextEncoder().encode('fLaC'.padEnd(200, 'x')).buffer])
    assert.equal(soundOf(no), null);
  assert.deepEqual([...shapeAlong(Float32Array.of(0, -0.5, 0.25, 0), 2)], [0.5, 0.25]);
});
test('the drums are the same each time, end in silence, and are not each other', () => {
  const high = (x) => {
    const s = spectrumOf(Float32Array.from({ length: 4096 }, (_, i) => x[i] || 0));
    let a = 0,
      b = 0;
    s.forEach((v, i) => {
      a += v * v * i;
      b += v * v;
    });
    return ((a / b) * RATE) / 4096;
  };
  const all = Object.keys(DRUMS).map((k) => {
    const x = drum(k, RATE);
    assert.deepEqual(x, drum(k, RATE));
    assert.ok(Math.abs(x.reduce((m, s) => Math.max(m, Math.abs(s)), 0) - 0.9) < 0.01, k);
    assert.ok(Math.abs(x.at(-1)) < 0.01, k);
    return high(x);
  });
  assert.ok(all[0] < 200 && all[1] > 500 && all[2] > 5000 && all[3] > 1000, String(all));
});
test('the sampler to start from is a board Hetu takes, and each drum has its pad', () => {
  const l = migrate(SAMPLER);
  assert.deepEqual(
    l.panes.map((p) => [p.shape, p.pad, p.title]),
    SAMPLER.panes.map((p) => [p.shape, p.pad, p.title]),
  );
  const so = { panes: l.panes, cables: [] };
  for (const c of SAMPLER.cables) {
    assert.equal(refusal(so, c), '', JSON.stringify(c));
    so.cables.push(c);
  }
  for (const a of l.panes)
    for (const b of l.panes)
      if (a !== b)
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} ${b.id}`);
  const b = board(l.panes, l.cables, ['volume']);
  for (const p of l.panes) if (p.shape) b.s.load(p.id, drum(p.shape, RATE), RATE);
  for (let n = 1; n <= 4; n++) {
    b.s.hear('pads', hit(n));
    assert.ok(loud(b.play(0.05)) > 0.01, `pad ${n}`);
    b.play(0.6);
  }
});
test('a Sample card keeps its sound and settings, and a page from before it loses none', () => {
  const p = migrate({
    panes: [
      {
        id: 's',
        app: 'sample',
        piece: 'abcd1234',
        title: 'Rain.wav',
        pad: 7,
        mode: 'loop',
        knobs: { start: 0.2, x: 1 },
      },
      { id: 't', app: 'sample', pad: 17, mode: 'low', shape: 'saw' },
      { id: 'o', app: 'osc', pad: 3 },
    ],
  }).panes;
  const { piece, title, pad, mode, knobs } = p[0];
  assert.deepEqual(
    { piece, title, pad, mode, knobs },
    { piece: 'abcd1234', title: 'Rain.wav', pad: 7, mode: 'loop', knobs: { start: 0.2 } },
  );
  assert.deepEqual([p[1].pad, p[1].mode, p[1].shape, p[2].pad], [undefined, undefined, undefined, undefined]);
  const kept = migrate(keepLook({ v: 28, panes: [{ id: 's', app: 'sample' }], cables: [] }, { panes: [p[0]] }))
    .panes[0];
  assert.deepEqual([kept.piece, kept.pad, kept.mode], ['abcd1234', 7, 'loop']);
});
test('time lines are at round times, a few of them, and none falls off the end', () => {
  assert.deepEqual(
    timeMarks(0.35).map(([, text]) => text),
    ['0.1 s', '0.2 s', '0.3 s'],
  );
  assert.deepEqual(
    timeMarks(1024 / RATE).map(([, text]) => text),
    ['5 ms', '10 ms', '15 ms', '20 ms'],
  );
  for (const long of [0.003, 0.02, 0.3, 1, 1.01, 7, 59.9, 60]) {
    const m = timeMarks(long);
    assert.ok(m.length >= 1 && m.length <= 5, `${long}: ${m.length}`);
    assert.ok(m.every(([x]) => x > 0 && x < 0.97));
    assert.equal(new Set(m.map(([, text]) => text)).size, m.length, `${long}`);
  }
  assert.deepEqual(timeMarks(0), []);
});

// ---------- custom cards with a sound socket ----------
const S = [{ name: 'sound', type: 'sound' }],
  adc = (id = 'm') => ({ id, app: 'made', ports: { in: [], out: S } }),
  dac = (id = 'd') => ({ id, app: 'made', ports: { in: S, out: S } });
/** An ADC into a DAC, given a sine as loud as `db`. play(seconds) answers what comes out, left and right. */
function strips(settings = {}, more = {}) {
  const layout = { panes: [adc(), dac()], cables: [cord('m', 'd')] },
    s = makeSynth(RATE);
  s.wire(wiring(layout));
  s.listen(['m', 'd']);
  s.set('m', settings);
  s.set('d', more);
  let n = 0;
  return {
    s,
    play(secs, db = -12, hz = 1000, right = db) {
      const l = [],
        r = [],
        came = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      for (let k = Math.ceil((secs * RATE) / BLOCK); k > 0; k--) {
        for (let i = 0; i < BLOCK; i++, n++) {
          const w = Math.sin((2 * Math.PI * hz * n) / RATE);
          came[0][i] = w * ratioOf(db);
          came[1][i] = w * ratioOf(right);
        }
        s.run([came]);
        l.push(...s.sides()[0]);
        r.push(...s.sides()[1]);
      }
      return { l, r };
    },
  };
}
const top = (x) => 20 * Math.log10(x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)),
  near = (a, b, by = 0.3) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`),
  late = (x) => x.slice(x.length / 2);
test('which custom card is a microphone and which a loudspeaker goes by its sockets, and which one plays by the cords', () => {
  assert.deepEqual(
    [adc(), dac(), { app: 'made', ports: { in: [{ name: 'a', type: 'text' }], out: [] } }, { app: 'mic' }].map(
      soundRole,
    ),
    ['mic', 'through', '', ''],
  );
  const l = {
    panes: [adc(), { id: 'f', app: 'tone' }, dac(), dac('e'), osc('o')],
    cables: [cord('m', 'f'), cord('f', 'd'), cord('d', 'e')],
  };
  assert.deepEqual(speakersFrom(l, 'm'), ['e'], 'the last in line');
  assert.equal(micReaches(l, 'e'), true);
  assert.equal(micReaches({ ...l, cables: [cord('o', 'd')] }, 'd'), false);
  assert.equal(
    micReaches(
      {
        panes: [{ id: 'x', app: 'mic' }, { id: 'p', app: 'pd' }, dac()],
        cables: [cord('x', 'p', 'in1'), cord('x', 'd')],
      },
      'd',
    ),
    true,
  );
});
test('gain, mute, balance and sides do what they say, and the peaks are of what came in', () => {
  let b = strips();
  near(top(late(b.play(0.4).l)), -12);
  near(b.s.look().strips.find(([id]) => id === 'm')[1][0], -12);
  b = strips({ gain: 6 });
  near(top(late(b.play(0.4).l)), -6);
  near(b.s.look().strips.find(([id]) => id === 'm')[1][0], -12);
  b = strips({ mute: true });
  assert.ok(top(late(b.play(0.4).l)) < -90);
  b = strips({}, { balance: 1 });
  const x = b.play(0.4);
  assert.ok(top(late(x.l)) < -90);
  near(top(late(x.r)), -12);
  b = strips({ side: 'right' });
  near(top(late(b.play(0.4, -12, 1000, -30).l)), -30);
});
test('the gate shuts out what is quiet, and the low cut what is low', () => {
  const b = strips({ gate: -40 });
  near(top(late(b.play(0.4, -30).l)), -30);
  assert.ok(top(late(b.play(1.5, -50).l)) < -80);
  const c = strips({ lowCut: 120 });
  assert.ok(top(late(c.play(0.6, -12, 30).l)) < -22);
  near(top(late(c.play(0.6).l)), -12, 0.5);
});
test('nothing gets out over the ceiling, whatever a card’s code asks for', () => {
  const b = strips({ gain: 36 }, { gain: 36, ceiling: 40 }),
    x = top(b.play(0.5, 0).l);
  assert.ok(x <= -0.95 && x > -4, x);
  const c = strips({ gain: 24 }, { ceiling: -12 }),
    y = top(c.play(0.5, 0).l);
  assert.ok(y <= -11.9 && y > -15, y);
  assert.deepEqual(
    stripOf({ gain: 'loud', gate: NaN, lowCut: Infinity, balance: -9, ceiling: 3, mute: 1, side: 'up' }),
    { gain: 0, gate: null, lowCut: 0, balance: -1, ceiling: -1, mute: false, side: 'both' },
  );
  const d = strips();
  d.s.set('m', null);
  d.s.set('d', { gain: NaN });
  assert.ok(d.play(0.1).l.every(Number.isFinite));
});
test('a slider makes no click, and the test tone goes left and then right', () => {
  const b = strips();
  b.play(0.3);
  b.s.set('m', { gain: -60 });
  assert.ok(steepest(b.play(0.3).l) < 0.04);
  const c = strips({ mute: true });
  c.play(0.2);
  c.s.beep('d');
  const { l, r } = c.play(2),
    first = (x) => x.findIndex((v) => Math.abs(v) > 0.01);
  assert.ok(first(l) >= 0 && first(r) > first(l));
  assert.ok(top(l) < -18 && top(r) < -18);
});
test('a page from before sound sockets doesn’t take them off a custom card', () => {
  const old = {
    v: 52,
    camera: { x: 0, y: 0, scale: 1 },
    panes: [{ id: 'm', app: 'made', ports: { in: [], out: [] } }],
    cables: [],
  };
  assert.deepEqual(keepLook({ ...old, v: LAYOUT_VERSION, panes: [adc()] }, old).panes[0].ports.out, S);
});
test('a yes for a microphone is for the sockets a card has, and its code hears whole decibels', () => {
  const level = { name: 'level', type: 'number' },
    p = (i, o) => ({ ports: { in: i, out: o } });
  assert.equal(socketsOf(p([], [...S, level])), socketsOf(p([], [level, ...S])));
  for (const other of [p([], S), p(S, [...S, level]), p([], [...S, { name: 'level', type: 'text' }])])
    assert.notEqual(socketsOf(other), socketsOf(p([], [...S, level])));
  assert.deepEqual([-12.4, -0.2, -130, NaN, -Infinity].map(rounded), [-12, -0, -120, -120, -120]);
});
