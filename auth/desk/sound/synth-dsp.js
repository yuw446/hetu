// The sound of the synth cards, a block of samples at a time: plain numbers, so tests can listen to it without a browser.
// It runs on the browser's sound thread (synth-worklet.js), all the synth cards of a board together.
//
// Several notes sound at once. Each has a voice, and a cord between two cards carries every voice side by side, in lanes, so a
// note's own envelope and filter are never another's. Lane 0 is for what belongs to no note: a drone, a slow wave, a Mic.
import {
  CEILING,
  FIRST_PAD,
  bendDepth,
  bendOf,
  damping,
  decibelsOf,
  hertz,
  knobsOf,
  loudnessOf,
  moved,
  ratioOf,
  seconds,
  semitones,
  slowRate,
  stripOf,
  sweepOctaves,
} from './synth-rules.js';

export const BLOCK = 128,
  VOICES = 10;
const LANES = VOICES + 1,
  STEP = 16; // samples between two looks at what bends a pitch or moves a filter
const SEES = { scope: 2048, spectrum: 8192 }; // samples a card draws from: low notes lie so close together that telling them apart takes a longer look
const SMOOTH = 0.0015,
  SHORTEST = 0.005; // seconds: how soon a jump in a sample is smoothed over, and the least of one that plays
const QUIET = 1e-4,
  FADE = 0.005,
  HEAD = 0.3; // HEAD: room for several notes before the sound is full
const BEND_KEY = 48,
  BEND_WHEEL = 2; // semitones: one finger's own bend (MPE's usual), and a wheel's

/** The corner of a saw or a square, rounded so that high notes don't whistle. t: 0 to 1 in its cycle; d: how far it goes in a sample. */
function corner(t, d) {
  if (t < d) {
    const x = t / d;
    return x + x - x * x - 1;
  }
  if (t > 1 - d) {
    const x = (t - 1) / d;
    return x * x + x + x + 1;
  }
  return 0;
}
/** One sample of a wave, -1 to 1. d is 0 for a slow wave, which keeps its corners. */
export function sampleOf(shape, t, d) {
  if (shape === 'saw') return 2 * t - 1 - (d ? corner(t, d) : 0);
  if (shape === 'square') return (t < 0.5 ? 1 : -1) + (d ? corner(t, d) - corner((t + 0.5) % 1, d) : 0);
  if (shape === 'triangle') return 1 - 4 * Math.abs(((t + 0.25) % 1) - 0.5);
  return Math.sin(2 * Math.PI * t);
}

/**
 * Holds sound under a ceiling without cutting into its waves: it's a block late, so it has turned down by the time a loud one comes, and lets go
 * slowly after. Both sides together, so nothing moves from one ear to the other. hold(sides, most): in place, the block before.
 */
export function makeLimiter(rate, sides = 1) {
  const last = Array.from({ length: sides }, () => new Float32Array(BLOCK)),
    up = 1 - Math.exp(-BLOCK / (0.12 * rate));
  let need = 1,
    gain = 1;
  return (now, most) => {
    let top = 0;
    for (const x of now)
      for (let i = 0; i < BLOCK; i++) {
        if (!Number.isFinite(x[i])) x[i] = 0;
        const a = Math.abs(x[i]);
        if (a > top) top = a;
      }
    // The ceiling can have come down since the last block, which is still to go out.
    let was = 0;
    for (const x of last)
      for (const s of x) {
        const a = Math.abs(s);
        if (a > was) was = a;
      }
    const next = top > most ? most / top : 1;
    need = was > most ? most / was : 1;
    const from = Math.min(gain, need),
      to = Math.min(need, next, gain + (1 - gain) * up);
    now.forEach((x, n) => {
      const old = last[n];
      for (let i = 0; i < BLOCK; i++) {
        const s = x[i];
        x[i] = old[i] * (from + ((to - from) * (i + 1)) / BLOCK);
        old[i] = s;
      }
    });
    gain = to;
  };
}

export function makeSynth(rate) {
  let cards = [],
    outside = [],
    open = new Set(),
    clock = 0;
  const tapes = new Map(); // a Sample card's id → { samples, rate }, what it plays
  const made = new Map(); // a card's id → { card, out: a block for each lane, live: the lanes with something in them, … }
  const wheels = new Map(),
    pedals = new Map(); // by the card that gives notes
  const voices = Array.from({ length: VOICES }, (_, i) => ({
    lane: i + 1,
    awake: false,
    held: false,
    kept: false,
    from: '',
    key: '',
    note: 0,
    force: 0,
    bend: 0,
    bent: 0,
    gate: 0,
    age: 0,
    fresh: false,
  }));
  const fade = 1 / (FADE * rate),
    ease = 1 - Math.exp(-STEP / (0.004 * rate));
  const mix = Array.from({ length: LANES }, () => new Float32Array(BLOCK)),
    moves = Array.from({ length: LANES }, () => new Float32Array(BLOCK));
  const speakers = new Float32Array(BLOCK);
  const loud = [new Float32Array(BLOCK), new Float32Array(BLOCK)],
    holdAll = makeLimiter(rate, 2); // what custom cards play, left and right
  const lanes = () => Array.from({ length: LANES }, () => new Float32Array(BLOCK));

  function build(card) {
    const c = { card, out: lanes(), live: new Uint8Array(LANES), knobs: {}, peak: 0 };
    for (const [k, v] of Object.entries(knobsOf({ app: card.app, knobs: card.knobs })))
      c.knobs[k] = { now: v, to: v, by: 0 };
    if (card.app === 'osc') c.phase = new Float64Array(LANES);
    if (card.app === 'env') {
      c.level = new Float64Array(LANES);
      c.stage = new Uint8Array(LANES);
      c.from = new Float64Array(LANES);
    } // stage: 0 off, 1 attack, 2 decay, 3 release, 4 held. from: where its release began
    if (card.app === 'tone') {
      c.a = new Float64Array(LANES);
      c.b = new Float64Array(LANES);
    }
    if (card.app === 'sample')
      Object.assign(c, {
        at: new Float64Array(LANES),
        on: new Uint8Array(LANES),
        gain: new Float64Array(LANES),
        last: new Float64Array(LANES),
        tail: new Float64Array(LANES),
        struck: 0,
        take: null,
      });
    if (card.app === 'strip')
      Object.assign(c, {
        set: stripOf(card.set),
        gain: 0,
        gate: 0,
        left: 0,
        right: 0,
        wait: 0,
        cut: null,
        a: 0,
        b: 0,
        tops: [0, 0],
        hold: makeLimiter(rate),
        beep: 0,
      });
    if (SEES[card.app]) {
      c.seen = new Float32Array(SEES[card.app]);
      c.at = 0;
    }
    return c;
  }
  /** What the board says now (wiring() in synth-rules.js, with each card's knobs). Cards that were here go on as they were. */
  function wire(next) {
    const ids = new Set(next.cards.map((c) => c.id)),
      givers = new Set(next.cards.flatMap((c) => c.notes));
    for (const id of tapes.keys()) if (!ids.has(id)) tapes.delete(id);
    for (const id of made.keys()) if (!ids.has(id) && !next.outside.includes(id)) made.delete(id);
    outside = next.outside;
    for (const id of outside)
      if (!made.has(id))
        made.set(id, {
          card: { id, app: 'outside' },
          out: lanes(),
          live: new Uint8Array(LANES),
          knobs: {},
          pair: [new Float32Array(BLOCK), new Float32Array(BLOCK)],
        });
    cards = next.cards.map((card) => {
      let c = made.get(card.id);
      if (!c || c.card.app !== card.app) made.set(card.id, (c = build(card)));
      c.card = card;
      return c;
    });
    // Whose notes reach each card, and whether an envelope has shaped them on the way. In the order of the flow, so what's before is known.
    for (const c of cards) {
      const from = (name) => (c.card.into[name] || []).map((id) => made.get(id));
      const of = (list) => new Set(list.flatMap((x) => [...(x.givers || [])]));
      c.sound = from('sound');
      c.bend = from('bend');
      c.sweep = from('sweep');
      const own = new Set(c.card.notes);
      c.givers =
        c.card.app === 'sample'
          ? own
          : c.card.app === 'osc'
            ? own.size
              ? own
              : of(c.bend)
            : c.card.app === 'env'
              ? own.size
                ? own
                : of(c.sound)
              : of(c.sound);
      const through = (what) => c.card.app !== 'osc' && c.sound.length > 0 && c.sound.every((x) => x[what]);
      c.shaped = ['env', 'sample'].includes(c.card.app) || through('shaped');
      c.forced = c.card.app === 'sample' || through('forced'); // how hard its notes were struck is in the sound already
    }
    for (const v of voices) if (v.awake && !givers.has(v.from)) letGo(v); // its keys were unplugged
  }
  function turn(id, name, to) {
    const k = made.get(id)?.knobs[name];
    if (k && Number.isFinite(to)) {
      k.to = Math.max(0, Math.min(1, to));
      k.by = (k.to - k.now) / Math.max(1, Math.round((0.02 * rate) / BLOCK));
    }
  }
  const letGo = (v) => {
    v.held = false;
    v.kept = false;
  };

  /** A note, or something done to one, from the card that gives notes: the events of midi.js. */
  function hear(from, e) {
    const key = `${e.device || ''} ${e.channel} ${e.note}`,
      mine = voices.filter((v) => v.awake && v.from === from && v.key === key);
    if (e.kind === 'down') {
      // The same key again, a voice that rests, the one let go longest ago, or the oldest.
      const v =
        mine[0] || voices.find((x) => !x.awake) || [...voices].sort((a, b) => a.held - b.held || a.age - b.age)[0];
      if (!v.awake) {
        v.gate = 0;
        v.fresh = true;
      }
      Object.assign(v, {
        awake: true,
        held: true,
        kept: false,
        from,
        key,
        note: e.note,
        force: 0.25 + 0.75 * e.value,
        bend: BEND_KEY * (e.bend || 0),
        age: ++clock,
        again: true,
        by: moved(e.note, e.device),
      });
      if (v.fresh) v.bent = v.bend + (wheels.get(from) || 0);
    } else if (e.kind === 'up')
      for (const v of mine) {
        if (pedals.get(from)) v.kept = true;
        else letGo(v);
      }
    else if (e.kind === 'bend') {
      if (e.note === null) wheels.set(from, BEND_WHEEL * e.value);
      else for (const v of mine) v.bend = BEND_KEY * e.value;
    } else if (e.kind === 'knob' && e.knob === 64) {
      pedals.set(from, e.value >= 0.5);
      if (e.value < 0.5) for (const v of voices) if (v.kept && v.from === from) letGo(v);
    }
  }
  /** An envelope or a sample is set off by a trigger, with no note. */
  function strike(id) {
    const c = made.get(id);
    if (c?.stage) c.stage[0] = 1;
    if (c) c.struck = 1;
  }

  /** Add up what's plugged into one inlet, lane by lane. Answers which lanes have something. */
  function gather(list, into) {
    const live = new Uint8Array(LANES);
    for (const x of list)
      for (let l = 0; l < LANES; l++) {
        if (!x.live[l]) continue;
        const a = into[l],
          b = x.out[l];
        if (live[l]) for (let i = 0; i < BLOCK; i++) a[i] += b[i];
        else {
          a.set(b);
          live[l] = 1;
        }
      }
    return live;
  }
  /**
   * One stage of an envelope, bent: from and to answer what a level is multiplied by and what's added, each sample. It goes the
   * same way as bent() in synth-rules.js draws it, whichever level it's at, so a setting can change while it runs.
   */
  function slope(c, stage) {
    const n = Math.max(1, seconds(c.knobs[stage].now) * rate),
      by = bendOf(c.knobs[`${stage}Bend`].now);
    if (Math.abs(by) < 0.01) return (from, to) => [1, (to - from) / n];
    const m = Math.exp(-by / n),
      whole = 1 - Math.exp(-by);
    return (from, to) => [m, (from + (to - from) / whole) * (1 - m)];
  }
  const sounding = (c) => voices.filter((v) => v.awake && c.givers.has(v.from));

  const RUN = {
    osc(c) {
      const { shape, octave } = c.card,
        slow = octave === 'slow',
        bent = gather(c.bend, moves),
        depth = bendDepth(c.knobs.bend.now),
        tune = slow ? 0 : semitones(c.knobs.tune.now) + 12 * Number(octave);
      const play = (lane, v) => {
        const out = c.out[lane];
        let t = v?.fresh ? 0 : c.phase[lane];
        for (let i = 0; i < BLOCK; i += STEP) {
          const f = slow
            ? slowRate(c.knobs.tune.now)
            : 440 * 2 ** (((v && c.card.notes.length ? v.note + v.glide[i / STEP] : 57) - 69 + tune) / 12);
          const d = Math.min(0.45, f / rate);
          for (let j = i; j < i + STEP; j++) {
            let by = d;
            if (bent[0] || bent[lane])
              by = Math.max(
                -0.45,
                Math.min(
                  0.45,
                  d * (1 + depth * ((bent[0] ? moves[0][j] : 0) + (lane && bent[lane] ? moves[lane][j] : 0))),
                ),
              );
            out[j] = sampleOf(shape, t, slow ? 0 : Math.max(1e-6, Math.abs(by)));
            t += by;
            t -= Math.floor(t);
          }
        }
        c.phase[lane] = t;
        c.live[lane] = 1;
      };
      if (c.givers.size) for (const v of sounding(c)) play(v.lane, v);
      else play(0, null);
    },
    env(c) {
      const plugged = c.sound.length > 0,
        live = gather(c.sound, mix),
        s = c.knobs.sustain.now;
      const up = slope(c, 'attack'),
        down = slope(c, 'decay'),
        off = slope(c, 'release'),
        follow = 1 - Math.exp(-1 / (0.005 * rate));
      const top = up(0, 1),
        fall = down(1, s);
      const play = (lane, v) => {
        const out = c.out[lane],
          a = live[0] ? mix[0] : null,
          b = lane && live[lane] ? mix[lane] : null,
          force = v && !c.forced ? v.force : 1;
        let level = c.level[lane],
          stage = c.stage[lane];
        if (v?.fresh) level = 0;
        if (v?.again) stage = 1;
        if (v && !v.held && !v.kept && stage && stage !== 3) {
          stage = 3;
          c.from[lane] = level;
        }
        let end = off(c.from[lane], 0);
        for (let i = 0; i < BLOCK; i++) {
          if (stage === 1) {
            level = level * top[0] + top[1];
            if (level >= 1) {
              level = 1;
              stage = 2;
            }
          } else if (stage === 2) {
            level = level * fall[0] + fall[1];
            if (level <= s + 1e-4) {
              stage = 4;
              if (!v) {
                stage = 3;
                c.from[lane] = level;
                end = off(level, 0);
              }
            }
          } // a trigger has no length: it goes on to the end
          else if (stage === 4) level += (s - level) * follow;
          else if (stage === 3) {
            level = level * end[0] + end[1];
            if (level < QUIET) {
              level = 0;
              stage = 0;
            }
          }
          out[i] = level * force * (plugged ? (a ? a[i] : 0) + (b ? b[i] : 0) : 1);
        }
        c.level[lane] = level;
        c.stage[lane] = stage;
        c.live[lane] = 1;
      };
      for (const v of sounding(c)) {
        play(v.lane, v);
        if (c.stage[v.lane]) v.busy = true;
      }
      if (c.stage[0]) play(0, null);
    },
    tone(c) {
      const live = gather(c.sound, mix),
        swept = gather(c.sweep, moves),
        base = hertz(c.knobs.cutoff.now),
        k = damping(c.knobs.peak.now),
        wide = sweepOctaves(c.knobs.sweep.now),
        { mode } = c.card;
      // Notes that sweep a sound with no notes of its own all sweep it together.
      const crowd = !live.subarray(1).some(Boolean);
      for (let l = 0; l < LANES; l++) {
        if (!live[l]) {
          c.a[l] = c.b[l] = 0;
          continue;
        }
        const x = mix[l],
          out = c.out[l];
        let a = c.a[l],
          b = c.b[l];
        if (l && voices[l - 1].fresh) a = b = 0;
        for (let i = 0; i < BLOCK; i += STEP) {
          let by = swept[0] ? moves[0][i] : 0;
          if (l) by += swept[l] ? moves[l][i] : 0;
          else if (crowd) for (let m = 1; m < LANES; m++) if (swept[m]) by += moves[m][i];
          const g = Math.tan(Math.PI * Math.min(0.45, Math.max(20, base * 2 ** (wide * by)) / rate)),
            h = 1 / (1 + g * (g + k));
          for (let j = i; j < i + STEP; j++) {
            const v3 = x[j] - b,
              v1 = h * (a + g * v3),
              v2 = b + g * v1;
            a = 2 * v1 - a;
            b = 2 * v2 - b;
            out[j] = mode === 'high' ? x[j] - k * v1 - v2 : mode === 'band' ? k * v1 : v2;
          }
        }
        c.a[l] = Number.isFinite(a) ? a : 0;
        c.b[l] = Number.isFinite(b) ? b : 0;
        c.live[l] = 1;
      }
    },
    scope(c) {
      const live = gather(c.sound, c.out);
      c.live.set(live);
      for (let i = 0; i < BLOCK; i++) {
        let s = 0;
        for (let l = 0; l < LANES; l++) if (live[l]) s += c.out[l][i];
        c.seen[c.at] = s;
        c.at = (c.at + 1) % c.seen.length;
      }
    },
    volume(c) {
      const out = c.out[0],
        k = c.knobs.level,
        from = loudnessOf(k.was ?? k.now),
        to = loudnessOf(k.now);
      k.was = k.now;
      out.fill(0);
      for (const x of c.sound)
        for (let l = 0; l < LANES; l++) {
          if (!x.live[l]) continue;
          // A note that no envelope shaped still has to start and end without a click.
          const v = l && !x.shaped ? voices[l - 1] : null,
            b = x.out[l];
          let g = v ? v.gate : 1;
          const by = v ? (v.held || v.kept ? fade : -fade) : 0;
          for (let i = 0; i < BLOCK; i++) {
            if (v) g = Math.max(0, Math.min(1, g + by));
            out[i] += b[i] * g;
          }
        }
      for (let i = 0; i < BLOCK; i++) {
        const s = Math.tanh(out[i] * HEAD * 1.5) * (from + (to - from) * (i / BLOCK));
        out[i] = Number.isFinite(s) ? s : 0;
        if (Math.abs(out[i]) > c.peak) c.peak = Math.abs(out[i]);
        if (open.has(c.card.id)) speakers[i] += out[i];
      }
      c.live[0] = 1;
    },
  };

  /** A sample, each note at a place and a speed of its own. Wherever it jumps, at a start, an end or a turn, the step is smoothed over. */
  RUN.sample = (c) => {
    if (c.take) {
      const live = gather(c.sound, mix),
        take = new Float32Array(BLOCK);
      for (let l = 0; l < LANES; l++) if (live[l]) for (let i = 0; i < BLOCK; i++) take[i] += mix[l][i];
      c.take.push(take);
    }
    const tape = tapes.get(c.card.id),
      { mode, pad } = c.card,
      soft = Math.exp(-1 / (SMOOTH * rate));
    const x = tape?.samples,
      size = x?.length || 0,
      least = SHORTEST * (tape?.rate || 0),
      from = Math.min(c.knobs.start.now * size, Math.max(0, size - least)),
      to = Math.max(from + least, c.knobs.end.now * size),
      tune = semitones(c.knobs.tune.now);
    const play = (lane, v, starts, mine) => {
      const out = c.out[lane],
        force = v ? v.force : 1,
        going = !v || mode === 'once' || v.held || v.kept;
      let at = c.at[lane],
        on = c.on[lane],
        gain = c.gain[lane],
        last = c.last[lane],
        tail = c.tail[lane],
        jump = false;
      if (starts && size) {
        at = from;
        on = 1;
        gain = 1;
        jump = true;
      }
      if (on && (!mine || !size)) {
        on = 0;
        jump = true;
      }
      if (!on && !jump && Math.abs(tail) < QUIET) {
        c.last[lane] = c.tail[lane] = 0;
        return;
      }
      for (let i = 0; i < BLOCK; i += STEP) {
        const step = on ? (tape.rate / rate) * 2 ** (((v ? v.glide[i / STEP] + (pad ? 0 : v.by) : 0) + tune) / 12) : 0;
        for (let j = i; j < i + STEP; j++) {
          let s = 0;
          if (on && at >= to) {
            if (mode === 'loop') at = from + ((at - from) % (to - from));
            else on = 0;
            jump = true;
          }
          if (on && !going) {
            gain -= fade;
            if (gain <= 0) on = 0;
          }
          if (on) {
            const n = Math.floor(at),
              t = at - n,
              a = x[n - 1] || 0,
              b = x[n] || 0,
              d = x[n + 1] || 0,
              e = x[n + 2] || 0;
            s = (b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)))) * gain * force;
            at += step;
          }
          if (jump) {
            tail = last - s;
            jump = false;
          } else tail *= soft;
          out[j] = last = s + tail;
        }
      }
      c.at[lane] = at;
      c.on[lane] = on;
      c.gain[lane] = gain;
      c.last[lane] = last;
      c.tail[lane] = tail;
      c.live[lane] = 1;
      if (v && on) v.busy = true;
    };
    for (const v of voices) {
      const mine = v.awake && c.givers.has(v.from) && (!pad || v.note === FIRST_PAD - 1 + pad);
      play(v.lane, v, mine && v.again, mine);
    }
    // A trigger plays it once, or turns a loop on and off.
    const off = c.struck && mode === 'loop' && c.on[0];
    play(0, null, c.struck && !off, !off);
    c.struck = 0;
  };
  RUN.spectrum = RUN.scope;

  const TEST = Math.round(0.7 * rate); // samples of the tone that tries the speakers: half on the left, half on the right
  /** A custom card's sound, in the order a mixing desk has it: what comes in is measured, then low cut, gate, gain, ceiling and balance. */
  RUN.strip = (c) => {
    const { set } = c,
      out = c.out[0],
      mic = c.card.role === 'mic',
      x = mic ? c.sound[0] : null;
    out.fill(0);
    if (x?.live[0]) {
      const [l, r] = x.pair;
      for (let i = 0; i < BLOCK; i++)
        out[i] = set.side === 'left' ? l[i] : set.side === 'right' ? r[i] : (l[i] + r[i]) / 2;
      // How loud it is comes before everything the code sets, so that turning its settings tells nothing more about the room.
      x.pair.forEach((s, n) => {
        for (let i = 0; i < BLOCK; i++) c.tops[n] = Math.max(c.tops[n], Math.abs(s[i]));
      });
    } else if (!mic) {
      for (const from of c.sound)
        for (let l = 0; l < LANES; l++) {
          if (!from.live[l]) continue;
          // Notes come several at once, so each leaves room for the others, and one that no envelope shaped still starts and ends without a click.
          const v = l && !from.shaped ? voices[l - 1] : null,
            by = v ? (v.held || v.kept ? fade : -fade) : 0,
            s = from.out[l],
            k = l ? HEAD : 1;
          let g = v ? v.gate : 1;
          for (let i = 0; i < BLOCK; i++) {
            if (v) g = Math.max(0, Math.min(1, g + by));
            out[i] += s[i] * g * k;
          }
        }
      for (let i = 0; i < BLOCK; i++) c.tops[0] = Math.max(c.tops[0], Math.abs(out[i]));
      c.tops[1] = c.tops[0];
    }
    let top = 0;
    for (let i = 0; i < BLOCK; i++) {
      if (!Number.isFinite(out[i])) out[i] = 0;
      top = Math.max(top, Math.abs(out[i]));
    }
    if (set.lowCut) {
      const g = Math.tan((Math.PI * set.lowCut) / rate),
        k = Math.SQRT2,
        h = 1 / (1 + g * (g + k));
      for (let i = 0; i < BLOCK; i++) {
        const v3 = out[i] - c.b,
          v1 = h * (c.a + g * v3),
          v2 = c.b + g * v1;
        c.a = 2 * v1 - c.a;
        c.b = 2 * v2 - c.b;
        out[i] -= k * v1 + v2;
      }
      if (!Number.isFinite(c.a + c.b)) c.a = c.b = 0;
    } else c.a = c.b = 0;
    // The gate goes by the loudness the card shows, its gain included. It opens at once, stays open a moment, and closes 4 dB lower than it opened.
    const level = decibelsOf(top) + set.gain,
      enough = set.gate === null || level >= set.gate - (c.wait > 0 ? 4 : 0);
    c.wait = enough ? 0.15 * rate : c.wait - BLOCK;
    const gate = c.wait > 0 ? 1 : 0,
      was = c.gain * c.gate;
    c.gate += (gate - c.gate) * (1 - Math.exp(-BLOCK / ((gate ? 0.003 : 0.05) * rate)));
    c.gain += ((set.mute ? 0 : ratioOf(set.gain)) - c.gain) * (1 - Math.exp(-BLOCK / (0.012 * rate)));
    const now = c.gain * c.gate;
    for (let i = 0; i < BLOCK; i++) out[i] *= was + ((now - was) * (i + 1)) / BLOCK;
    const most = Math.min(ratioOf(CEILING), ratioOf(set.ceiling));
    c.hold([out], most);
    c.live[0] = 1;
    if (mic) return;
    const left = Math.min(1, 1 - set.balance),
      right = Math.min(1, 1 + set.balance),
      dl = (left - c.left) / BLOCK,
      dr = (right - c.right) / BLOCK;
    if (open.has(c.card.id))
      for (let i = 0; i < BLOCK; i++) {
        loud[0][i] += out[i] * (c.left + dl * (i + 1));
        loud[1][i] += out[i] * (c.right + dr * (i + 1));
      }
    c.left = left;
    c.right = right;
    for (let i = 0; i < BLOCK && c.beep > 0; i++, c.beep--) {
      const at = (TEST - c.beep) % (TEST / 2),
        long = TEST / 2,
        edge = Math.min(1, at / (0.02 * rate), (long - at) / (0.02 * rate));
      loud[c.beep > TEST / 2 ? 0 : 1][i] += Math.sin((2 * Math.PI * 660 * at) / rate) * Math.min(0.1, most) * edge;
    }
  };

  /** The next block. sounds: what comes from outside, a block for each in the order of outside, or nothing. Answers what the speakers get. */
  function run(sounds = []) {
    speakers.fill(0);
    loud[0].fill(0);
    loud[1].fill(0);
    outside.forEach((id, i) => {
      const c = made.get(id),
        s = sounds[i],
        [l, r] = Array.isArray(s) ? s : [s, s]; // one side, or both
      c.live[0] = l ? 1 : 0;
      if (l) {
        c.pair[0].set(l);
        c.pair[1].set(r || l);
        if (r && r !== l) for (let n = 0; n < BLOCK; n++) c.out[0][n] = (l[n] + r[n]) / 2;
        else c.out[0].set(l);
      }
    });
    for (const v of voices) {
      if (!v.awake) continue;
      v.busy = false;
      v.glide ||= new Float32Array(BLOCK / STEP);
      const to = v.bend + (wheels.get(v.from) || 0);
      for (let i = 0; i < v.glide.length; i++) {
        v.bent += (to - v.bent) * ease;
        v.glide[i] = v.bent;
      }
    }
    for (const c of cards) {
      for (const k of Object.values(c.knobs))
        if (k.now !== k.to) {
          k.now += k.by;
          if (k.by >= 0 === k.now >= k.to) k.now = k.to;
        }
      c.live.fill(0);
      RUN[c.card.app](c);
    }
    for (const v of voices) {
      if (!v.awake) continue;
      v.fresh = v.again = false;
      const down = v.held || v.kept;
      v.gate = Math.max(0, Math.min(1, v.gate + (down ? 1 : -1) * fade * BLOCK));
      if (!down && !v.busy && v.gate === 0) v.awake = false;
    }
    holdAll(loud, ratioOf(CEILING)); // several cards together can be too loud
    return speakers;
  }
  return {
    wire,
    turn,
    hear,
    strike,
    run,
    /** What custom cards play, left and right, in the block that run() just made. */
    sides: () => loud,
    /** A custom card's settings, and its tone that tries the speakers. */
    set(id, settings) {
      const c = made.get(id);
      if (c?.set) c.set = stripOf(settings, c.set);
    },
    beep(id) {
      const c = made.get(id);
      if (c?.set && c.beep <= 0) c.beep = TEST;
    },
    /** What a Sample card plays: samples from -1 to 1, so many a second. Nothing when it's emptied. */
    load(id, samples, its) {
      if (samples?.length) tapes.set(id, { samples, rate: its });
      else tapes.delete(id);
    },
    /** Record what's plugged into a Sample card, or stop. It comes in pieces, with look(). */
    record(id, is) {
      const c = made.get(id);
      if (c?.on) c.take = is ? c.take || [] : null;
    },
    /** Which Volume cards are on. */
    listen: (ids) => {
      open = new Set(ids);
    },
    /** What a card gives out now, all its notes together, into a block. */
    tap(id, into) {
      into.fill(0);
      const c = made.get(id);
      if (!c) return;
      for (let l = 0; l < LANES; l++)
        if (c.live[l])
          for (let i = 0; i < BLOCK; i++)
            into[i] += c.out[l][i] * (['volume', 'strip'].includes(c.card.app) ? 1 : HEAD);
    },
    /** For the cards to draw: how loud each Volume card was since last asked, and what each Scope and Spectrum saw last, oldest first. */
    look() {
      // and for a Sample card, what was recorded since, and how far along each of its notes is
      const levels = [],
        seen = [],
        taken = [],
        places = [],
        strips = [];
      for (const c of cards) {
        if (c.card.app === 'volume') {
          levels.push([c.card.id, c.peak]);
          c.peak = 0;
        }
        if (c.set) {
          strips.push([c.card.id, c.tops.map(decibelsOf)]);
          c.tops = [0, 0];
        }
        if (c.take?.length) {
          const all = new Float32Array(c.take.length * BLOCK);
          c.take.forEach((t, i) => all.set(t, i * BLOCK));
          taken.push([c.card.id, all]);
          c.take = [];
        }
        if (c.on?.some(Boolean))
          places.push([
            c.card.id,
            [...c.on.keys()].filter((l) => c.on[l]).map((l) => c.at[l] / (tapes.get(c.card.id)?.samples.length || 1)),
            c.on[0],
          ]);
        if (c.seen) {
          const s = new Float32Array(c.seen.length);
          s.set(c.seen.subarray(c.at));
          s.set(c.seen.subarray(0, c.at), c.seen.length - c.at);
          seen.push([c.card.id, s]);
        }
      }
      return { levels, seen, taken, places, strips, notes: voices.filter((v) => v.awake).length };
    },
  };
}
