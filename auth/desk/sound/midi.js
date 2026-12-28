// A MIDI card: whatever is played on a keyboard, pads or knobs plugged into this computer. Its MIDI outlet passes on every
// event, for custom cards to do what they like with (made.js). The others give the note played last as numbers from 0 to
// 1, for the cards that take those, and Hit goes off as a key goes down. It only listens after Start is pressed, and only
// while a board with a MIDI card is open. Nothing is sent anywhere.
//
// Some keyboards (a Roli, say) send each note on a channel of its own, so that it can bend, be pressed and slide by
// itself: MIDI Polyphonic Expression. Channel 1, or 16 from the other end, then speaks for the whole keyboard.

const SETUP = new Set([0, 32, 6, 38, 96, 97, 98, 99, 100, 101]); // controllers that pick a sound or set a device up, and aren't knobs

/** Turns one device's messages into events. hear(bytes) answers a list, mostly of one:
 *  { kind, channel (1 to 16), note (0 to 127), value (0 to 1), knob, raw }. kind: 'down' and 'up', a key; 'bend' (its value
 *  is -1 to 1), 'press' and 'slide', of that note, or with note null of the whole keyboard; 'knob', a knob, fader, wheel or pedal, with its number
 *  in knob; 'other', the rest, to read from raw. A 'down' also has the bend and slide its note starts with. */
export function makeHearing() {
  const channels = Array.from({ length: 17 }, () => ({
    held: [],
    bend: 0,
    slide: null,
    set: [null, null],
    coarse: new Map(),
    fine: new Set(),
    last: -1,
    ready: false,
  }));
  // Which channels give each note its own. A keyboard may say it (zones: how many channels after 1, and before 16). One that was
  // on before we listened has said it already, so it's also guessed from how it plays, until it plays like an ordinary one.
  const zones = { said: false, lower: 0, upper: 0 },
    alone = new Set();
  let guess = false,
    ordinary = false;
  const own = (ch) =>
    zones.said ? (ch > 1 && ch <= 1 + zones.lower) || (ch < 16 && ch >= 16 - zones.upper) : guess && ch > 1;
  /** The channels a message to all of a keyboard's notes is about: its own, and those it speaks for. */
  const spokenFor = (ch) =>
    channels
      .map((_, i) => i)
      .filter(
        (i) =>
          i === ch ||
          (own(i) &&
            (zones.said ? (ch === 1 && i <= 1 + zones.lower) || (ch === 16 && i >= 16 - zones.upper) : ch === 1)),
      );
  const letUp = (list, raw) =>
    list.flatMap((ch) => channels[ch].held.splice(0).map((note) => ({ kind: 'up', channel: ch, note, value: 0, raw })));

  /** Take each note's bend for its own, or for the whole channel's again, and put right what was said before. */
  function guessed(on) {
    if (guess === on) return [];
    guess = on;
    return channels.flatMap((c, channel) => {
      if (channel < 2 || !c.bend) return [];
      const bend = (note, value) => ({ kind: 'bend', channel, note, value, raw: [] }),
        of = (value) => c.held.map((n) => bend(n, value));
      return on ? [bend(null, 0), ...of(c.bend)] : [...of(0), bend(null, c.bend)];
    });
  }
  /** What a note going down says about the keyboard. Each note on its own channel, told its bend, press or slide before it
   *  starts, or three channels with one note each: MPE. Two notes on one channel: an ordinary keyboard. */
  function listenTo(channel) {
    if (zones.said || ordinary || channel < 2) return [];
    const c = channels[channel];
    if (c.held.length) {
      ordinary = true;
      return guessed(false);
    }
    if (c.ready) alone.add(channel);
    return alone.size > 1 || channels.filter((x, i) => i > 1 && i !== channel && x.held.length === 1).length > 1
      ? guessed(true)
      : [];
  }
  /** The keyboard says how many channels its notes have. That starts it afresh. */
  function zone(channel, count) {
    const ended = letUp(
      channels.map((_, i) => i),
      [],
    );
    for (const [i, c] of channels.entries()) {
      if (c.bend) ended.push({ kind: 'bend', channel: i, note: null, value: 0, raw: [] });
      c.bend = 0;
      c.slide = null;
    }
    const [mine, other] = channel === 1 ? ['lower', 'upper'] : ['upper', 'lower'];
    guess = false;
    zones.said = true;
    zones[mine] = Math.min(15, count);
    zones[other] = Math.max(0, Math.min(zones[other], 14 - count));
    return ended;
  }

  function hear(bytes) {
    const raw = [...(bytes || [])],
      [status, a = 0, b = 0] = raw;
    if (!(status >= 0x80) || status === 0xfe) return []; // 0xfe only says the device is still there
    if (status >= 0xf0) return [{ kind: 'other', channel: null, note: null, value: 0, raw }];
    const what = status & 0xf0,
      channel = (status & 0x0f) + 1,
      c = channels[channel];
    const event = (kind, value, note = null, more = {}) => ({ kind, channel, note, value, ...more, raw });
    // Of a note, when each has its channel. One that isn't down yet starts with what came before it.
    const of = (kind, value) =>
      !own(channel) ? [event(kind, value)] : c.held.length ? [event(kind, value, c.held.at(-1))] : [];
    if (what === 0x90 && b > 0) {
      const before = listenTo(channel);
      c.held = [...c.held.filter((n) => n !== a), a];
      c.ready = false;
      return [
        ...before,
        event('down', b / 127, a, own(channel) ? { bend: c.bend, slide: c.slide } : { bend: 0, slide: null }),
      ];
    }
    if (what === 0x80 || what === 0x90) {
      c.held = c.held.filter((n) => n !== a);
      return [event('up', 0, a)];
    } // many keyboards let go with a silent press
    if (what === 0xa0) return [event('press', b / 127, a)];
    if ((what === 0xd0 || what === 0xe0 || (what === 0xb0 && a === 74)) && !c.held.length) c.ready = true;
    if (what === 0xd0) return of('press', a / 127);
    if (what === 0xe0) {
      c.bend = Math.max(-1, (b * 128 + a - 8192) / 8191);
      return of('bend', c.bend);
    }
    if (what === 0xb0) return control(a, b, channel, c, event, of, raw);
    return [event('other', 0)];
  }
  function control(a, b, channel, c, event, of, raw) {
    const before = c.last;
    c.last = a;
    if (a >= 120) return a === 120 || a >= 123 ? letUp(spokenFor(channel), raw) : [event('other', 0)]; // everything off
    // What the next setting is for, in two halves that come in either order. 98 and 99 choose from another list.
    if (a === 101) c.set[0] = b;
    else if (a === 100) c.set[1] = b;
    else if (a === 98 || a === 99) c.set = [null, null];
    if (a === 6 && c.set[0] === 0 && c.set[1] === 6 && (channel === 1 || channel === 16))
      return [...zone(channel, b), event('other', 0)];
    if (SETUP.has(a)) return [event('other', 0)];
    if (a === 74) c.slide = b / 127;
    if (a === 74 && own(channel)) return of('slide', c.slide);
    // A finer knob sends a second number, 32 up, right after its first.
    if (a >= 33 && a < 64 && (before === a - 32 || c.fine.has(a)) && c.coarse.has(a - 32)) {
      c.fine.add(a);
      return [event('knob', (c.coarse.get(a - 32) * 128 + b) / 16383, null, { knob: a - 32 })];
    }
    if (a < 32) c.coarse.set(a, b);
    return [event('knob', b / 127, null, { knob: a })];
  }
  /** Let go of every key: the device went, or isn't listened to any more. Answers the 'up' events. */
  hear.release = () =>
    letUp(
      channels.map((_, i) => i),
      [],
    );
  return hear;
}
/** Where a key is on a piano's 88, 0 to 1. */
export const height = (note) => Math.max(0, Math.min(1, (note - 21) / 87));
export const knobName = (id) => {
  const n = String(id).split(':')[1];
  return n === '1' ? 'Mod wheel' : `Knob ${n}`;
};
const knobId = (e) => `${e.channel}:${e.knob}`;

/** The numbers a card gives out, from the events it hears: those of the note played last. */
export function makeEar() {
  let knob = null,
    note = null,
    wheel = null,
    slide = null;
  const held = new Map(); // keys that are down → { device, channel, note, force, bend }, the last one last
  const key = (e) => `${e.device} ${e.channel} ${e.note}`;
  /** The last note that's still down says where it is. With none down, that stays. */
  const last = () => {
    const k = [...held.values()].at(-1);
    if (k) {
      note = height(k.note);
      if (k.slide !== null) slide = k.slide;
    }
  };
  return {
    /** only: the one knob it follows, or any. */
    take(e, only) {
      const k = e.note === null ? null : held.get(key(e));
      if (e.kind === 'knob') {
        if (!only || only === knobId(e)) knob = e.value;
      } else if (e.kind === 'down') {
        held.delete(key(e));
        held.set(key(e), {
          device: e.device,
          channel: e.channel,
          note: e.note,
          force: e.value,
          bend: e.bend,
          slide: e.slide,
        });
        last();
      } else if (e.kind === 'up') {
        held.delete(key(e));
        last();
      } else if (e.kind === 'press') {
        if (k) k.force = e.value;
        else if (e.note === null)
          for (const x of held.values()) if (x.device === e.device && x.channel === e.channel) x.force = e.value;
      } else if (e.kind === 'bend') {
        if (k) k.bend = e.value;
        else if (e.note === null) wheel = e.value;
      } else if (e.kind === 'slide' && k) {
        k.slide = e.value;
        last();
      }
    },
    read(port) {
      const now = [...held.values()].at(-1);
      if (port === 'knob') return knob;
      if (port === 'slide') return slide;
      if (port === 'note') return note;
      if (port === 'force') return note === null ? null : (now?.force ?? 0);
      if (port === 'bend')
        return note === null && wheel === null
          ? null
          : Math.max(0, Math.min(1, 0.5 + ((wheel ?? 0) + (now?.bend ?? 0)) / 2));
      return null;
    },
    forgetKnob() {
      knob = null;
    },
  };
}

/** h: the desk's helpers { el, fill, iconButton, setIcon }. pane(id): that pane, if it's on the open board. save(id, change): keep which
 *  knob a card follows. heard(id, event): something to pass on. hit(id): a card's trigger goes off. */
export function makeMidi(h, { pane, save, heard, hit }) {
  const { el, fill, iconButton, setIcon } = h;
  const ears = new Map(),
    views = new Set(); // ears: pane id → what it has heard
  let had = '',
    access = null,
    state = 'off',
    problem = '',
    looping = false,
    ids = new Set();
  const hearing = new Map(); // a device's id → how its messages are read
  const ear = (id) => {
    if (!ears.has(id)) ears.set(id, makeEar());
    return ears.get(id);
  };
  const inputs = () => (access ? [...access.inputs.values()].filter((i) => i.state === 'connected') : []);

  let turn = 0;
  async function start() {
    if (!navigator.requestMIDIAccess) return;
    const mine = ++turn;
    state = 'starting';
    problem = '';
    refresh();
    try {
      const got = await navigator.requestMIDIAccess();
      if (mine !== turn) return;
      access = got;
      state = 'on';
      access.onstatechange = changed;
    } catch (e) {
      if (mine !== turn) return;
      state = 'off';
      problem = ['NotAllowedError', 'SecurityError'].includes(e.name)
        ? 'The browser didn’t allow MIDI. Allow it for this site, then try again.'
        : 'MIDI couldn’t start.';
    }
    had = inputs()
      .map((i) => i.id)
      .join(' ');
    listen();
    refresh();
  }
  /** Every MIDI card stops: they hear the same devices. */
  function stop() {
    turn++;
    state = 'off';
    problem = '';
    if (access) {
      for (const id of [...hearing.keys()]) letGo(id);
      const all = ids;
      ids = new Set();
      listen();
      ids = all;
      access.onstatechange = null;
      access = null;
    }
    refresh();
  }
  function hearingOf(i) {
    if (!hearing.has(i.id)) hearing.set(i.id, { hear: makeHearing(), device: i.name || 'MIDI' });
    return hearing.get(i.id);
  }
  /** Keys that were down on a device that's no longer heard come up. */
  function letGo(id) {
    const h = hearing.get(id);
    hearing.delete(id);
    for (const x of h?.hear.release() || []) take({ ...x, device: h.device, at: Date.now() });
  }
  /** A device came or went. */
  function changed() {
    const now = inputs().map((i) => i.id);
    if (now.join(' ') === had) return; // it also says when a device is only opened
    had = now.join(' ');
    for (const id of hearing.keys()) if (!now.includes(id)) letGo(id);
    listen();
    refresh();
  }
  /** Hear every device while a MIDI card is on the open board, and none otherwise. */
  function listen() {
    if (!access) return;
    for (const i of access.inputs.values()) {
      if (ids.size && i.state === 'connected')
        i.onmidimessage = (e) => {
          const { hear, device } = hearingOf(i);
          for (const x of hear(e.data)) take({ ...x, device, at: Math.round(performance.timeOrigin + e.timeStamp) });
        };
      else if (i.onmidimessage) {
        i.onmidimessage = null;
        letGo(i.id);
        i.close?.().catch(() => {});
      }
    }
  }
  function take(e) {
    for (const id of ids) {
      const p = pane(id);
      if (!p) continue;
      const v = [...views].find((x) => x.id === id && x.root.isConnected);
      if (v?.learning && e.kind === 'knob') {
        v.learning = false;
        save(id, { knob: knobId(e) });
        v.refresh();
      }
      ear(id).take(e, p.knob);
      heard(id, e);
      if (e.kind === 'down') {
        if (v) v.lit = performance.now();
        hit(id);
      }
    }
  }
  const read = (id, port) => (state === 'on' ? (ears.get(id)?.read(port) ?? null) : null);

  function view(p) {
    const now = () => pane(p.id) || p;
    const note = el('div', { class: 'card-off' }),
      said = el('p', { class: 'card-said', role: 'status' }),
      lamp = el('span', { class: 'midi-lamp', 'aria-hidden': 'true' });
    const learn = iconButton('aim', 'Choose a knob', () => {
      v.learning = !v.learning;
      v.refresh();
    });
    const any = iconButton('close', 'Follow any knob', () => {
      save(p.id, { knob: undefined });
      ear(p.id).forgetKnob();
      v.refresh();
    });
    const meter = (port, name) => {
      const bar = el('span', { class: 'card-fill' });
      v.gauges.push(() => bar.style.setProperty('--at', String(read(p.id, port) ?? 0)));
      return el('div', { class: 'midi-meter' }, el('div', { class: 'card-gauge' }, bar), name);
    };
    const knobLabel = el('span');
    const v = {
      id: p.id,
      learning: false,
      lit: -1e9,
      gauges: [],
      root: null,
      refresh() {
        const on = state === 'on',
          x = now();
        h.turns(p.id, {
          on,
          busy: state === 'starting',
          problem,
          cant: !navigator.requestMIDIAccess,
          flip: () => (state === 'off' ? start() : stop()),
        });
        note.hidden = on;
        body.hidden = !on;
        if (!on) {
          v.learning = false;
          const can = !!navigator.requestMIDIAccess;
          return fill(
            note,
            el(
              'p',
              { role: 'status' },
              !can
                ? 'This browser can’t use MIDI. Chrome, Edge and Firefox on a computer can.'
                : state === 'starting'
                  ? 'Waiting for the browser’s yes…'
                  : problem || 'Plug in a MIDI keyboard, pads or knobs.',
            ),
            can && state === 'off' ? iconButton('keys', 'Start', start, { class: 'icon card-start' }) : null,
          );
        }
        const names = [...new Set(inputs().map((i) => i.name || 'A MIDI device'))];
        if (!names.length) v.learning = false;
        setIcon(
          learn,
          'aim',
          v.learning ? 'Cancel' : 'Choose a knob',
          v.learning ? 'Cancel' : 'Choose a knob: follow only the one you move next',
        );
        learn.disabled = !names.length;
        learn.classList.toggle('held', v.learning);
        any.hidden = !x.knob || v.learning;
        knobLabel.textContent = x.knob ? knobName(x.knob) : 'Knob';
        knobLabel.title = knobLabel.textContent;
        said.textContent = v.learning
          ? 'Move the knob to follow'
          : names.length
            ? names.join(', ')
            : 'No MIDI device is plugged in';
        said.title = said.textContent;
      },
    };
    v.gauges.push(() => lamp.classList.toggle('on', performance.now() - v.lit < 120));
    const body = el(
      'div',
      { class: 'number-on' },
      el(
        'div',
        { class: 'card-look' },
        el(
          'div',
          { class: 'midi-meters' },
          [
            ['note', 'Note'],
            ['force', 'Force'],
            ['bend', 'Bend'],
            ['slide', 'Slide'],
          ].map(([port, name]) => meter(port, el('span', {}, name))),
          meter('knob', knobLabel),
        ),
      ),
      el(
        'div',
        { class: 'card-bar' },
        iconButton('stop', 'Stop', stop, { title: 'Stop, on every MIDI card' }),
        learn,
        any,
        lamp,
        said,
      ),
    );
    v.root = el('div', { class: 'card-root number-card' }, note, body);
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
      if (v.root.isConnected && !v.root.closest('.collapsed, .tucked')) for (const g of v.gauges) g();
    }
    looping = views.size > 0;
    if (looping) requestAnimationFrame(frame);
  }
  function refresh() {
    for (const v of views) v.refresh();
  }
  /** The panes on the open board now. */
  function keep(all) {
    ids = new Set([...all].filter((id) => pane(id)?.app === 'midi'));
    for (const id of ears.keys()) if (!ids.has(id)) ears.delete(id);
    listen();
  }
  return { view, read, keep };
}
