// The rules of the synth cards: what each can be set to, what its settings mean, and what the board's cords make of them.
// No page and no sound in here, so tests and the server can run it. The sound is made in synth-dsp.js.
//
// Settings are kept with the board as numbers from 0 to 1 (knobs), like every slider in Hetu, so a number from a cord moves one.

/** Each card's settings, and where they start. */
export const KNOBS = {
  osc: { tune: 0.5, bend: 0.3 },
  env: { attack: 0.15, decay: 0.55, sustain: 0.6, release: 0.5, attackBend: 0.5, decayBend: 0.75, releaseBend: 0.8125 },
  tone: { cutoff: 0.6, peak: 0.2, sweep: 0.4 },
  scope: {},
  spectrum: {},
  volume: { level: 0.6 },
  sample: { start: 0, end: 1, tune: 0.5 },
};
/** The cards that sound goes through. A Piano and Pads, which only give notes, aren't. */
export const isSynth = (p) => Object.hasOwn(KNOBS, p?.app ?? '');
/**
 * What a custom card with a sound socket is (patch.js): 'mic', which only gives sound out and so takes it from a microphone; 'through', which plays
 * what comes in and passes it on; or '' for one without. Its sound is made here with the others: its code only says how, and never gets any of it.
 */
export function soundRole(p) {
  const has = (side) => p?.app === 'made' && !!p.ports?.[side]?.some((x) => x.type === 'sound');
  return has('in') ? 'through' : has('out') ? 'mic' : '';
}
/** Every card that sound goes through here. */
export const carries = (p) => isSynth(p) || !!soundRole(p);
/** What a custom card's code can set, each in its range (stripOf). Loudness in decibels, 0 being as loud as it can get. */
export const STRIP = { gain: 0, gate: null, lowCut: 0, balance: 0, ceiling: -1, mute: false, side: 'both' };
export const SILENT = -120,
  CEILING = -1,
  SIDES = ['both', 'left', 'right'];
export const ratioOf = (db) => (db <= SILENT ? 0 : 10 ** (db / 20)),
  decibelsOf = (x) => (x > 1e-6 ? 20 * Math.log10(x) : SILENT);
/** Settings made safe: from a card's code, so anything could be in there. What it doesn't say stays as it was. */
export function stripOf(now, was = STRIP) {
  const x = now && typeof now === 'object' ? now : {},
    num = (k, lo, hi) =>
      typeof x[k] === 'number' && Number.isFinite(x[k]) ? Math.max(lo, Math.min(hi, x[k])) : was[k];
  return {
    gain: num('gain', SILENT, 36),
    gate: x.gate === null ? null : num('gate', -90, 0),
    lowCut: x.lowCut === 0 ? 0 : num('lowCut', 20, 1000),
    balance: num('balance', -1, 1),
    ceiling: num('ceiling', -60, CEILING),
    mute: typeof x.mute === 'boolean' ? x.mute : was.mute,
    side: SIDES.includes(x.side) ? x.side : was.side,
  };
}
/** The microphone of such a card, among the sounds from outside. */
export const micOf = (id) => `${id} mic`,
  whoseMic = (from) => (from?.endsWith(' mic') ? from.slice(0, -4) : '');
/** How high an oscillator is, in octaves from the note it's given; or slow: too slow to hear, for moving something else. */
export const OCTAVES = ['slow', '-2', '-1', '0', '1', '2'];
export const MODES = { low: 'Low', band: 'Middle', high: 'High' }; // what a sound filter lets through
/** How a Sample card plays: once to its end, only while its pad or key is down, or round and round while it is. */
export const PLAYS = { once: 'Once', held: 'Held', loop: 'Loop' };
/** The sounds a Sample card can start from, made in code (drums.js), each with its name. */
export const DRUMS = { kick: 'Kick', snare: 'Snare', hat: 'Hi-hat', clap: 'Clap' };
export const PADS = 16,
  FIRST_PAD = 36; // pad 1 gives note 36 and each next one the note after, as pads on the table usually do
const MIDDLE_C = 60;
const clamp = (v) => Math.max(0, Math.min(1, v));
export const knobsOf = (p) =>
  Object.fromEntries(
    Object.entries(KNOBS[p.app] || {}).map(([k, d]) => [k, Number.isFinite(p.knobs?.[k]) ? clamp(p.knobs[k]) : d]),
  );
export const octaveOf = (p) => (OCTAVES.includes(p.octave) ? p.octave : '0');
export const modeOf = (p) => (Object.hasOwn(MODES, p.mode ?? '') ? p.mode : 'low');
export const playsOf = (p) => (Object.hasOwn(PLAYS, p.mode ?? '') ? p.mode : 'once');
/** The one pad a Sample card answers, 1 to 16, or 0 when every key plays it at its own pitch. */
export const padOf = (p) => (Number.isInteger(p.pad) && p.pad >= 1 && p.pad <= PADS ? p.pad : 0);
/** How many semitones a note moves a sample that every key plays. It sounds as it is on middle C, or on pad 1 of a Pads card. */
export const moved = (note, device) => note - (device === 'Pads' ? FIRST_PAD : MIDDLE_C);
/** The settings of a synth card or a Piano worth keeping with the board (layout.js): only what it knows. */
export function synthOf(p) {
  if (p.app === 'piano') return ['-2', '-1', '1', '2'].includes(p.octave) ? { octave: p.octave } : {};
  if (!isSynth(p)) return {};
  const mine = Object.entries(KNOBS[p.app])
    .filter(([k]) => Number.isFinite(p.knobs?.[k]))
    .map(([k]) => [k, clamp(p.knobs[k])]);
  return {
    ...(mine.length ? { knobs: Object.fromEntries(mine) } : {}),
    ...(p.app === 'osc' && octaveOf(p) !== '0' ? { octave: p.octave } : {}),
    ...(p.app === 'tone' && modeOf(p) !== 'low' ? { mode: p.mode } : {}),
    ...(p.app === 'sample'
      ? {
          ...(playsOf(p) !== 'once' ? { mode: p.mode } : {}),
          ...(padOf(p) ? { pad: p.pad } : {}),
          ...(Object.hasOwn(DRUMS, p.shape ?? '') ? { shape: p.shape } : {}),
        }
      : {}),
  };
}

// ---------- what a setting means ----------
export const semitones = (k) => (k - 0.5) * 24; // tune: an octave down to an octave up
export const slowRate = (k) => 0.05 * 400 ** k; // tune, when slow: once in 20 seconds to 20 times a second
export const bendDepth = (k) => 8 * k ** 3; // how many times its own pitch a wave plugged into Bend moves it
export const seconds = (k) => 0.003 * (8 / 0.003) ** k; // attack, decay and release: 3 milliseconds to 8 seconds
export const knobFor = (s) => Math.log(s / 0.003) / Math.log(8 / 0.003); // and back
/** How far a bent slope has come, 0 to 1, u of the way along: k 0.5 is straight, over it quick at first, under it slow at first. */
export const bendOf = (k) => 16 * (k - 0.5);
export const bent = (u, k) => {
  const c = bendOf(k);
  return Math.abs(c) < 0.01 ? u : (1 - Math.exp(-c * u)) / (1 - Math.exp(-c));
};
/** The bend that has come this far, 0 to 1, in the middle of its slope. */
export const bowOf = (half) => {
  const f = Math.max(1e-6, Math.min(1 - 1e-6, half));
  return clamp(0.5 + Math.log(f / (1 - f)) / 8);
};
export const hertz = (k) => 30 * 600 ** k; // cutoff: 30 to 18,000
export const sweepOctaves = (k) => 6 * k;
/** What's left of the ringing at the cutoff: 2 is none of it. */
export const damping = (k) => 2 * 0.05 ** k;
export const loudnessOf = (k) => k * k;
/** How strongly a filter lets a frequency through, 1 being as it was. */
export function letsThrough(mode, f, cutoff, peak) {
  const x = f / cutoff,
    k = damping(peak),
    size = Math.sqrt((1 - x * x) ** 2 + (k * x) ** 2);
  return (mode === 'high' ? x * x : mode === 'band' ? k * x : 1) / size;
}
/** Envelopes to start from. The first is the one a new card has. */
export const ENVELOPES = Object.fromEntries(
  Object.entries({
    Keys: null,
    Pluck: [0.003, 0.35, 0, 0.25, 0.5, 0.85, 0.8],
    Bell: [0.003, 2.5, 0, 2.5, 0.5, 0.8, 0.8],
    Organ: [0.005, 0.05, 1, 0.04, 0.5, 0.5, 0.6],
    Strings: [0.35, 0.8, 0.8, 0.7, 0.6, 0.65, 0.7],
    Swell: [2, 1, 0.9, 1.5, 0.3, 0.5, 0.65],
  }).map(([name, x]) => {
    const k = (s) => Math.round(1e5 * knobFor(s)) / 1e5;
    return [
      name,
      x
        ? {
            attack: k(x[0]),
            decay: k(x[1]),
            sustain: x[2],
            release: k(x[3]),
            attackBend: x[4],
            decayBend: x[5],
            releaseBend: x[6],
          }
        : { ...KNOBS.env },
    ];
  }),
);
/** Which of them this is, or '' for one of your own. */
export const envelopeName = (knobs) =>
  Object.keys(ENVELOPES).find((n) => Object.entries(ENVELOPES[n]).every(([k, x]) => Math.abs(x - knobs[k]) < 0.0005)) ||
  '';
/** Where to draw time lines over so many seconds, three or four of them: [[how far along, 0 to 1, its words]]. */
export function timeMarks(long) {
  const step = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find((s) => long / s <= 5) || 60,
    marks = [];
  for (let i = 1; i * step < long * 0.97; i++)
    marks.push([(i * step) / long, step < 0.01 ? `${Math.round(i * step * 1000)} ms` : `${+(i * step).toFixed(2)} s`]);
  return marks;
}
const time = (s) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`);
/** A setting in words, for its card. */
export function says(p, name, k) {
  if (name === 'tune' && octaveOf(p) === 'slow') {
    const r = slowRate(k);
    return `${r.toFixed(r < 1 ? 2 : 1)} Hz`;
  }
  if (name === 'tune') {
    const s = Math.round(semitones(k) * 10) / 10;
    return `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(s).toFixed(1)}`;
  }
  if (['attack', 'decay', 'release'].includes(name)) return time(seconds(k));
  if (name.endsWith('Bend')) {
    const b = Math.round(200 * (k - 0.5));
    return b ? `${Math.abs(b)}% ${b > 0 ? 'quick at first' : 'slow at first'}` : 'straight';
  }
  if (name === 'cutoff') {
    const f = hertz(k);
    return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`;
  }
  return `${Math.round(k * 100)}%`;
}

// ---------- the board, as the sound thread needs it ----------
export const MAX_FROM_OUTSIDE = 4; // sounds from a Mic or a Pd patch that can come in at once
/**
 * The synth cards of a board in the order their sound flows, each with what's plugged into it:
 * { cards: [{ id, app, shape, octave, mode, into: { sound: [ids], … }, notes: [ids of cards that give notes] }], outside: [ids] }.
 * outside: the cards that aren't a synth's and whose sound comes in, a Mic say.
 */
export function wiring(layout) {
  const panes = new Map(layout.panes.map((p) => [p.id, p])),
    mine = layout.panes.filter(carries),
    outside = [],
    cards = [],
    done = new Set();
  const visit = (p, above) => {
    if (done.has(p.id) || above.has(p.id)) return;
    above.add(p.id);
    const into = {},
      notes = [];
    for (const c of layout.cables) {
      const from = c.to === p.id && panes.get(c.from);
      if (!from) continue;
      if (c.in === 'midi') {
        notes.push(from.id);
        continue;
      }
      if (!['sound', 'bend', 'sweep'].includes(c.in) || above.has(from.id)) continue; // a loop can't be drawn, but one in a stored board must still end
      if (carries(from)) visit(from, above);
      else if (!outside.includes(from.id)) {
        if (outside.length >= MAX_FROM_OUTSIDE) continue;
        outside.push(from.id);
      }
      (into[c.in] ||= []).push(from.id);
    }
    above.delete(p.id);
    done.add(p.id);
    const role = soundRole(p);
    if (role === 'mic' && outside.length < MAX_FROM_OUTSIDE) {
      outside.push(micOf(p.id));
      into.sound = [micOf(p.id)];
    }
    cards.push({
      id: p.id,
      app: role ? 'strip' : p.app,
      ...(role ? { role } : {}),
      ...(p.app === 'osc' ? { shape: p.shape || 'sine', octave: octaveOf(p) } : {}),
      ...(p.app === 'tone' ? { mode: modeOf(p) } : p.app === 'sample' ? { mode: playsOf(p), pad: padOf(p) } : {}),
      into,
      notes,
    });
  };
  for (const p of mine) visit(p, new Set());
  return { cards, outside };
}
/** The sounds from outside, a Mic say, that reach this card, by itself or through other synth cards. A custom card with a microphone is one too. */
export function heardFrom(layout, id) {
  const seen = new Set([id]),
    next = [id],
    found = [];
  while (next.length) {
    const at = next.pop();
    for (const c of layout.cables)
      if (c.to === at && ['sound', 'bend', 'sweep'].includes(c.in) && !seen.has(c.from)) {
        seen.add(c.from);
        const p = layout.panes.find((x) => x.id === c.from);
        if (carries(p) && soundRole(p) !== 'mic') next.push(p.id);
        else if (p) found.push(p.id);
      }
  }
  return found;
}
/** Whether a microphone reaches this card along cords of sound, through whatever is in between: then how loud its sound is tells about the room. */
export function micReaches(layout, id) {
  const panes = new Map(layout.panes.map((p) => [p.id, p])),
    seen = new Set([id]),
    next = [id];
  while (next.length) {
    const at = next.pop();
    for (const c of layout.cables)
      if (c.to === at && ['sound', 'bend', 'sweep'].includes(c.in) && !seen.has(c.from)) {
        const p = panes.get(c.from);
        if (p?.app === 'mic' || soundRole(p) === 'mic') return true;
        seen.add(c.from);
        next.push(c.from);
      }
  }
  return false;
}
/** Whether what this card gives reaches one of that kind, and which: a Piano card's notes the Volume cards, say. */
export function leadsTo(layout, id, app) {
  const seen = new Set([id]),
    next = [id],
    found = [];
  while (next.length) {
    const at = next.pop();
    for (const c of layout.cables)
      if (c.from === at && !seen.has(c.to)) {
        seen.add(c.to);
        const p = layout.panes.find((x) => x.id === c.to);
        if (!carries(p)) continue;
        if (p.app === app || (app === 'through' && soundRole(p) === app)) found.push(p.id);
        next.push(p.id);
      }
  }
  return found;
}
/** The cards that play what this one gives out loud: Volume cards, and custom cards at the end of the line. One with another after it leaves that to it. */
export const speakersFrom = (layout, id) => [
  ...leadsTo(layout, id, 'volume'),
  ...leadsTo(layout, id, 'through').filter(
    (x) => !leadsTo(layout, x, 'volume').length && !leadsTo(layout, x, 'through').length,
  ),
];

/** A synth to start from: two oscillators a little apart, a filter that a slow wave moves, and an envelope. A Piano and a MIDI card both play it. */
export const STARTER = {
  panes: [
    { id: 'keys', app: 'piano', x: 0, y: 0, w: 480, h: 216 },
    { id: 'midi', app: 'midi', x: 528, y: 0, w: 576, h: 216 },
    { id: 'saw', app: 'osc', x: 0, y: 288, w: 336, h: 264, shape: 'saw', knobs: { tune: 0.497 } },
    { id: 'square', app: 'osc', x: 384, y: 288, w: 336, h: 264, shape: 'square', octave: '-1', knobs: { tune: 0.503 } },
    { id: 'slow', app: 'osc', x: 768, y: 288, w: 336, h: 264, shape: 'sine', octave: 'slow', knobs: { tune: 0.28 } },
    { id: 'filter', app: 'tone', x: 384, y: 624, w: 336, h: 288, knobs: { cutoff: 0.55, peak: 0.45, sweep: 0.2 } },
    {
      id: 'shape',
      app: 'env',
      x: 768,
      y: 624,
      w: 336,
      h: 264,
      knobs: { attack: 0.12, decay: 0.62, sustain: 0.55, release: 0.62 },
    },
    { id: 'spectrum', app: 'spectrum', x: 0, y: 984, w: 336, h: 264 },
    { id: 'scope', app: 'scope', x: 384, y: 984, w: 336, h: 192 },
    { id: 'volume', app: 'volume', x: 768, y: 984, w: 336, h: 168 },
  ],
  cables: [
    ['keys', 'midi', 'saw', 'midi'],
    ['keys', 'midi', 'square', 'midi'],
    ['midi', 'midi', 'saw', 'midi'],
    ['midi', 'midi', 'square', 'midi'],
    ['saw', 'sound', 'filter', 'sound'],
    ['square', 'sound', 'filter', 'sound'],
    ['slow', 'sound', 'filter', 'sweep'],
    ['filter', 'sound', 'shape', 'sound'],
    ['shape', 'sound', 'spectrum', 'sound'],
    ['shape', 'sound', 'scope', 'sound'],
    ['shape', 'sound', 'volume', 'sound'],
  ].map(([from, out, to, into]) => ({ from, out, to, in: into })),
};

/** A sampler to start from: four drums on the first pads, a Mic to record more on the fifth, and all of it out loud. */
export const SAMPLER = {
  panes: [
    { id: 'pads', app: 'pads', x: 0, y: 0, w: 336, h: 360 },
    { id: 'mic', app: 'mic', x: 0, y: 432, w: 336, h: 216 },
    ...[
      ['kick', 384, 0],
      ['snare', 768, 0],
      ['hat', 384, 408],
      ['clap', 768, 408],
    ].map(([shape, x, y], i) => ({
      id: shape,
      app: 'sample',
      x,
      y,
      w: 336,
      h: 336,
      shape,
      title: DRUMS[shape],
      pad: i + 1,
    })),
    { id: 'mine', app: 'sample', x: 384, y: 816, w: 336, h: 336, pad: 5 },
    { id: 'volume', app: 'volume', x: 768, y: 816, w: 336, h: 168, knobs: { level: 0.85 } },
  ],
  cables: [
    ...['kick', 'snare', 'hat', 'clap', 'mine'].flatMap((id) => [
      ['pads', 'midi', id, 'midi'],
      [id, 'sound', 'volume', 'sound'],
    ]),
    ['mic', 'sound', 'mine', 'sound'],
  ].map(([from, out, to, into]) => ({ from, out, to, in: into })),
};
