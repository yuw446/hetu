// The synth cards: a Piano to play, an Oscillator, an Envelope, a Sound filter, a Scope, a Spectrum and a Volume card, wired with cords like a
// Pure Data patch, and the Pads and Sample cards of a sampler (sample.js). All those of the open board make their sound together, in one go, on the browser's sound thread
// (synth-worklet.js); what their settings mean is in synth-rules.js. Nothing sounds until Play is pressed on a Volume card, or
// a key on a Piano card that leads to one, and only while the board is open or goes on in the background (desk.js). The sound stays in this browser.
import {
  KNOBS,
  MAX_FROM_OUTSIDE,
  MODES,
  OCTAVES,
  heardFrom,
  hertz,
  isSynth,
  knobsOf,
  letsThrough,
  modeOf,
  octaveOf,
  says,
  carries,
  soundRole,
  speakersFrom,
  stripOf,
  timeMarks,
  whoseMic,
  wiring,
} from './synth-rules.js';
import { sliderOf, typedKnob } from './synth-sliders.js';
import { FLOOR, TOP, acrossOf, loudestOf, noteOf, outline, pitchText, spectrumOf } from './spectrum.js';
import { chartAxes, chartLine, makeSlider, setText } from '../shared/kit.js';
import { controlAt } from '../cords/patch.js';
import { drawEnvelope } from './envelope.js';
import { makeSampler } from './sample.js';
import { SPANS, middleOf, minus, readsOn, spanOf, wordsOver } from '../cards/number-rules.js';
import { agoMarks, makeTrace } from '../cords/trace.js';
import { SHAPES, loudness, shapeOf, wavePath } from '../cards/numbers.js';

const TAPS = 4;
const NAMES = {
  tune: 'Tune',
  bend: 'Bend',
  cutoff: 'Cutoff',
  peak: 'Peak',
  sweep: 'Sweep',
  start: 'Start',
  end: 'End',
};
const OCTAVE_NAMES = {
  slow: 'Slow',
  '-2': '2 octaves down',
  '-1': '1 octave down',
  0: 'As played',
  1: '1 octave up',
  2: '2 octaves up',
};
// Keys on the computer's own keyboard, by where they are and not what they say: the row from A plays the white ones.
const TYPED = [
  'KeyA',
  'KeyW',
  'KeyS',
  'KeyE',
  'KeyD',
  'KeyF',
  'KeyT',
  'KeyG',
  'KeyY',
  'KeyH',
  'KeyU',
  'KeyJ',
  'KeyK',
  'KeyO',
  'KeyL',
  'KeyP',
  'Semicolon',
];
const BLACK = new Set([1, 3, 6, 8, 10]),
  KEYS = 25,
  TONES = ['C', 'C sharp', 'D', 'D sharp', 'E', 'F', 'F sharp', 'G', 'G sharp', 'A', 'A sharp', 'B'];
const PITCHES = [
  [100, '100 Hz'],
  [1000, '1 kHz'],
  [10_000, '10 kHz'],
].map(([hz, text]) => [acrossOf(hz), text]); // the lines behind what's drawn from low to high
const lowest = (p) => 48 + 12 * Number(p.octave || 0);

/**
 * h: the desk's helpers. pane(id): that pane, if it's on the open board. set(id, change): keep something with it. layout(): the open
 * board's. numberInto(id, inlet): the number coming in, or null. endsInto(id, inlet): between which numbers it stays. heard(id, event): a Piano card's note goes on. sound: { has(id), track(id) }:
 * whether another card, a Mic say, gives sound now, and a track of it to stop when done. keep(id, change), there(id) and kept(): for sample.js.
 * The sound of custom cards with a sound socket is made here too (strips, for made-sound.js).
 */
export function makeSynthCards(
  h,
  { pane, set, layout, numberInto, endsInto, heard, sound, keep: keepOn, there, kept },
) {
  const { el, fill, iconButton, setIcon } = h;
  const views = new Set(),
    on = new Set(),
    stopped = new Set(); // on: the Volume cards that play, and what draws a sound by itself. stopped: those turned off by hand
  const levels = new Map(),
    seen = new Map(),
    given = new Map(),
    held = new Map(); // held: Piano card → its notes that are down
  const strips = new Map(); // custom card → { set: its settings, stream: its microphone's, tops(peaks): told how loud it is, changed(): it started, stopped or failed }
  let speaker = ''; // the one picked for custom cards, '' for the usual one
  let run = null,
    turn = 0,
    starting = false,
    problem = '',
    looping = false;
  const refresh = () => {
    for (const v of views) v.refresh();
    for (const s of strips.values()) s.changed();
  };
  let later = []; // what was played while the sound was starting
  const send = (m) => run?.node.port.postMessage(m);
  const play = (m) => {
    if (run) send(m);
    else if (starting) later.push(m);
  };
  // Safari lets a sound start only as a finger lifts, not as it lands.
  for (const type of ['pointerup', 'click', 'keydown'])
    window.addEventListener(
      type,
      () => {
        if (run && run.ctx.state !== 'running') run.ctx.resume().catch(() => {});
      },
      { capture: true, passive: true },
    );

  // ---------- the sound ----------
  async function start(ids) {
    for (const id of ids) {
      on.add(id);
      stopped.delete(id);
    }
    problem = '';
    if (run) {
      send({ listen: [...on] });
      run.ctx.resume().catch(() => {});
      return refresh();
    }
    if (starting) return refresh();
    const mine = ++turn;
    starting = true;
    refresh();
    let ctx;
    const failed = (text) => {
      ctx?.close().catch(() => {});
      if (mine === turn) {
        quit();
        problem = text;
        refresh();
      }
    };
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      ctx.resume().catch(() => {});
    } catch (e) {
      // made while the press still counts
      console.error(e);
      return failed('This browser couldn’t start its sound. Close other tabs that use sound, then try again.');
    }
    try {
      if (!ctx.audioWorklet) return failed('This browser can’t run synth cards.');
      await ctx.audioWorklet.addModule(new URL('./synth-worklet.js', import.meta.url));
      if (mine !== turn) return void ctx.close().catch(() => {});
      const node = new AudioWorkletNode(ctx, 'hetu-synth', {
        numberOfInputs: MAX_FROM_OUTSIDE,
        numberOfOutputs: 2 + TAPS,
        outputChannelCount: [...Array(1 + TAPS).fill(1), 2],
        channelCount: 2,
        channelCountMode: 'explicit',
      });
      const limit = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 3, ratio: 20, attack: 0.002, release: 0.1 });
      node.connect(limit, 0);
      limit.connect(ctx.destination);
      node.connect(ctx.destination, 1 + TAPS); // held back already (synth-dsp.js)
      if (speaker)
        await ctx.setSinkId?.(speaker).catch(() => {
          speaker = '';
        });
      if (mine !== turn) return void ctx.close().catch(() => {});
      run = { ctx, node, wired: '', inputs: [], taps: [] };
      starting = false;
      node.onprocessorerror = () => failed('The sound stopped with an error. Press Play again.');
      node.port.onmessage = ({ data }) => {
        for (const [id, v] of data.levels) levels.set(id, Math.max(v, (levels.get(id) || 0) * 0.85));
        for (const [id, s] of data.seen) seen.set(id, s);
        for (const [id, tops] of data.strips) strips.get(id)?.tops(tops);
        sampler.got(data);
      };
      given.clear();
      sampler.fresh();
      wire();
      sampler.flow();
      send({ listen: [...on] });
      const missed = later;
      later = [];
      for (const [id, notes] of held)
        for (const e of notes.values())
          if (!missed.some((m) => m.hear?.[0] === id && m.hear[1].note === e.note)) send({ hear: [id, e] }); // the key whose press started it
      for (const m of missed) send(m);
      refresh();
      loop();
    } catch (e) {
      console.error('synth cards:', e);
      failed('The sound couldn’t start here. Reload the page and try again.');
    }
  }
  function quit() {
    turn++;
    starting = false;
    on.clear();
    levels.clear();
    seen.clear();
    given.clear();
    const r = run;
    run = null;
    later = [];
    sampler.ended();
    if (!r) return;
    r.node.port.onmessage = r.node.onprocessorerror = null;
    r.node.port.postMessage({ stop: true });
    for (const i of r.inputs) i?.track?.stop();
    for (const t of r.taps) for (const x of t?.out.stream.getTracks() || []) x.stop();
    r.ctx.close().catch(() => {});
  }
  function quiet(id) {
    on.delete(id);
    levels.delete(id);
    if (on.size) send({ listen: [...on] });
    else quit();
    refresh();
  }
  function stop(id) {
    stopped.add(id);
    quiet(id);
  }

  /** Tell the sound thread how the cards are wired, when that changed. */
  function wire() {
    const w = wiring(layout()),
      now = JSON.stringify(w);
    if (now === run.wired) return;
    run.wired = now;
    run.outside = w.outside;
    send({
      wire: {
        ...w,
        cards: w.cards.map((c) => ({
          ...c,
          knobs: knobsOf(pane(c.id)),
          ...(c.role ? { set: strips.get(c.id)?.set } : {}),
        })),
      },
    });
  }
  /** Once a frame while it sounds: what the cords and sliders say now, and the sounds from other cards. */
  function bring() {
    wire();
    sampler.flow();
    for (const p of layout().panes)
      if (isSynth(p))
        for (const name of Object.keys(KNOBS[p.app])) {
          const v = at(p, name),
            key = `${p.id} ${name}`;
          if (Math.abs(v - (given.get(key) ?? -1)) >= 0.0005) {
            given.set(key, v);
            send({ turn: [p.id, name, v] });
          }
        }
    for (let i = 0; i < MAX_FROM_OUTSIDE; i++) {
      const from = run.outside[i],
        mine = whoseMic(from),
        stream = mine && strips.get(mine)?.stream,
        has = mine ? !!stream : from && sound.has(from),
        old = run.inputs[i];
      if (old && (old.from !== from || !has || old.stream !== (stream || null) || old.track?.readyState === 'ended')) {
        old.node?.disconnect();
        old.track?.stop();
        run.inputs[i] = null;
      }
      if (!has || run.inputs[i]) continue;
      const track = mine ? stream.getAudioTracks()[0]?.clone() : sound.track(from);
      if (!track) continue;
      const made = (run.inputs[i] = { from, track, node: null, stream: stream || null });
      try {
        made.node = run.ctx.createMediaStreamSource(new MediaStream([track]));
        made.node.connect(run.node, 0, i);
      } catch (e) {
        console.error('synth cards:', e);
        problem = 'That sound can’t come into a synth in this browser.';
        refresh();
      }
    }
  }
  /** The inlet that moves a setting: one on top of the card, or the socket of its slider on the side. */
  const portFor = (name) => (['tune', 'cutoff', 'level'].includes(name) ? name : `at-${name}`);
  /** A setting now: from the cord plugged into it, or else its slider. */
  const at = (p, name) => numberInto(p.id, portFor(name)) ?? knobsOf(p)[name];

  // ---------- for other cards ----------
  const hasSound = (id) => {
    const p = pane(id);
    return !!run && carries(p) && (soundRole(p) !== 'mic' || !!strips.get(id)?.stream);
  };
  /** A track of what a card gives out, to stop when done. As many cards as there are taps can be listened to at once. */
  function soundOf(id) {
    if (!hasSound(id)) return null;
    let i = run.taps.findIndex((t) => t?.id === id);
    if (i < 0) {
      const wanted = new Set(
        layout()
          .cables.filter((c) => !carries(pane(c.to)))
          .map((c) => c.from),
      );
      i = Array.from({ length: TAPS }, (_, n) => n).find((n) => !run.taps[n] || !wanted.has(run.taps[n].id)) ?? -1;
      if (i < 0) return null;
      const out = run.taps[i]?.out || new MediaStreamAudioDestinationNode(run.ctx, { channelCount: 1 });
      if (!run.taps[i]) run.node.connect(out, i + 1);
      run.taps[i] = { id, out };
      send({ taps: Array.from({ length: TAPS }, (_, n) => run.taps[n]?.id || '') });
    }
    return run.taps[i].out.stream.getAudioTracks()[0]?.clone() || null;
  }
  /** Set off the envelopes and samples plugged into a trigger outlet of any card. Answers whether there were some. */
  function fire(id, outlet = null) {
    let any = false;
    for (const c of layout().cables)
      if (c.from === id && (!outlet || c.out === outlet) && controlAt(c.in) && pane(c.to)?.app === 'pads') {
        any = true;
        sampler.hit(c.to, Number(c.in.slice(3)));
      }
    for (const c of layout().cables)
      if (
        c.from === id &&
        (!outlet || c.out === outlet) &&
        c.in === 'hit' &&
        ['env', 'sample'].includes(pane(c.to)?.app)
      ) {
        any = true;
        play({ strike: c.to });
      }
    return any;
  }
  /** A note, or something done to one, from a MIDI, a Piano or a Pads card. */
  function midi(id, e) {
    play({
      hear: [
        id,
        {
          kind: e.kind,
          device: e.device,
          channel: e.channel,
          note: e.note,
          value: e.value,
          knob: e.knob,
          bend: e.bend,
        },
      ],
    });
  }

  function loop() {
    if (!looping) {
      looping = true;
      requestAnimationFrame(frame);
    }
  }
  function frame() {
    if (run) bring();
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        v.gone?.();
        views.delete(v);
        continue;
      }
      v.always?.();
      if (!v.root.closest('.collapsed, .tucked')) v.tick();
    }
    looping = views.size > 0 || !!run;
    if (looping) requestAnimationFrame(frame);
  }

  // ---------- the cards ----------
  const turnKnob = (id, name, v) => {
    const p = pane(id);
    if (p) set(id, { knobs: { ...p.knobs, [name]: v } });
  };
  /** A slider for one setting, which follows a cord plugged into it. stands: its name over it, not in front. */
  function knob(v, name, stands = false) {
    const input = el('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.001',
      'aria-label': NAMES[name],
      oninput: () => {
        turnKnob(v.id, name, Number(input.value));
        v.tick();
      },
    });
    const value = el(stands ? 'small' : 'output'),
      p = pane(v.id);
    const slider = makeSlider(input, {
        from: 0,
        to: 1,
        step: 0.005,
        fine: 0.001,
        ...sliderOf(p, name),
        words: (k) => says(p, name, k),
        typed: (text) => typedKnob(p, name, text),
        out: value,
      }),
      high = name === 'tune' && octaveOf(p);
    const tick = () => {
      const p = pane(v.id);
      if (!p) return;
      // A slow wave's tune is a speed, with other marks and points: the row is made again.
      if (high && (high === 'slow') !== (octaveOf(p) === 'slow')) {
        v.ticks.splice(v.ticks.indexOf(tick), 1);
        return row.replaceWith(knob(v, name, stands));
      }
      const k = at(p, name),
        text = says(p, name, k);
      if (Math.abs(Number(input.value) - k) > 0.00005) input.value = String(k);
      if (value.textContent !== text && !slider.typing()) {
        setText(value, text);
        input.setAttribute('aria-valuetext', text);
      }
      h.driven().show(input, v.id, portFor(name));
    };
    v.ticks.push(tick);
    const row = stands
      ? el(
          'label',
          { class: 'card-field', 'data-control': portFor(name) },
          el('span', {}, NAMES[name]),
          slider.root,
          value,
        )
      : el(
          'label',
          { class: 'card-row', 'data-control': portFor(name) },
          el('span', {}, NAMES[name]),
          slider.root,
          value,
        );
    return row;
  }
  /** key: the setting it changes, or what to do with the choice. */
  function choose(v, label, options, now, key) {
    const select = el(
      'select',
      {
        'aria-label': label,
        onchange: () => {
          if (typeof key === 'function') key(select.value);
          else set(v.id, { [key]: select.value });
          v.tick();
        },
      },
      options.map(([k, name]) => el('option', { value: k }, name)),
    );
    v.ticks.push(() => {
      const k = now(pane(v.id) || {});
      if (document.activeElement !== select && select.value !== k) select.value = k;
    });
    return select;
  }
  /** A line across the card, drawn again when what(p) changes. It's 100 high and wide wide. axes: the lines behind it (kit.js). */
  function drawing(v, wide, what, label, axes) {
    const box = el('div', { class: 'card-chart', role: 'img', 'aria-label': label }),
      line = chartLine(box, wide);
    chartAxes(box, axes);
    let drawn = '';
    v.ticks.push(() => {
      const p = pane(v.id),
        d = p ? what(p) : drawn;
      if (d !== drawn) {
        drawn = d;
        line.setAttribute('d', d);
      }
    });
    return box;
  }
  const path = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const filterPath = (p) =>
    path(
      Array.from({ length: 97 }, (_, i) => {
        const db =
          20 * Math.log10(letsThrough(modeOf(p), 20 * 1000 ** (i / 96), hertz(at(p, 'cutoff')), at(p, 'peak')) + 1e-6);
        return [(i / 96) * 100, Math.max(0, Math.min(120, (100 * (26 - db)) / 66))];
      }),
    );

  /** The same lines on a canvas, with their words. Answers how far down the picture goes: the words under it stand below. */
  function axes(c, root, wide, high, k, { up = [], across = [] }, foot = high - 18 * k) {
    const look = getComputedStyle(root);
    c.save();
    c.strokeStyle = look.getPropertyValue('--rule');
    c.fillStyle = look.getPropertyValue('--dim');
    c.lineWidth = k * (parseFloat(look.getPropertyValue('--hair')) || 1);
    c.font = `${11 * k}px ${look.fontFamily}`;
    const line = (...to) => {
      c.beginPath();
      c.moveTo(to[0], to[1]);
      c.lineTo(to[2], to[3]);
      c.stroke();
    };
    line(0, foot, wide, foot);
    c.textAlign = 'center';
    for (const [x, text] of across) {
      line(x * wide, 0, x * wide, foot);
      c.fillText(text, x * wide, high - 5 * k);
    }
    c.textAlign = 'left';
    for (const [y, text] of up) {
      line(0, foot * (1 - y), wide, foot * (1 - y));
      if (text) c.fillText(text, 6 * k, foot * (1 - y) - 3 * k);
    }
    c.restore();
    return foot;
  }
  /**
   * A card that draws the sound coming in: draw(samples or null, its canvas's pen, width, height, pixels to a dot), once a frame.
   * also: something else it can draw, { plugged(), there(), off: what to say while there's nothing, draw(pen, width, height, pixels to a dot) }.
   * With both, the sound has the upper half.
   */
  function watching(v, label, draw, bar = null, also = null) {
    const canvas = el('canvas', { role: 'img', 'aria-label': label }),
      note = el('p', { class: 'card-empty', role: 'status' }),
      empty = el('div', { class: 'card-off' }, note);
    fill(v.root, el('div', { class: 'card-look full' }, canvas, empty), bar);
    v.ticks.push(() => {
      byItself(v.id); // first, since it can stop the sound
      const plugged = layout().cables.some((c) => c.to === v.id && c.in === 'sound'),
        s = plugged && run && seen.get(v.id),
        more = !!also?.plugged() && also.there();
      empty.hidden = !!s || more;
      canvas.style.visibility = empty.hidden ? '' : 'hidden';
      if (!s) draw(null);
      if (!s && !more) {
        const text = plugged
          ? heardFrom(layout(), v.id).length
            ? 'Off. Start the card the sound comes from.'
            : 'Off. Press Play on a Volume card.'
          : also?.plugged()
            ? also.off
            : also
              ? 'Plug a number or a sound into an inlet on top.'
              : 'Plug a sound into the inlet on top.';
        if (note.textContent !== text) note.textContent = text;
        return;
      }
      const r = canvas.clientWidth,
        high = canvas.clientHeight,
        k = devicePixelRatio || 1;
      if (!r || !high) return;
      if (canvas.width !== Math.round(r * k) || canvas.height !== Math.round(high * k)) {
        canvas.width = Math.round(r * k);
        canvas.height = Math.round(high * k);
      }
      const c = canvas.getContext('2d'),
        tall = s && more ? canvas.height / 2 : canvas.height;
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.strokeStyle = c.fillStyle = getComputedStyle(canvas).color;
      if (s) {
        c.save();
        draw(s, c, canvas.width, tall, k);
        c.restore();
      }
      if (more) {
        c.save();
        c.translate(0, canvas.height - tall);
        also.draw(c, canvas.width, tall, k);
        c.restore();
      }
    });
  }
  /** A Scope or a Spectrum draws a Mic or a Pd patch that's on without a Volume card, and without playing it out loud. */
  const tried = new Set();
  function byItself(id) {
    const live = heardFrom(layout(), id).some((from) => sound.has(from));
    if (live && !on.has(id) && !tried.has(id)) {
      tried.add(id);
      start([id]);
    } // once, so that one that fails isn't tried for ever
    if (!live) {
      tried.delete(id);
      if (on.has(id)) quiet(id);
    }
  }

  const sampler = makeSampler(h, {
    pane,
    set,
    layout,
    heard,
    sound,
    keep: keepOn,
    there,
    kept,
    send,
    start,
    quiet,
    held,
    knob,
    choose,
    redraw: refresh,
    run: () => run,
    isOn: (id) => on.has(id),
    wasStopped: (id) => stopped.has(id),
    strike: (id) => play({ strike: id }),
    canPlay: (id) => canPlay(id),
  });
  const DRAW = {
    osc(v) {
      const shape = choose(
          v,
          'Shape',
          Object.entries(SHAPES).map(([k, s]) => [k, s.label]),
          shapeOf,
          'shape',
        ),
        octave = choose(
          v,
          'Height',
          OCTAVES.map((o) => [o, OCTAVE_NAMES[o]]),
          octaveOf,
          'octave',
        );
      octave.dataset.free = '';
      fill(
        v.root,
        el(
          'div',
          { class: 'card-look' },
          drawing(v, 300, (p) => wavePath(shapeOf(p)), 'Its wave', { up: [[0.5]], across: [[1 / 3], [2 / 3]] }),
          el('div', { class: 'card-rows' }, knob(v, 'tune'), knob(v, 'bend')),
        ),
        el('div', { class: 'card-bar' }, shape, octave),
      );
    },
    env: (v) =>
      drawEnvelope(v, {
        el,
        fill,
        pane,
        set,
        at,
        driven: (name) => Number.isFinite(numberInto(v.id, portFor(name))),
        show: (e, name) => h.driven().show(e, v.id, portFor(name)),
      }),
    tone(v) {
      fill(
        v.root,
        el(
          'div',
          { class: 'card-look' },
          drawing(v, 100, filterPath, 'What it lets through, low sounds at the left', {
            up: [[20], [0, '0 dB'], [-20, '−20 dB']].map(([db, text]) => [(db + 40) / 66, text]),
            across: PITCHES,
          }),
          el('div', { class: 'card-rows' }, knob(v, 'cutoff'), knob(v, 'peak'), knob(v, 'sweep')),
        ),
        el('div', { class: 'card-bar' }, choose(v, 'What it lets through', Object.entries(MODES), modeOf, 'mode')),
      );
    },
    scope(v) {
      let last = null,
        size = 0.05;
      // A number is too slow for a picture that stands still, so it's drawn as it goes by: now at the right, the past to the left.
      const trace = makeTrace(),
        plugged = () => layout().cables.some((c) => c.to === v.id && c.in === 'level'),
        clock = () => performance.now() / 1000,
        span = () => spanOf(pane(v.id)),
        scale = () => readsOn(endsInto(v.id, 'level'));
      const figure = el('b', {}, '–'),
        bar = el(
          'div',
          { class: 'card-bar', hidden: true },
          choose(
            v,
            'How long it shows',
            SPANS.map((s) => [String(s), `${s} s`]),
            (p) => String(spanOf(p)),
            (s) => set(v.id, { span: Number(s) }),
          ),
          el('p', { class: 'card-figure' }, figure),
        );
      let from = '';
      v.always = () => {
        // also while the card is folded, so that it has a past to show when it opens
        const cord = layout().cables.find((c) => c.to === v.id && c.in === 'level'),
          source = cord ? `${cord.from} ${cord.out}` : '';
        if (source !== from) {
          from = source;
          trace.clear();
        }
        if (cord) trace.add(clock(), numberInto(v.id, 'level'));
      };
      v.ticks.push(() => {
        const n = plugged() ? numberInto(v.id, 'level') : null,
          text = Number.isFinite(n) ? wordsOver(scale(), true)(n) : '–';
        bar.hidden = !plugged();
        setText(figure, text);
      });
      const number = {
        plugged,
        there: () => trace.lines(clock(), span()).length > 0,
        off: 'Nothing yet. Start the card the number comes from.',
        draw(c, wide, high, k) {
          const ink = c.strokeStyle,
            foot = high - 18 * k,
            top = 18 * k,
            right = wide - 10 * k,
            { low, high: most } = scale(),
            y = (n) => foot - 6 * k - (foot - 6 * k - top) * Math.max(0, Math.min(1, (n - low) / (most - low))),
            middle = middleOf({ low, high: most });
          axes(c, v.root, wide, high, k, {
            up: [[most, minus(most)], middle ? [middle] : [0, '0'], [low, minus(low)]].map(([n, text]) => [
              1 - y(n) / foot,
              text,
            ]),
            across: agoMarks(span()).map(([x, text]) => [(x * right) / wide, text]),
          });
          c.strokeStyle = c.fillStyle = ink;
          c.lineWidth = 2 * k;
          c.lineJoin = 'round';
          const lines = trace.lines(clock(), span()),
            end = lines.at(-1)?.at(-1);
          for (const line of lines) {
            c.beginPath();
            for (const [x, n] of line) c.lineTo(x * right, y(n));
            c.stroke();
          }
          if (end && end[0] > 1 - 0.3 / span()) {
            c.beginPath();
            c.arc(end[0] * right, y(end[1]), 4 * k, 0, 7);
            c.fill();
          }
        },
      };
      watching(
        v,
        'What comes in, drawn as a wave',
        (s, c, wide, high, k) => {
          if (!s) {
            last = null;
            return;
          }
          const from = steadyStart(s, last),
            w = s.length / 2;
          last = s.slice(from, from + w);
          let top = 0;
          for (const x of last) top = Math.max(top, Math.abs(x));
          size = Math.max(top, size * 0.97, 0.05);
          const foot = axes(c, v.root, wide, high, k, { up: [[0.5]], across: timeMarks(w / run.ctx.sampleRate) });
          c.beginPath();
          for (let i = 0; i < w; i++) c.lineTo((i / (w - 1)) * wide, foot * (0.5 - (0.42 * last[i]) / size));
          c.lineWidth = 2 * k;
          c.lineJoin = 'round';
          c.stroke();
        },
        bar,
        number,
      );
    },
    spectrum(v) {
      const note = el('b', {}, '–'),
        pitch = el('span', {}, ''),
        what = el('small', {}, ''),
        say = (a, b, c = '') => {
          setText(what, c);
          setText(note, a);
          setText(pitch, b);
        };
      let shown = null,
        of = null,
        strong = null;
      watching(
        v,
        'How strong each pitch is, low ones at the left',
        (s, c, wide, high, k) => {
          if (!s) {
            shown = of = strong = null;
            return say('–', '');
          }
          const step = run.ctx.sampleRate / s.length;
          // Up at once and down slowly, so it can be read.
          if (s !== of) {
            of = s;
            const now = spectrumOf(s);
            shown = shown ? shown.map((x, i) => Math.max(now[i], x * 0.85)) : now;
          }
          const ink = c.strokeStyle,
            foot = axes(c, v.root, wide, high, k, {
              up: [[-20, '−20 dB'], [-40, '−40 dB'], [-60]].map(([db, text]) => [(db - FLOOR) / (TOP - FLOOR), text]),
              across: PITCHES,
            });
          const line = outline(shown, step, Math.max(2, Math.round(wide / k))),
            x = (i) => (i / (line.length - 1)) * wide,
            y = (i) => k + (foot - k) * (1 - line[i]);
          c.fillStyle = c.strokeStyle = ink;
          c.lineJoin = 'round';
          c.beginPath();
          c.moveTo(0, foot);
          line.forEach((_, i) => c.lineTo(x(i), y(i)));
          c.lineTo(wide, foot);
          c.closePath();
          c.globalAlpha = 0.2;
          c.fill();
          c.globalAlpha = 1;
          c.beginPath();
          line.forEach((_, i) => c.lineTo(x(i), y(i)));
          c.lineWidth = 1.5 * k;
          c.stroke();
          strong = loudestOf(shown, step, strong);
          if (strong) say(noteOf(strong.hz), pitchText(strong.hz), 'is strongest');
          else say('–', 'Quiet');
        },
        el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, note, pitch, what)),
      );
    },
    volume(v) {
      const play = iconButton('play', 'Play', () => (on.has(v.id) ? stop(v.id) : start([v.id])), {
        class: 'icon card-go',
      });
      const level = el('span', { class: 'card-fill' }),
        said = el('p', { class: 'card-said bad', role: 'status' });
      const slider = el('input', {
        type: 'range',
        min: '0',
        max: '1',
        step: '0.01',
        'aria-label': 'Volume',
        oninput: () => turnKnob(v.id, 'level', Number(slider.value)),
      });
      fill(
        v.root,
        el(
          'div',
          { class: 'card-look' },
          el(
            'div',
            { class: 'card-rows' },
            el('div', { class: 'card-row' }, el('span', {}, 'Level'), el('div', { class: 'card-gauge' }, level)),
          ),
        ),
        said,
        el(
          'div',
          { class: 'card-bar' },
          play,
          el('label', { 'data-control': 'level' }, el('span', {}, 'Volume'), slider),
        ),
      );
      v.refresh = () => {
        const is = on.has(v.id);
        setIcon(play, is ? 'stop' : 'play', is ? 'Stop' : 'Play');
        play.setAttribute('aria-busy', String(is && starting));
        said.textContent = problem;
        said.hidden = !problem;
        h.turns(v.id, {
          on: is,
          busy: is && starting,
          problem,
          flip: () => (on.has(v.id) ? stop(v.id) : start([v.id])),
        });
      };
      v.ticks.push(() => {
        const p = pane(v.id);
        if (!p) return;
        level.style.setProperty('--at', String(on.has(v.id) ? loudness([levels.get(v.id) || 0], 0.2) : 0));
        const k = at(p, 'level');
        if (Math.abs(Number(slider.value) - k) > 0.005) slider.value = String(k);
        h.driven().show(slider, v.id, 'level');
      });
    },
    piano: drawKeys,
    ...sampler.draw,
  };
  /** Where to start drawing so that the wave stands still: as it goes up through the middle, where it looks most like the last picture. */
  function steadyStart(s, last) {
    const half = s.length / 2;
    let best = 0,
      score = Infinity;
    for (let i = 1; i < half; i++) {
      if (!(s[i - 1] < 0 && s[i] >= 0)) continue;
      if (!last) return i;
      let off = 0;
      for (let j = 0; j < half && off < score; j += 12) off += (s[i + j] - last[j]) ** 2;
      if (off < score) {
        score = off;
        best = i;
      }
    }
    return best;
  }

  // ---------- Piano ----------
  function drawKeys(v) {
    const down = new Map(),
      notes = held.get(v.id) || new Map();
    held.set(v.id, notes); // down: a finger, the mouse or a key → its note
    const keys = Array.from({ length: KEYS }, (_, i) =>
      el('span', { class: `key${BLACK.has(i % 12) ? ' black' : ''}${i > 12 ? ' second' : ''}`, 'data-key': String(i) }),
    );
    const said = el('span', { class: 'card-said', role: 'status' });
    const board = el(
      'div',
      {
        class: 'piano',
        tabindex: '0',
        role: 'application',
        'aria-label': 'Piano keys. A to K on your keyboard play the white ones, the row above the black ones.',
      },
      keys,
    );
    const shift = (by) => {
      const p = pane(v.id),
        to = Math.max(-2, Math.min(2, Number(p.octave || 0) + by));
      allUp();
      set(v.id, { octave: to ? String(to) : undefined });
      v.refresh();
    };
    const lower = iconButton('minus', 'An octave down', () => shift(-1)),
      higher = iconButton('plus', 'An octave up', () => shift(1)),
      range = el('span', { class: 'synth-range' });
    fill(
      v.root,
      el('div', { class: 'card-look' }, board),
      el('div', { class: 'card-bar' }, higher, lower, range, said),
    );
    const tell = (kind, note, value) => {
      const e = {
        kind,
        channel: 1,
        note,
        value,
        ...(kind === 'down' ? { bend: 0, slide: null } : {}),
        device: 'Piano',
        at: Date.now(),
        raw: [kind === 'down' ? 0x90 : 0x80, note, Math.round(value * 127)],
      };
      if (kind === 'down') notes.set(note, e);
      else notes.delete(note);
      heard(v.id, e);
    };
    function press(who, i, force) {
      const p = pane(v.id),
        note = lowest(p) + i;
      if (down.get(who) === note) return;
      lift(who);
      down.set(who, note);
      const had = notes.has(note);
      if (!had) tell('down', note, force);
      show();
      const to = speakersFrom(layout(), v.id),
        off = to.filter((id) => !on.has(id) && !stopped.has(id) && canPlay(id));
      if (off.length) start(off); // pressing a key is asking for sound
      said.textContent = to.length && to.every((id) => stopped.has(id)) ? 'It’s turned off' : '';
      said.title = said.textContent && 'Press Play on the card that plays it out loud';
    }
    function lift(who) {
      const note = down.get(who);
      if (note === undefined) return;
      down.delete(who);
      if (![...down.values()].includes(note)) tell('up', note, 0);
      show();
    }
    const allUp = () => {
      for (const who of [...down.keys()]) lift(who);
    };
    const show = () => {
      const low = lowest(pane(v.id) || {});
      keys.forEach((k, i) => k.classList.toggle('on', notes.has(low + i)));
    };
    const under = (e) => {
      const k = document.elementFromPoint(e.clientX, e.clientY)?.closest('.key');
      return k && board.contains(k) ? k : null;
    };
    // Lower on a key is harder, as at the end of a real one.
    const force = (e, k) => {
      const r = k.getBoundingClientRect();
      return Math.max(0.3, Math.min(1, 0.35 + (0.65 * (e.clientY - r.top)) / r.height));
    };
    board.addEventListener('pointerdown', (e) => {
      const k = under(e);
      if (!k || e.button) return;
      e.preventDefault();
      board.focus({ preventScroll: true });
      try {
        board.setPointerCapture(e.pointerId);
      } catch {}
      press(`p${e.pointerId}`, Number(k.dataset.key), force(e, k));
    });
    board.addEventListener('pointermove', (e) => {
      const who = `p${e.pointerId}`;
      if (!down.has(who)) return;
      const k = under(e);
      if (k) press(who, Number(k.dataset.key), force(e, k));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      board.addEventListener(type, (e) => lift(`p${e.pointerId}`));
    board.addEventListener('keydown', (e) => {
      const i = TYPED.indexOf(e.code);
      if (i < 0 || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) press(e.code, i, 0.8);
    });
    board.addEventListener('keyup', (e) => {
      if (down.has(e.code)) {
        e.stopPropagation();
        lift(e.code);
      }
    });
    board.addEventListener('blur', allUp);
    window.addEventListener('blur', allUp);
    v.gone = () => {
      window.removeEventListener('blur', allUp);
      allUp();
    };
    v.refresh = () => {
      const p = pane(v.id) || {},
        o = Number(p.octave || 0);
      lower.disabled = o <= -2;
      higher.disabled = o >= 2;
      range.textContent = `From C${3 + o}`;
      range.title = `The first key is ${TONES[0]}${3 + o}`;
    };
  }

  function view(p) {
    const v = {
      id: p.id,
      ticks: [],
      refresh() {},
      tick() {
        for (const t of v.ticks) t();
      },
      root: el('div', { class: `card-root synth-card synth-${p.app}` }),
    };
    for (const old of views)
      if (old.id === p.id) {
        old.gone?.();
        views.delete(old);
      }
    DRAW[p.app](v);
    views.add(v);
    v.refresh();
    v.tick();
    loop();
    return v.root;
  }
  // ---------- custom cards with a sound socket ----------
  /** Whether a card can be started from another one's key or pad: a custom card only once its code runs. */
  const canPlay = (id) => !soundRole(pane(id)) || strips.has(id);
  const strip = {
    /** A custom card's code runs, and is told how it goes: { tops(peaks), changed() }. */
    join(id, hear) {
      const old = strips.get(id);
      strips.set(id, { set: stripOf(), stream: null, ...hear });
      if (old) strip.end(id, old);
    },
    /** Its code is gone: it stops, its microphone too. */
    leave(id) {
      const s = strips.get(id);
      if (!s) return;
      strips.delete(id);
      strip.end(id, s);
    },
    end(id, s) {
      strip.hush(s);
      stopped.delete(id);
      if (on.has(id)) quiet(id);
      if (run) send({ set: [id, stripOf()] });
    },
    set(id, settings) {
      const s = strips.get(id);
      if (!s) return;
      s.set = stripOf(settings, s.set);
      if (run) send({ set: [id, s.set] });
    },
    start: (id) => start([id]),
    /** Its microphone off, and the copies that play here: one of them would keep it on, and out of sight nothing else stops them (bring). */
    hush(s) {
      if (!s.stream) return;
      for (const t of s.stream.getTracks()) t.stop();
      for (const i of run?.inputs || []) if (i?.stream === s.stream) i.track.stop();
    },
    /** The microphone a card has now, or null: what came before it is let go. */
    feed(id, stream) {
      const s = strips.get(id);
      if (!s) return;
      strip.hush(s);
      s.stream = stream;
    },
    stop(id) {
      strip.feed(id, null);
      stop(id);
    },
    /** A soft tone on the left, then on the right. The sound is on just for that when the card is off. */
    async beep(id) {
      const who = `${id} beep`;
      await start([who]);
      if (!run) return;
      wire();
      send({ beep: id });
      setTimeout(() => {
        if (on.has(who)) quiet(who);
      }, 1200);
    },
    /** How it is: { is: off | starting | on, problem, rate, delay in seconds }. */
    now: (id) => ({
      is: !on.has(id) ? 'off' : starting ? 'starting' : 'on',
      problem,
      rate: run?.ctx.sampleRate || 0,
      delay: run ? (run.ctx.baseLatency || 0) + (run.ctx.outputLatency || 0) + (2 * 128) / run.ctx.sampleRate : 0,
    }),
    /** Whether this browser lets a page pick the speaker, which one is picked, and picking another. Answers what went wrong, or ''. */
    canPick: () => typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype,
    speaker: () => speaker,
    async pick(id) {
      if (run)
        try {
          await run.ctx.setSinkId(id);
        } catch (e) {
          console.warn(e);
          return 'That speaker couldn’t be used. Check that it’s connected.';
        }
      speaker = id;
      return '';
    },
  };

  /** Only these panes are still on the open board. */
  function keep(ids) {
    for (const v of views)
      if (!ids.has(v.id)) {
        v.gone?.();
        views.delete(v);
      }
    for (const id of held.keys()) if (!ids.has(id)) held.delete(id);
    for (const id of stopped) if (!ids.has(id)) stopped.delete(id);
    sampler.keep(ids);
    const had = on.size;
    for (const id of [...strips.keys()]) if (!ids.has(id)) strip.leave(id);
    for (const id of on) if (!ids.has(id.split(' ')[0])) on.delete(id);
    if (had && !on.size) quit();
    else if (had !== on.size) send({ listen: [...on] });
  }
  return {
    padNames: (id) => sampler.namesOf(id).names,
    view,
    soundOf,
    hasSound,
    fire,
    midi,
    keep,
    strip,
    on: (id) => on.has(id),
    loud: (id) => (pane(id)?.app === 'volume' && on.has(id) ? loudness([levels.get(id) || 0], 0.5) : null),
    hit: (id, n) => sampler.hit(id, n),
  };
}
