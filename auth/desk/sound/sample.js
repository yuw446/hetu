// The two cards of a sampler. Pads gives notes, as a Piano does. A Sample card holds one sound, a recording of what's plugged into it, a file or
// one of the drums in drums.js, and plays it when its pad, a key or a trigger says so. The rest of a sampler is the synth's own
// cards: filters, envelopes and Volume (synth.js, which runs these two along with them).
//
// A sound is read here and handed to the sound thread whole. Signed in, it's kept as files in notes are (note-files.js), in a note of its own,
// so a new recording never takes an old one's place. What's kept is the part that's used, as WAV, and never the file it came from: a small file can
// unpack to hours of sound, and then every opening of the board would unpack it again. On the board without a sign-in it stays on the page only.
import { drum } from './drums.js';
import { onlyFile } from '../cards/file-kinds.js';
import { api as ask } from '../shared/api.js';
import { chartAxes } from '../shared/kit.js';
import { fileMark } from '../notes/markdown.js';
import { noteFiles } from '../notes/note-files.js';
import {
  carries,
  DRUMS,
  FIRST_PAD,
  heardFrom,
  knobsOf,
  padOf,
  PADS,
  PLAYS,
  playsOf,
  soundRole,
  speakersFrom,
  timeMarks,
} from './synth-rules.js';

const LONGEST = 60,
  TOO_LONG = 600,
  BIGGEST = 50 * 1024 * 1024,
  RATE = 48_000; // seconds of a sound that are used, and that a chosen file may have; bytes of one; samples a second of what's read
const LOUD = 0.9,
  MOST_GAIN = 8,
  STILL = 0.02,
  LEAD = 0.01; // a recording is made this loud at its top, but no more times louder; what's softer than this part of its top, before and after, is cut off
const TYPED = [
  'KeyZ',
  'KeyX',
  'KeyC',
  'KeyV',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyQ',
  'KeyW',
  'KeyE',
  'KeyR',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
];

/** A recording made ready to play: no silence before or after, and loud enough. Null when there was nothing to hear. */
export function trimmed(samples, rate) {
  let top = 0;
  for (const s of samples) top = Math.max(top, Math.abs(s));
  if (top < 0.003) return null;
  const least = top * STILL,
    lead = Math.round(LEAD * rate);
  let a = 0,
    b = samples.length;
  while (Math.abs(samples[a]) < least) a++;
  while (Math.abs(samples[b - 1]) < least) b--;
  const gain = Math.min(MOST_GAIN, LOUD / top);
  return samples.slice(Math.max(0, a - lead), Math.min(samples.length, b + 5 * lead)).map((s) => s * gain);
}
/** A WAV file of one channel, 16 bits a sample. */
export function wavOf(samples, rate) {
  const v = new DataView(new ArrayBuffer(44 + 2 * samples.length)),
    word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  v.setUint32(4, 36 + 2 * samples.length, true);
  word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, 2 * rate, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  word(36, 'data');
  v.setUint32(40, 2 * samples.length, true);
  samples.forEach((s, i) => v.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true));
  return v.buffer;
}
/** The sound in such a file, up to so many seconds of it, or null when it's another kind of file. It's read here and not by the browser, so it never takes more room than the file. */
export function soundOf(buffer, longest = LONGEST) {
  if (buffer.byteLength < 46) return null;
  const v = new DataView(buffer),
    word = (at) => String.fromCharCode(...new Uint8Array(buffer, at, 4)),
    rate = v.getUint32(24, true);
  if (
    word(0) !== 'RIFF' ||
    word(8) !== 'WAVE' ||
    word(12) !== 'fmt ' ||
    v.getUint32(16, true) !== 16 ||
    v.getUint16(20, true) !== 1 ||
    v.getUint16(22, true) !== 1 ||
    v.getUint16(34, true) !== 16 ||
    word(36) !== 'data' ||
    rate < 8000 ||
    rate > 192_000
  )
    return null;
  const n = Math.min(Math.floor((buffer.byteLength - 44) / 2), Math.floor(v.getUint32(40, true) / 2), longest * rate);
  return { samples: Float32Array.from({ length: n }, (_, i) => v.getInt16(44 + 2 * i, true) / 32767), rate };
}
/** How loud a sound is at each of wide places along it, 0 to 1. */
export function shapeAlong(samples, wide) {
  return Float32Array.from({ length: wide }, (_, x) => {
    let top = 0;
    for (
      let i = Math.floor((x * samples.length) / wide),
        to = Math.max(i + 1, Math.floor(((x + 1) * samples.length) / wide));
      i < to;
      i++
    )
      top = Math.max(top, Math.abs(samples[i] || 0));
    return top;
  });
}

/** Whether a sound began to be unpacked here and the page went before it was done: a small file can unpack to hours. The mark goes with the asking. */
function unfinished(key) {
  try {
    const was = !!localStorage.getItem(key);
    localStorage.removeItem(key);
    return was;
  } catch {
    return false;
  }
}
function noteStart(key, on) {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {}
}

/**
 * core, from synth.js: pane, set, layout, heard and sound as there; keep(id, change): keep something with a card wherever its board is now; there(id):
 * whether it's still on one; kept(): whether files can be kept here; send(message) to the sound thread; run(): what sounds now, or null; start(ids),
 * quiet(id), isOn(id), wasStopped(id) for what plays; held: card → its notes that are down; knob(v, name), choose(…) and redraw().
 */
export function makeSampler(h, core) {
  const { el, fill, iconButton, setIcon } = h,
    { pane, set, layout } = core;
  const files = noteFiles(h);
  const tapes = new Map(),
    takes = new Map(),
    sent = new Map(),
    says = new Map(),
    places = new Map(); // by card: its sound; what's being recorded; the sound the sound thread has; a problem; where its notes are

  // ---------- its sound ----------
  const sourceOf = (p) => (p.opened ? `file ${p.opened.piece}` : p.piece ? `${p.piece} ${p.title}` : p.shape || '');
  const say = (id, text, again = null) => {
    if (text) says.set(id, { text, again });
    else says.delete(id);
    core.redraw();
  };
  /** How many seconds a file says it lasts, without unpacking it, or 0 when it doesn't say. */
  function lengthOf(file) {
    const url = URL.createObjectURL(file),
      a = document.createElement('audio');
    return new Promise((done) => {
      a.preload = 'metadata';
      a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => done(0);
      setTimeout(() => done(0), 10_000);
      a.src = url;
    }).finally(() => {
      a.onloadedmetadata = a.onerror = null;
      a.removeAttribute('src');
      a.load();
      URL.revokeObjectURL(url);
    });
  }
  /** The sound in a file someone chose. */
  async function read(blob) {
    if (blob.size > BIGGEST) throw new Error('This file is too big. A sound can be up to 50 MB.');
    const long = await lengthOf(blob);
    if (!long) throw new Error('This browser can’t find a sound in that file.');
    if (long > TOO_LONG) throw new Error('This sound is too long. Choose one of up to 10 minutes.');
    let got;
    try {
      got = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error('This browser can’t find a sound in that file.');
    }
    const out = new Float32Array(Math.min(got.length, LONGEST * RATE));
    for (let c = 0; c < got.numberOfChannels; c++) {
      const from = got.getChannelData(c);
      for (let i = 0; i < out.length; i++) out[i] += from[i] / got.numberOfChannels;
    }
    return { samples: out, rate: RATE, cut: got.length > out.length };
  }
  /** whole: the note keeps a file of someone's that the card is open with (cards/opening.js), and not a sound made here. That's unpacked each time, so one that
   *  didn't finish the last time waits for a press. */
  async function fetched(note, whole = false) {
    const reach = async (path) => {
      try {
        return await ask(path);
      } catch {
        throw new Error('You seem to be offline.');
      }
    };
    const r = await reach(`/desk/api/notes/${note}`),
      f = r.ok && onlyFile((await r.json()).note.body);
    if (!r.ok && r.status !== 404) throw new Error('The sound can’t be reached just now.');
    if (!f) throw new Error('The file of this sound is gone. Record or choose another.');
    const got = await fetch(f.href.split('#')[0]).catch(() => null);
    if (!got?.ok) throw new Error('The sound didn’t come. Check your connection.');
    if (whole) {
      if (Number(got.headers.get('content-length') ?? Infinity) > BIGGEST) {
        got.body?.cancel();
        throw new Error('This file is too big. A sound can be up to 50 MB.');
      }
      const key = `hetu-sound-start:${note}`;
      if (unfinished(key)) throw new Error('This sound didn’t finish opening the last time.');
      noteStart(key, true);
      return read(await got.blob()).finally(() => noteStart(key, false));
    }
    const most = 44 + 2 * LONGEST * 192_000;
    if (!(Number(got.headers.get('content-length') ?? NaN) <= most)) {
      got.body?.cancel();
      throw new Error('This isn’t a sound kept by a Sample card. Choose the file again.');
    }
    const tape = soundOf(await got.arrayBuffer());
    if (!tape) throw new Error('This isn’t a sound kept by a Sample card. Choose the file again.');
    return tape;
  }
  /** What a card plays, or null while it comes and when it has nothing. */
  function tapeOf(p) {
    const of = sourceOf(p),
      had = tapes.get(p.id);
    if (had && (had.of === of || had.of === null)) return had.samples ? had : null; // of is null: it isn't kept yet
    if (!of) {
      tapes.delete(p.id);
      return null;
    }
    const t = { of };
    tapes.set(p.id, t);
    if (!p.piece && !p.opened) return Object.assign(t, { samples: drum(p.shape, RATE), rate: RATE });
    const mine = () => tapes.get(p.id) === t;
    fetched(p.opened?.piece ?? p.piece, !!p.opened).then(
      (x) => {
        if (mine()) {
          Object.assign(t, x);
          core.redraw();
        }
      },
      (e) => {
        if (mine()) {
          t.failed = true;
          say(p.id, e.message, () => {
            tapes.delete(p.id);
            say(p.id, '');
          });
        }
      },
    );
    return null;
  }
  /** A new sound for a card: it plays at once, and is kept meanwhile. */
  function give(id, tape, name) {
    const t = { ...tape, of: null, saving: core.kept() };
    tapes.set(id, t);
    set(id, { knobs: undefined });
    say(id, tape.cut ? 'Only its first minute is used.' : '');
    if (!t.saving) return set(id, { piece: undefined, shape: undefined, title: undefined, opened: undefined });
    const done = () => {
      t.saving = false;
      t.node = null;
      core.redraw();
    };
    const one = files.add(new File([wavOf(tape.samples, tape.rate)], name, { type: 'audio/wav' }), {
      told() {},
      again() {
        t.node = null;
        core.redraw();
      },
      stuck() {
        t.node = one.node;
        core.redraw();
      },
      here: async (f) => {
        if (!f) {
          done();
          return say(id, 'It isn’t kept: it’s gone after a reload.');
        }
        const keep = async () => {
          say(id, '');
          const r = await ask('/desk/api/notes', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ title: f.name, body: fileMark(f) }),
            }).catch(() => null),
            j = await r?.json().catch(() => null);
          if (!r?.ok) return say(id, j?.error || 'It couldn’t be kept just now.', keep);
          done();
          if (tapes.get(id) !== t && tapes.has(id)) return; // another took its place meanwhile
          t.of = `${j.note.id} ${j.note.title}`;
          if (core.there(id))
            core.keep(id, { piece: j.note.id, title: j.note.title, shape: undefined, opened: undefined });
        };
        keep();
      },
    });
  }
  async function bring(id, file) {
    try {
      const tape = await read(file);
      if (pane(id)) give(id, tape, `${file.name.replace(/\.\w{1,5}$/, '') || 'Sound'}.wav`);
    } catch (e) {
      say(id, e.message);
    }
  }

  // ---------- recording ----------
  /** Nothing can come from this card: it's a Mic that's off, or only leads from one. */
  const silent = (id) => {
    const p = pane(id),
      from = carries(p) && soundRole(p) !== 'mic' ? heardFrom(layout(), id) : [id];
    return from.length > 0 && !from.some((x) => core.sound.has(x));
  };
  function record(id) {
    if (takes.has(id)) return finish(id);
    const from = layout()
      .cables.filter((c) => c.to === id && c.in === 'sound')
      .map((c) => c.from);
    if (!from.length) return say(id, 'Plug a Mic or another sound into it first.');
    if (from.every(silent)) return say(id, 'Start the card the sound comes from, then record.');
    say(id, '');
    takes.set(id, { parts: [], tops: [], long: 0, sent: false });
    core.start([id]);
  }
  function finish(id) {
    const take = takes.get(id);
    if (!take) return;
    takes.delete(id);
    core.send({ record: [id, false] });
    const rate = take.rate || RATE,
      all = new Float32Array(take.long);
    let at = 0;
    for (const x of take.parts) {
      all.set(x, at);
      at += x.length;
    }
    const samples = trimmed(all, rate);
    core.quiet(id);
    if (!samples) return say(id, 'Nothing was heard.');
    const now = new Date(),
      two = (n) => String(n).padStart(2, '0'),
      name = `${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())} recording.wav`; // the time first: a pad has room for no more
    give(id, { samples, rate }, name);
  }

  // ---------- with the sound thread ----------
  /** Once a frame while it sounds: a sound it hasn't got yet, and a recording to begin. */
  function flow() {
    for (const p of layout().panes)
      if (p.app === 'sample') {
        const t = tapeOf(p);
        if ((sent.get(p.id) || null) !== t) {
          sent.set(p.id, t);
          core.send({ load: t ? [p.id, t.samples, t.rate] : [p.id, null, 0] });
        }
        const take = takes.get(p.id);
        if (take && !take.sent) {
          take.sent = true;
          take.rate = core.run().ctx.sampleRate;
          core.send({ record: [p.id, true] });
        }
      }
  }
  function got({ taken, places: now }) {
    for (const [id, x] of taken) {
      const t = takes.get(id);
      if (!t) continue;
      t.parts.push(x);
      t.long += x.length;
      t.tops.push(x.reduce((m, s) => Math.max(m, Math.abs(s)), 0));
      if (t.long >= LONGEST * t.rate) finish(id);
    }
    places.clear();
    for (const [id, at, struck] of now) places.set(id, { at, struck });
  }
  function ended() {
    sent.clear();
    places.clear();
    for (const id of [...takes.keys()]) finish(id);
  }
  function keep(ids) {
    for (const id of [...takes.keys()]) if (!ids.has(id)) finish(id);
    for (const m of [tapes, sent, says, places]) for (const id of m.keys()) if (!ids.has(id)) m.delete(id);
  }
  /** Pressing it asks for sound, so the Volume cards it leads to start, all of them or all but those stopped by hand. Answers what's in the way. */
  function wake(id, all) {
    const to = speakersFrom(layout(), id).filter(core.canPlay),
      off = to.filter((x) => !core.isOn(x) && (all || !core.wasStopped(x)));
    if (off.length) core.start(off);
    return !to.length
      ? 'Lead it to a Volume card to hear it'
      : !all && to.every(core.wasStopped)
        ? 'What plays it out loud is off'
        : '';
  }

  // ---------- the cards ----------
  function sample(v) {
    const { id } = v,
      first = pane(id);
    const play = iconButton(
      'play',
      'Play',
      () => {
        const why = wake(id, true);
        say(id, why && `${why}.`);
        core.strike(id);
      },
      { class: 'icon card-go' },
    );
    const rec = iconButton('record', 'Record what’s plugged in', () => record(id)),
      input = el('input', {
        type: 'file',
        accept: 'audio/*,.mp3,.m4a,.wav,.ogg,.flac',
        hidden: true,
        onchange: () => {
          if (input.files[0]) bring(id, input.files[0]);
          input.value = '';
        },
      });
    const canvas = el('canvas', { role: 'img', 'aria-label': 'Its sound, from start to end' }),
      wave = el('div', { class: 'card-chart sample-wave' }, canvas);
    chartAxes(wave, { up: [[0.5]] });
    const full = el(
      'div',
      { class: 'sample-full' },
      wave,
      el(
        'div',
        { class: 'card-rows' },
        ['start', 'end', 'tune'].map((n) => core.knob(v, n)),
      ),
    );
    const start = el(
      'div',
      { class: 'card-off' },
      el('p', { role: 'status' }),
      el(
        'div',
        { class: 'sample-drums' },
        Object.entries(DRUMS).map(([shape, name]) =>
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                say(id, '');
                set(id, { shape, title: name });
                core.redraw();
              },
            },
            name,
          ),
        ),
      ),
    );
    const said = el('p', { class: 'card-said bad', role: 'status' }),
      way = el('div', { class: 'sample-way' });
    const pads = core.choose(
      v,
      'What plays it',
      [['0', 'Every key'], ...Array.from({ length: PADS }, (_, i) => [String(i + 1), `Pad ${i + 1}`])],
      (p) => String(padOf(p)),
      (to) => set(id, { pad: Number(to) || undefined }),
    );
    const plays = core.choose(v, 'How it plays', Object.entries(PLAYS), playsOf, (to) =>
      set(id, { mode: to === 'once' ? undefined : to }),
    );
    fill(
      v.root,
      el('div', { class: 'card-look' }, start, full),
      said,
      way,
      el(
        'div',
        { class: 'card-bar' },
        play,
        rec,
        iconButton('upload', 'Choose a sound file', () => input.click()),
        pads,
        plays,
        input,
      ),
    );
    if (first) tapeOf(first);
    // A sound file let go on the card is for it, not for a new File card.
    v.root.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    v.root.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files[0];
      if (f) {
        e.preventDefault();
        bring(id, f);
      }
    });
    v.refresh = () => {
      const s = says.get(id),
        t = tapes.get(id),
        text = s?.text || '';
      said.hidden = !text;
      fill(
        said,
        el('span', {}, text),
        s?.again ? el('button', { type: 'button', onclick: s.again }, 'Try again') : null,
      );
      way.hidden = !t?.node;
      fill(way, t?.node || null);
    };
    let drawn = '';
    v.ticks.push(() => {
      const p = pane(id);
      if (!p) return;
      const take = takes.get(id),
        t = tapeOf(p),
        coming = !t && !!sourceOf(p) && !tapes.get(id)?.failed,
        at = places.get(id),
        looping = playsOf(p) === 'loop' && at?.struck;
      full.hidden = !t && !take;
      start.hidden = !full.hidden;
      full.classList.toggle('taking', !!take);
      const line = start.firstChild,
        words = coming ? 'Getting the sound…' : 'Record what you plug in, drop in a sound file, or start from a drum.';
      if (line.textContent !== words) line.textContent = words;
      line.nextSibling.hidden = coming;
      if (play.dataset.now !== String(!!looping)) {
        play.dataset.now = String(!!looping);
        setIcon(play, looping ? 'stop' : 'play', looping ? 'Stop' : 'Play');
      }
      play.disabled = !t || !!take;
      if (rec.dataset.now !== String(!!take)) {
        rec.dataset.now = String(!!take);
        setIcon(rec, take ? 'stop' : 'record', take ? 'Stop recording' : 'Record what’s plugged in');
        rec.classList.toggle('on', !!take);
        v.root.closest('.pane')?.classList.toggle('recording', !!take);
      }
      // Time lines for a sound that's there. One being recorded is as long as it gets.
      const long = t && !take ? t.samples.length / t.rate : 0;
      if (v.long !== long) {
        v.long = long;
        chartAxes(wave, { up: [[0.5]], across: long ? timeMarks(long) : [] });
      }
      const wide = canvas.clientWidth,
        high = canvas.clientHeight,
        k = devicePixelRatio || 1;
      if (full.hidden || !wide || !high) return;
      const { start: a, end: b } = knobsOf(p),
        ink = getComputedStyle(v.root).getPropertyValue('--accent') && getComputedStyle(canvas).color;
      const now = [wide, high, k, ink, a, b, take ? take.long : '', at?.at.join() || ''].join(' ');
      if (now === drawn && v.of === t) return;
      drawn = now;
      if (v.of !== t || v.wide !== wide) {
        v.of = t;
        v.wide = wide;
        v.tops = t && shapeAlong(t.samples, Math.floor(wide / 3));
      }
      canvas.width = Math.round(wide * k);
      canvas.height = Math.round(high * k);
      const c = canvas.getContext('2d'),
        n = Math.floor(wide / 3),
        tops = take ? take.tops.slice(-n) : v.tops,
        most = take ? 1 : Math.max(0.05, ...tops);
      c.scale(k, k);
      c.fillStyle = ink;
      tops.forEach((x, i) => {
        const y = Math.max(1, (x / most) * high * (take ? 1 : 0.96));
        c.globalAlpha = take || (i + 0.5 >= a * n && i + 0.5 <= Math.max(b, a) * n) ? 1 : 0.22;
        c.fillRect(i * 3, (high - y) / 2, 2, y);
      });
      c.fillStyle = getComputedStyle(v.root).color;
      c.globalAlpha = 0.9;
      if (!take) for (const x of at?.at || []) c.fillRect(Math.min(wide - 1.5, x * wide), 0, 1.5, high);
    });
    v.gone = () => {
      v.root.closest('.pane')?.classList.remove('recording');
    };
  }

  const notesOf = (id) => {
    if (!core.held.has(id)) core.held.set(id, new Map());
    return core.held.get(id);
  };
  function tell(id, kind, note, value) {
    const e = {
        kind,
        channel: 1,
        note,
        value,
        ...(kind === 'down' ? { bend: 0, slide: null } : {}),
        device: 'Pads',
        at: Date.now(),
        raw: [kind === 'down' ? 0x90 : 0x80, note, Math.round(value * 127)],
      },
      notes = notesOf(id);
    if (kind === 'down') notes.set(note, e);
    else notes.delete(note);
    core.heard(id, e);
  }
  /** A trigger into one pad plays it for a moment, also while the card is minimized. The sound starts by itself only right after a press. */
  const hits = new Map();
  function hit(id, n) {
    const note = FIRST_PAD - 1 + n,
      key = `${id} ${n}`;
    if (navigator.userActivation?.isActive) wake(id, false);
    clearTimeout(hits.get(key));
    if (notesOf(id).has(note)) tell(id, 'up', note, 0);
    tell(id, 'down', note, 0.85);
    hits.set(
      key,
      setTimeout(() => {
        hits.delete(key);
        tell(id, 'up', note, 0);
      }, 150),
    );
  }
  /** The names of the sounds a Pads card's pads play, by pad. every: something takes all of them. */
  function namesOf(id) {
    const names = Array(PADS + 1).fill('');
    let every = false;
    for (const c of layout().cables) {
      const p = c.from === id && c.in === 'midi' && pane(c.to);
      if (p?.app !== 'sample') {
        if (p) every = true;
        continue;
      }
      if (padOf(p)) names[padOf(p)] ||= (p.title || 'Empty').replace(/\.\w{2,4}$/, '');
      else every = true;
    }
    return { names, every };
  }
  function pads(v) {
    const { id } = v,
      down = new Map(),
      notes = notesOf(id); // down: a finger, the mouse or a key → its note
    const all = Array.from({ length: PADS }, (_, i) =>
      el(
        'span',
        { class: 'pad', 'data-pad': String(i + 1), 'data-control': `at-${i + 1}` },
        el('small', {}, String(i + 1)),
        el('b', {}),
      ),
    );
    // The first pad is at the bottom left, as on the pads people know.
    const board = el(
      'div',
      {
        class: 'pads',
        tabindex: '0',
        role: 'application',
        'aria-label': 'Sixteen pads. The rows from Z, A, Q and 1 on your keyboard play them, the first four from Z.',
      },
      [3, 2, 1, 0].flatMap((r) => all.slice(4 * r, 4 * r + 4)),
    );
    const said = el('p', { class: 'card-said', role: 'status' });
    fill(v.root, el('div', { class: 'card-look' }, board), said);
    const show = () => all.forEach((x, i) => x.classList.toggle('on', notes.has(FIRST_PAD + i)));
    function press(who, n) {
      lift(who);
      const note = FIRST_PAD - 1 + n;
      down.set(who, note);
      const why = wake(id, false);
      tell(id, 'down', note, 0.85);
      said.textContent = why;
      show();
    }
    function lift(who) {
      const note = down.get(who);
      if (note === undefined) return;
      down.delete(who);
      if (![...down.values()].includes(note)) tell(id, 'up', note, 0);
      show();
    }
    const allUp = () => {
      for (const who of [...down.keys()]) lift(who);
    };
    board.addEventListener('pointerdown', (e) => {
      const x = e.target.closest('.pad');
      if (!x || e.button) return;
      e.preventDefault();
      board.focus({ preventScroll: true });
      try {
        board.setPointerCapture(e.pointerId);
      } catch {}
      press(`p${e.pointerId}`, Number(x.dataset.pad));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      board.addEventListener(type, (e) => lift(`p${e.pointerId}`));
    board.addEventListener('keydown', (e) => {
      const i = TYPED.indexOf(e.code);
      if (i < 0 || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) press(e.code, i + 1);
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
    // Each pad has the name of the sound it plays.
    v.ticks.push(() => {
      const { names, every } = namesOf(id);
      show();
      all.forEach((x, i) => {
        const b = x.lastChild;
        if (b.textContent !== names[i + 1]) b.textContent = names[i + 1];
        x.classList.toggle('used', every || !!names[i + 1]);
        h.driven().show(x, id, `at-${i + 1}`, 'trigger');
      });
    });
  }
  return {
    hit,
    namesOf,
    draw: { sample, pads },
    flow,
    got,
    ended,
    fresh: () => {
      sent.clear();
    },
    keep,
  };
}
