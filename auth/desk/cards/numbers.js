// Cards that give out a number, many times a second, to move something else: a filter's slider, say. It runs from 0 to 1, or on a Slider and a
// Range card between the two ends set there (basics/slider.html and range.html).
// Mic (how loud it is, and its sound for a recording), Mouse, Slider and Wave. A Range card takes one and gives it on changed. The microphone only listens after Start
// is pressed, and stops when its card is closed or the board is left. Nothing is sent anywhere.

import { UNIT, inverted, ranged, sliderAt } from './number-rules.js';
import { makeHost } from '../basics/host.js';
import { isOpenKind } from '../basics/open-kinds.js';
import { get } from '../shared/parts.js';
import { LEFT } from '../sound/mixing.js';

/** Which panes keep a value with the board, and where it starts. */
export const VALUES = { mic: 0.5, slider: 0.5, wave: 0.5, lights: 0.7 }; // lights: how bright (lights.js)
export const valueOf = (pane) =>
  pane?.app === 'slider'
    ? sliderAt(pane)
    : Number.isFinite(pane?.value)
      ? Math.max(0, Math.min(1, pane.value))
      : (VALUES[pane?.app] ?? 0);

/** Seconds a wave takes to go up and down once: 30 at the slowest, a quarter at the fastest. */
export const period = (speed) => 30 * (0.25 / 30) ** speed;
/** Where in its cycle a wave is, 0 to 1, after some seconds at this speed. It goes on from where it was, so a new speed never makes it jump. */
export const further = (phase, seconds, speed) => (phase + Math.max(0, seconds) / period(speed)) % 1;
/** A wave's shapes: what each gives, 0 to 1, at a point in its cycle, 0 to 1. The first is what a new wave has. */
export const SHAPES = {
  sine: { label: 'Sine', at: (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t) },
  triangle: { label: 'Triangle', at: (t) => 1 - Math.abs(2 * t - 1) },
  saw: { label: 'Saw', at: (t) => t },
  square: { label: 'Square', at: (t) => (t < 0.5 ? 0 : 1) },
};
export const shapeOf = (pane) => (Object.hasOwn(SHAPES, pane?.shape) ? pane.shape : 'sine');
/** The path of three cycles of a shape, 100 wide and 100 high each. flip: the other way up. */
export function wavePath(shape, flip = false) {
  const at = flip ? (t) => inverted(SHAPES[shape].at(t)) : SHAPES[shape].at,
    points = [];
  // Just before each step too, so a saw's and a square's edges stand straight up.
  for (let c = 0; c < 3; c++)
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      if (t === 0.5) points.push([c + t, at(0.49999)]);
      points.push([c + t, at(Math.min(t, 0.99999))]);
    }
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${+(x * 100).toFixed(2)} ${+(100 - y * 100).toFixed(2)}`).join('');
}
/** How loud samples are, 0 to 1, as ears hear it (decibels). sensitivity 0 to 1 brings quieter sounds up. */
export function loudness(samples, sensitivity) {
  let sum = 0;
  for (const s of samples) sum += s * s;
  const db = 10 * Math.log10(sum / samples.length + 1e-12),
    floor = -30 - 40 * sensitivity;
  return Math.max(0, Math.min(1, (db - floor) / 35));
}

const PROBLEMS = {
  NotAllowedError: 'The browser didn’t allow the microphone. Allow it for this site, then try again.',
  NotFoundError: 'There’s no microphone on this device.',
  NotReadableError: 'Another app is using the microphone. Close it there, then try again.',
};

/** As makeNumbers, once the scripts of the open cards are here. */
export async function bringNumbers(h, desk) {
  const kinds = ['slider', 'wave', 'range'],
    all = await Promise.all(kinds.map((k) => get(`basics/card-${k}.js`)));
  return makeNumbers(h, { ...desk, codes: Object.fromEntries(kinds.map((k, i) => [k, all[i]])) });
}
/** h: the desk's helpers { el, fill }. pane(id): that pane, if it's on the open board. save(id, change): keep a card's value or shape.
 *  numberInto(id, inlet): the number coming into a card, or null. endsInto(id, inlet): between which numbers that stays (cords/number-ends.js). mixing: who has the speaker and the microphone (mixing.js). */
export function makeNumbers(
  h,
  { pane, save, numberInto = () => null, endsInto = () => UNIT, mixing = null, codes = {} },
) {
  const { el, fill, iconButton } = h;
  const host = makeHost(h, { pane, save, numberInto, endsInto }); // the cards whose code is open (basics/)
  const mics = new Map(); // pane id → { state: off | starting | on, problem, stream, sound, meter, samples, level, at, turn }
  const waves = new Map(); // pane id → { phase, at, reading }
  const passing = new Set(); // the Range cards being read right now
  const views = new Set();
  const mouse = { x: 0.5, y: 0.5 };
  let looping = false;
  const follow = (e) => {
    mouse.x = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
    mouse.y = Math.max(0, Math.min(1, 1 - e.clientY / window.innerHeight));
  };
  window.addEventListener('pointermove', follow, { passive: true, capture: true });
  window.addEventListener('pointerdown', follow, { passive: true, capture: true });

  const mic = (id) => {
    if (!mics.has(id)) mics.set(id, { state: 'off', problem: '', stream: null, sound: null, level: 0, at: 0, turn: 0 });
    return mics.get(id);
  };
  function release(m) {
    for (const t of [...(m.stream?.getTracks() || []), ...(m.lent || [])]) t.stop(); // a copy that's still used would keep the microphone on
    m.sound?.close().catch(() => {});
    Object.assign(m, { state: 'off', problem: '', stream: null, lent: null, sound: null, meter: null, level: 0 });
    mixing?.letGo(m);
  }
  async function start(id) {
    const m = mic(id),
      turn = ++m.turn;
    release(m);
    if (!navigator.mediaDevices?.getUserMedia) {
      m.problem = 'This browser can’t use a microphone here.';
      return refresh();
    }
    m.state = 'starting';
    refresh();
    let sound, stream, meter;
    const failed = (text) => {
      for (const t of stream?.getTracks() || []) t.stop();
      sound?.close().catch(() => {});
      if (m.turn === turn) {
        m.state = 'off';
        m.problem = text;
        mixing?.letGo(m);
        refresh();
      }
    };
    mixing?.take(m, true);
    try {
      sound = new AudioContext();
    } catch (e) {
      // made while the press still counts, or Safari keeps it silent
      console.error(e);
      return failed('This browser couldn’t start its sound. Close other tabs that use sound, then try again.');
    }
    // As the room sounds: the clean-up meant for calls would flatten music and quiet sounds.
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      return failed(PROBLEMS[e.name] || 'The microphone couldn’t start. Check that it’s connected, then try again.');
    }
    // Stopped, closed or started again while the browser was asking: this one isn't wanted.
    if (m.turn !== turn || mics.get(id) !== m) {
      for (const t of stream.getTracks()) t.stop();
      sound.close().catch(() => {});
      return;
    }
    try {
      meter = sound.createAnalyser();
      meter.fftSize = 1024;
      sound.createMediaStreamSource(stream).connect(meter);
    } catch (e) {
      console.error(e);
      return failed(
        'This browser can’t listen to that microphone. Choose another one in its settings, then try again.',
      );
    }
    sound.resume().catch(() => {});
    Object.assign(m, {
      state: 'on',
      stream,
      sound,
      meter,
      samples: new Float32Array(meter.fftSize),
      at: performance.now(),
    });
    stream.getAudioTracks()[0].addEventListener('ended', () => {
      if (m.stream === stream) {
        stop(id);
        m.problem = 'The microphone was disconnected.';
        refresh();
      }
    });
    refresh();
  }
  function stop(id) {
    const m = mics.get(id);
    if (m) {
      m.turn++;
      release(m);
      refresh();
    }
  }

  mixing?.left?.(() => {
    for (const [id, m] of mics)
      if (m.state !== 'off') {
        stop(id);
        m.problem = LEFT;
        refresh();
      }
  });

  /** How fast a wave goes now: what comes in, on the same scale as its slider, or else where the slider is. */
  const paceOf = (p) => {
    const n = numberInto(p.id, 'speed');
    return valueOf(Number.isFinite(n) ? { value: n } : p);
  };
  /** The number coming into a Range card. The desk refuses cords in a circle; if a board has one all the same, this ends it. */
  function arriving(id) {
    if (passing.has(id)) return null;
    passing.add(id);
    try {
      return numberInto(id, 'level');
    } finally {
      passing.delete(id);
    }
  }
  /** Between which numbers that one stays. In a circle too, this ends. */
  function comes(id) {
    if (passing.has(id)) return UNIT;
    passing.add(id);
    try {
      return endsInto(id, 'level');
    } finally {
      passing.delete(id);
    }
  }
  /** A card's number now, from one of its outlets, or null while it has none to give. */
  function read(id, port) {
    const p = pane(id),
      now = performance.now();
    // An open card's own code gives it, once it's here and the card was drawn.
    const given = isOpenKind(p?.app) ? host.read(id, port) : undefined;
    if (given !== undefined) return given;
    if (p?.app === 'slider') return valueOf(p);
    if (p?.app === 'mouse') return mouse[port] ?? null;
    if (p?.app === 'wave') {
      const w = waves.get(id) || { phase: 0, at: now };
      waves.set(id, w);
      // The wave that sets its speed is read first. The desk refuses cords in a circle; if a board has one all the same, this ends it.
      if (!w.reading) {
        w.reading = true;
        try {
          w.phase = further(w.phase, (now - w.at) / 1000, paceOf(p));
          w.at = now;
        } finally {
          w.reading = false;
        }
      }
      const n = SHAPES[shapeOf(p)].at(w.phase);
      return p.flip ? inverted(n) : n;
    }
    if (p?.app === 'range') {
      const n = arriving(id);
      return Number.isFinite(n) ? ranged(n, p, comes(id)) : null;
    }
    const m = p?.app === 'mic' && port === 'level' ? mics.get(id) : null;
    if (m?.state !== 'on') return null;
    if (now - m.at > 8) {
      m.meter.getFloatTimeDomainData(m.samples);
      // Up at once, and down over about a third of a second, so what it moves doesn't jitter.
      m.level = Math.max(loudness(m.samples, valueOf(p)), m.level * Math.exp(-(now - m.at) / 150));
      m.at = now;
    }
    return m.level;
  }
  /** A microphone's sound, for a recording: a track of its own to stop, or null. */
  const hasSound = (id) => mics.get(id)?.stream?.getAudioTracks()[0]?.readyState === 'live';
  function soundOf(id) {
    const m = mics.get(id),
      track = m?.stream?.getAudioTracks()[0]?.clone() || null;
    if (track) m.lent = [...(m.lent || []).filter((t) => t.readyState === 'live'), track];
    return track;
  }

  // ---------- cards ----------
  const range = (p, label) => {
    const input = el('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.01',
      'aria-label': label,
      oninput: (e) => save(p.id, { value: Number(e.target.value) }),
    });
    input.value = String(valueOf(p));
    return input;
  };
  const labelled = (name, input) => el('label', {}, el('span', {}, name), input);
  /** What there is to look at, over the card's bar. */
  const look = (...kids) => el('div', { class: 'card-look' }, ...kids),
    bar = (...kids) => el('div', { class: 'card-bar' }, ...kids);
  /** A bar that shows one outlet's number. */
  function gauge(view, port, name) {
    const fillBar = el('span', { class: 'card-fill' });
    view.gauges.push(() => fillBar.style.setProperty('--at', String(read(view.id, port) ?? 0)));
    return el(
      'div',
      { class: 'card-row' },
      name ? el('span', {}, name) : null,
      el('div', { class: 'card-gauge' }, fillBar),
    );
  }
  function view(p) {
    const v = { id: p.id, gauges: [], refresh() {} };
    if (isOpenKind(p.app)) v.root = host.view(p, codes[p.app]);
    else if (p.app === 'mouse')
      v.root = el(
        'div',
        { class: 'card-root number-card' },
        look(el('div', { class: 'card-rows' }, gauge(v, 'x', 'Across'), gauge(v, 'y', 'Up'))),
      );
    else {
      const note = el('div', { class: 'card-off' });
      const on = el(
        'div',
        { class: 'number-on' },
        look(gauge(v, 'level')),
        bar(
          iconButton('stop', 'Stop', () => stop(p.id)),
          labelled('Sensitivity', range(p, 'Sensitivity')),
        ),
      );
      v.root = el('div', { class: 'card-root number-card' }, note, on);
      v.refresh = () => {
        const m = mic(p.id);
        note.hidden = m.state === 'on';
        on.hidden = m.state !== 'on';
        if (m.state !== 'on')
          fill(
            note,
            el(
              'p',
              { role: 'status' },
              m.state === 'starting' ? 'Waiting for the microphone…' : m.problem || 'The sound stays in this browser.',
            ),
            m.state === 'off' ? iconButton('mic', 'Start', () => start(p.id), { class: 'icon card-start' }) : null,
          );
        h.turns(p.id, {
          on: m.state === 'on',
          busy: m.state === 'starting',
          problem: m.problem,
          flip: () => (mic(p.id).state === 'off' ? start(p.id) : stop(p.id)),
        });
      };
    }
    views.add(v);
    v.refresh();
    if (!looping) {
      looping = true;
      requestAnimationFrame(frame);
    }
    return v.root;
  }
  function frame() {
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v);
        continue;
      }
      const drawn = v.root.isConnected && !v.root.hidden && !v.root.closest('.collapsed, .tucked');
      if (!drawn) continue;
      for (const g of v.gauges) g();
      host.tick(v.id);
    }
    looping = views.size > 0;
    if (looping) requestAnimationFrame(frame);
  }
  function refresh() {
    for (const v of views) v.refresh();
  }
  /** Only these panes are still on the open board: let the others go, their microphones too. */
  function keep(ids) {
    for (const [id, m] of mics)
      if (!ids.has(id)) {
        m.turn++;
        release(m);
        mics.delete(id);
      }
    host.keep(ids);
    for (const id of waves.keys()) if (!ids.has(id)) waves.delete(id);
  }
  return { view, read, soundOf, hasSound, keep };
}
