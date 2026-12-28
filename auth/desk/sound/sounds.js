// Hetu's sounds. Each is worked out from numbers here, once, when it's first needed: nothing is downloaded, and nobody else's recording is in it.
// A moment is a few notes; a set is what plays them, and CHOSEN says which set plays which moment. All the notes are from one scale (D, E, F sharp, A, B), so sounds that overlap agree;
// only what went wrong steps outside it.

export const SETS = { wood: 'Wood', bell: 'Bell', string: 'String' };
/** What a cord carries sets the note it plugs in with, in steps above D. */
const KINDS = { text: 0, number: 4, video: 7, sound: 9 };
/** notes: [when in ms, steps above D, how strong, how long it rings, steps it slides]. click: a dry tick at that ms. loud: in dB; what happens often is quiet. vary: never quite the same twice. */
export const MOMENTS = {
  pick: { loud: -28, vary: true, notes: [[0, 7, 1, 0.25]] },
  drop: {
    loud: -24,
    vary: true,
    notes: [
      [0, -5, 1, 0.4],
      [14, -12, 0.7, 0.3],
    ],
  },
  // Passing a dot of the grid: a touch of the bell and no ring, since a drag has many.
  tick: { loud: -37, notes: [[0, 7, 1, -0.06]] },
  make: {
    loud: -22,
    notes: [
      [0, 0, 0.8, 0.4],
      [70, 7, 1, 0.6],
    ],
  },
  close: {
    loud: -24,
    notes: [
      [0, 7, 0.8, 0.3],
      [65, 0, 0.8, 0.35],
    ],
  },
  fold: {
    loud: -26,
    vary: true,
    notes: [
      [0, 4, 0.8, 0.25],
      [38, 0, 0.7, 0.25],
    ],
  },
  unfold: {
    loud: -26,
    vary: true,
    notes: [
      [0, 0, 0.7, 0.25],
      [38, 4, 0.8, 0.25],
    ],
  },
  pull: { loud: -27, vary: true, notes: [[0, -3, 1, 0.5, 5]] },
  plug: {
    loud: -21,
    click: 0,
    notes: [
      [26, -12, 0.5, 0.3],
      [30, 0, 1, 0.7],
    ],
    kind: true,
  },
  unplug: { loud: -25, vary: true, notes: [[0, 2, 1, 0.35, -5]], click: 0 },
  refuse: {
    loud: -23,
    notes: [
      [0, -8, 1, 0.22],
      [95, -8, 0.8, 0.22],
    ],
  },
  start: {
    loud: -23,
    notes: [
      [0, 0, 0.7, 0.4],
      [80, 4, 0.8, 0.4],
      [160, 7, 1, 0.6],
    ],
  },
  done: {
    loud: -19,
    notes: [
      [0, 7, 0.8, 0.8],
      [95, 12, 0.9, 1],
      [190, 16, 1, 1.5],
    ],
  },
  ask: {
    loud: -18,
    notes: [
      [0, 9, 0.9, 0.9],
      [210, 14, 1, 1.4],
    ],
  },
  problem: {
    loud: -20,
    notes: [
      [0, 3, 0.9, 0.7],
      [170, -4, 1, 1.1],
    ],
  },
};
const TAU = 2 * Math.PI,
  D = 293.66;

/** One note as numbers: `len` stretches how long it rings. */
const PLAYERS = {
  // A struck wooden bar: three partials that die fast, the high ones first.
  wood(f, len, rate, rand) {
    f *= 2;
    const out = new Float32Array(Math.ceil(rate * (0.12 + 0.42 * len)));
    for (const [r, a, d] of [
      [1, 1, 0.1],
      [2.71, 0.34, 0.032],
      [5.15, 0.14, 0.012],
    ])
      if (f * r < rate / 2.2)
        for (let i = 0; i < out.length; i++) {
          const t = i / rate;
          out[i] += a * Math.sin(TAU * f * r * t) * Math.exp(-t / (d * (0.35 + len)));
        }
    for (let i = 0, low = 0; i < rate * 0.006; i++) {
      low += 0.35 * (rand() * 2 - 1 - low);
      out[i] += 0.5 * low * Math.exp(-i / (rate * 0.0015));
    }
    return out;
  },
  // A small bell: a tone whose shimmer fades before it does.
  bell(f, len, rate) {
    f *= 2;
    const out = new Float32Array(Math.ceil(rate * (0.2 + 1.5 * len))),
      ring = 0.05 + 0.3 * len;
    for (let i = 0; i < out.length; i++) {
      const t = i / rate;
      out[i] =
        Math.min(1, t / 0.003) *
        (Math.sin(TAU * f * t + 1.1 * Math.exp(-t / 0.07) * Math.sin(TAU * f * 3.01 * t)) * Math.exp(-t / ring) +
          0.22 * Math.sin(TAU * f * 2.003 * t) * Math.exp(-t / (ring * 0.5)));
    }
    return out;
  },
  // A plucked string (Karplus and Strong's way): a burst that goes round and loses its edge.
  string(f, len, rate, rand) {
    const out = new Float32Array(Math.ceil(rate * (0.2 + 1.5 * len))),
      lap = rate / f - 0.5,
      n = Math.floor(lap),
      part = lap - n,
      line = new Float32Array(n + 2);
    let low = 0,
      sum = 0;
    for (let i = 0; i <= n; i++) {
      low += 0.5 * (rand() * 2 - 1 - low);
      line[i] = low;
      sum += low;
    }
    for (let i = 0; i <= n; i++) line[i] -= sum / (n + 1);
    const keep = Math.pow(0.001, 1 / (f * (0.12 + 1.5 * len))),
      size = n + 2;
    let last = 0;
    for (let i = 0, w = n + 1; i < out.length; i++) {
      const a = line[(w - n + size) % size],
        b = line[(w - n - 1 + 2 * size) % size],
        v = a + part * (b - a);
      line[w] = keep * 0.5 * (v + last);
      last = v;
      out[i] = v;
      w = (w + 1) % size;
    }
    return out;
  },
};
/** The same burst each time, so a sound is the same on every computer. */
const dice = (s) => () => {
  s = (s * 1664525 + 1013904223) >>> 0;
  return s / 4294967296;
};
/** The note played faster or slower as it goes, until it has slid that many steps. */
function slide(x, steps, rate) {
  const out = [];
  for (let at = 0, i = 0; at < x.length - 1; i++) {
    const k = Math.floor(at);
    out.push(x[k] + (at - k) * (x[k + 1] - x[k]));
    at += 2 ** ((steps * Math.min(1, i / (rate * 0.11))) / 12);
  }
  return Float32Array.from(out);
}
/** How loud it is at its loudest, in dB: 50 ms at a time, low notes counting for less, as they do to an ear. */
export function loudness(x, rate) {
  const span = Math.round(rate * 0.05),
    k = Math.exp((-TAU * 400) / rate),
    y = new Float32Array(x.length);
  let was = 0,
    hp = 0,
    sum = 0,
    top = 0;
  for (let i = 0; i < x.length; i++) {
    hp = k * (hp + x[i] - was);
    was = x[i];
    y[i] = (0.3 * x[i] + 0.7 * hp) ** 2;
    sum += y[i] - (i >= span ? y[i - span] : 0);
    top = Math.max(top, sum);
  }
  return 10 * Math.log10(top / span + 1e-12);
}
/** A whole sound as numbers between -1 and 1. */
export function render(set, moment, { kind = 'text', rate = 44100 } = {}) {
  const m = MOMENTS[moment],
    rand = dice(7),
    up = m.kind ? (KINDS[kind] ?? 0) : 0;
  const parts = m.notes.map(([ms, step, gain, len, bend]) => {
    let x = PLAYERS[set](D * 2 ** ((step + (step > -12 ? up : 0)) / 12), len, rate, rand);
    if (bend) x = slide(x, bend, rate);
    return { at: Math.round((ms * rate) / 1000), gain, x };
  });
  if (m.click != null) {
    const x = new Float32Array(Math.round(rate * 0.012));
    let was = 0;
    for (let i = 0; i < x.length; i++) {
      const v = rand() * 2 - 1;
      x[i] = (v - was) * Math.exp(-i / (rate * 0.002));
      was = v;
    }
    parts.push({ at: Math.round((m.click * rate) / 1000), gain: 0.16, x });
  }
  const out = new Float32Array(Math.max(...parts.map((p) => p.at + p.x.length)));
  for (const p of parts) for (let i = 0; i < p.x.length; i++) out[p.at + i] += p.gain * p.x[i];
  // To its loudness, never past what a speaker takes, and to silence at the end so that it doesn't tick.
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(10 ** ((m.loud - loudness(out, rate)) / 20), 0.8 / peak),
    tail = Math.round(rate * 0.03);
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, (out.length - 1 - i) / tail);
  return out;
}

const APART = 60,
  CALM = 180; // ms between ticks: never closer than APART, or a quick drag buzzes, and at full strength from CALM on
/**
 * The dots a dragged card passes, from where it is: gives step(x, y, now), which answers with a tick when the card would land on another
 * dot, or null. soft: 0 to 1, less the quicker it goes. high: how many steps up, a little for each row, so up and down can be told apart.
 */
export function dots(x0, y0, grid) {
  const cell = (v, was) => (Math.abs(v / grid - was) > 0.6 ? Math.round(v / grid) : was); // a hand that trembles between two dots makes no sound
  let cx = Math.round(x0 / grid),
    cy = Math.round(y0 / grid),
    last = -Infinity;
  const row = cy;
  return (x, y, now) => {
    const nx = cell(x, cx),
      ny = cell(y, cy);
    if (nx === cx && ny === cy) return null;
    cx = nx;
    cy = ny;
    const gap = now - last;
    if (gap < APART) return null;
    last = now;
    return { soft: Math.max(0.3, Math.min(1, gap / CALM)), high: Math.max(-3, Math.min(3, (row - cy) / 4)) };
  };
}

/** What plays each moment: one set for all, and the moments that have another, or 'off'. */
export const CHOSEN = { all: 'bell' };
/** Until this device says otherwise: on, and low. */
export const USUAL = { on: true, volume: 35 };
const KEPT = 'hetu-sounds',
  AGAIN = 80,
  STALE = 400,
  REST = 15_000; // ms: the same sound isn't played twice at once, nor long after what it's about, and the speaker is let go when nothing has played

/**
 * Plays them on the desk. quiet(): whether something here is listening or playing, so they'd be in the way. What's set is kept on this
 * device: a computer in an office and an iPad at home want different things.
 * play(moment, kind): kind is what a plugged cord carries. sample(): how it sounds now, for the volume, even while it's quiet.
 * over(x, y, grid): a card is dragged from there: gives fn(x, y), which ticks as it passes the grid's dots.
 */
export function makeSounds({ quiet = () => false } = {}) {
  const set = {
    ...USUAL,
    ...(() => {
      try {
        const x = JSON.parse(localStorage.getItem(KEPT)) || {};
        return {
          ...(typeof x.on === 'boolean' ? { on: x.on } : {}),
          ...(x.volume >= 0 && x.volume <= 100 ? { volume: x.volume } : {}),
        };
      } catch {
        return {};
      }
    })(),
  };
  const made = new Map(),
    last = new Map();
  let ctx = null,
    level = null,
    resting = 0,
    hushed = false; // hushed: a Desk action turned them off, in this tab only
  // An ear hears loudness in steps, so the middle of the slider is well under half.
  const loud = () => (set.volume / 100) ** 2 * 1.4;
  /** The speaker. A browser gives it from a press on, and until then what's asked for isn't played. */
  function wake() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      level = ctx.createGain();
      level.gain.value = loud();
      level.connect(ctx.destination);
    }
    clearTimeout(resting);
    resting = setTimeout(() => ctx.suspend().catch(() => {}), REST);
    return ctx.state === 'running' ? null : ctx.resume();
  }
  function sound(moment, kind, tick = null) {
    const which = CHOSEN[moment] || CHOSEN.all;
    if (which === 'off' || !set.volume) return;
    const pitch = MOMENTS[moment].kind && kind in KINDS ? kind : '',
      key = `${moment} ${pitch}`,
      at = performance.now();
    if (!tick && at - (last.get(key) ?? -Infinity) < AGAIN) return;
    last.set(key, at);
    const go = () => {
      if (performance.now() - at > STALE) return;
      if (!made.has(key)) {
        const x = render(which, moment, { kind: pitch || undefined, rate: ctx.sampleRate }),
          b = ctx.createBuffer(1, x.length, ctx.sampleRate);
        b.copyToChannel(x, 0);
        made.set(key, b);
      }
      const s = ctx.createBufferSource();
      s.buffer = made.get(key);
      if (MOMENTS[moment].vary) s.playbackRate.value = 2 ** ((Math.random() - 0.5) / 40);
      if (tick) {
        const g = ctx.createGain();
        g.gain.value = tick.soft;
        s.playbackRate.value = 2 ** (tick.high / 12);
        s.connect(g);
        g.connect(level);
      } else s.connect(level);
      s.start();
    };
    // A sound is never worth an error on what they were doing.
    try {
      const waking = wake();
      if (waking) waking.then(go).catch(() => {});
      else go();
    } catch (e) {
      console.warn(e);
    }
  }
  // The first press gives the speaker, so the sound of what comes later without one (a run that's done) can play. With a finger, only letting go counts.
  const first = () => {
    if (!set.on || !set.volume || quiet()) return;
    for (const type of ['pointerup', 'keydown']) removeEventListener(type, first, true);
    try {
      wake()?.catch(() => {});
    } catch {}
  };
  for (const type of ['pointerup', 'keydown']) addEventListener(type, first, true);
  const keep = () => {
    try {
      localStorage.setItem(KEPT, JSON.stringify(set));
    } catch {}
  };
  return {
    get on() {
      return set.on;
    },
    get volume() {
      return set.volume;
    },
    /** Off in this tab, or on again, without changing what's set. What asks them something is still heard. Answers false when they're off anyway. */
    hush() {
      if (!set.on) return false;
      hushed = !hushed;
      return true;
    },
    turn(on) {
      hushed = false;
      set.on = on;
      keep();
      if (on) sound('done');
    },
    setVolume(v) {
      set.volume = v;
      if (level) level.gain.value = loud();
      keep();
    },
    sample() {
      if (set.on) sound('plug', 'text');
    },
    over(x0, y0, grid) {
      const step = dots(x0, y0, grid);
      return (x, y) => {
        const t = step(x, y, performance.now());
        if (t && set.on && !hushed && !quiet()) sound('tick', '', t);
      };
    },
    play(moment, kind) {
      if (set.on && (!hushed || moment === 'ask') && !quiet()) sound(moment, kind);
    },
  };
}
