// A Real light card: what comes in by its light cord plays on a real light at home. Hetu's server can't reach into their home, and a page on
// https may not call a device there. But it may open a window on the light's own page, and hand that page what the cord carries. Only a
// press on the card starts it, and neither that nor the address is kept with the board, so no agent, cord or board file can set them.
// The light's page answers with its name and how many blocks it has.
// The other way needs no window: the Hetu app on a computer at home plays an LED strip there. The light goes to it over Hetu's server
// (src/cards/strip.js), which hears neither where the strip is nor anything else about it, and someone at that computer says yes once for each card.

import { leadsTold } from './lights.js';
import { startIn } from '../shared/typing.js';

const KEPT = 'hetu-home-light',
  FIRST = 'wled.local/touch.htm',
  SHOWN = 40; // SHOWN: blocks drawn until the light has said how many it has
const BEAT = 1000,
  GONE = 3,
  PATIENCE = 20; // ms between two tellings; beats the card before it may be away (it's starting again); beats until they hear that nothing answers
// A strip at a computer at home: ms between two lights, until it hears that this is still here, without an answer until it's given up, and between two beats of a tab that slept.
const GAP = 40,
  STILL = 4000,
  LOST = 10_000,
  SLEPT = 8000,
  AGAIN_LOOK = 15_000,
  HERE = {},
  WAY = 'hetu-home-light-by';

/** The address of a light at home, { url, origin, host }, or null for anything that isn't on their own network. */
export function lightAddress(text) {
  let u;
  const s = String(text || '').trim();
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' || u.username || u.password) return null;
  const four = u.hostname.match(/^(\d+)\.(\d+)\.\d+\.\d+$/),
    [a, b] = four ? [+four[1], +four[2]] : []; // URL has made any other way to write one into this
  const home = four
    ? a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254)
    : /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$|^localhost$/.test(u.hostname);
  return home ? { url: u.href, origin: u.origin, host: u.host } : null;
}

/** What goes to the light's page: light as a light cord carries it (signals.js), or null when it's over. */
export const message = (light) => ({ hetu: 'light', v: 1, light });

// ---------- the picture of it ----------
const WHITE = 3000,
  eye = (level) => level ** (1 / 2.8),
  mix = (a, b, k) => a + (b - a) * k;
/** The colour of a point, as a screen has it, [r, g, b] with the strongest at 1. */
export function hueOf(p) {
  if (!p.xy) {
    const k = Math.max(0, Math.min(1, ((p.cct ?? WHITE) - 1800) / 4700));
    return [1, mix(0.66, 0.98, k), mix(0.32, 1, k)];
  }
  const [x, y] = p.xy,
    Y = 1,
    X = (Y / Math.max(y, 1e-4)) * x,
    Z = (Y / Math.max(y, 1e-4)) * (1 - x - y);
  const rgb = [
      3.2406 * X - 1.5372 * Y - 0.4986 * Z,
      -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
      0.0557 * X - 0.204 * Y + 1.057 * Z,
    ].map((v) => Math.max(0, v)),
    top = Math.max(...rgb, 1e-6);
  return rgb.map((v) => (v / top) ** (1 / 2.2));
}
/** Points spread over n blocks: [[how bright to the eye, 0 to 1, its colour], …]. */
export function spread(points, n) {
  const all = points.map((p) => ({ at: p.at ?? 0, v: eye(p.level), c: hueOf(p) })).sort((a, b) => a.at - b.at);
  return Array.from({ length: n }, (_, i) => {
    const at = n > 1 ? i / (n - 1) : 0.5,
      right = all.findIndex((p) => p.at >= at);
    if (right <= 0) {
      const p = all[right === 0 ? 0 : all.length - 1];
      return [p.v, p.c];
    }
    const a = all[right - 1],
      b = all[right],
      k = (at - a.at) / (b.at - a.at || 1);
    return [mix(a.v, b.v, k), a.c.map((v, j) => mix(v, b.c[j], k))];
  });
}
/** How far a fade is, 0 to 1, with its bend, as docs/signals.md has it. age: seconds since it began. */
export function fadeAt({ fade, bend }, age) {
  const u = fade > 0 ? Math.min(1, age / fade) : 1;
  return bend >= 0 ? u ** (1 + 3 * bend) : 1 - (1 - u) ** (1 - 3 * bend);
}

// ---------- no fast flashing ----------
// The card before this one decides the light, and an agent may have written that card. Around 15 flashes a second is the worst for people
// with photosensitive epilepsy, and a strip lights a whole room. So a light that would flash too fast waits, and the newest one goes out
// as soon as it may. It counts in red, green and blue each, on what was really sent. A swing is a change of a tenth of full light the other
// way than the one before, and two make a flash. From or to the dark a smaller one counts too (DIM), since the eye sees more there. With that
// everywhere, a candle would stutter.
// So one flash a second for the whole strip is the aim and not a promise: in simulation a quarter of its blocks at once got to two in some patterns.
// Small parts that light up one after another along it aren't held back while the whole stays about as bright, but no block goes over three.
const SWING = 0.1,
  DIM = 0.03,
  SECOND = 1000,
  WHOLE = 2,
  ONE = 6,
  MANY = 0.25,
  SAMPLES = 80,
  AGAIN = 50; // WHOLE, ONE: swings a second of the whole strip and of one block. MANY: this share of the blocks at once counts as the whole strip
const linear = (p) => hueOf(p).map((v) => v ** 2.2 * p.level);
/** The light each block gives, [r, g, b, r, g, b, …], by a point's level and not how it looks. */
function amounts(points, n) {
  const all = points.map((p) => ({ at: p.at ?? 0, c: linear(p) })).sort((a, b) => a.at - b.at),
    out = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const at = (i + 0.5) / n,
      right = all.findIndex((p) => p.at >= at),
      b = all[right < 0 ? all.length - 1 : right],
      a = right > 0 ? all[right - 1] : b,
      k = a === b ? 0 : (at - a.at) / (b.at - a.at || 1);
    for (let j = 0; j < 3; j++) out[3 * i + j] = mix(a.c[j], b.c[j], k);
  }
  return out;
}
const between = (a, b, k) => a.map((v, i) => eyeBack(mix(eye(v), eye(b[i]), k))),
  eyeBack = (v) => v ** 2.8;

/** Keeps a strip of n blocks from flashing. try(light, t): whether that light may go out at t, in ms. If so it counts as sent. */
export function makeCalm(n = SAMPLES) {
  const signals = 3 * n + 3; // each block's red, green and blue, and those of the whole strip
  let kept = {
    ref: new Float64Array(signals),
    way: new Int8Array(signals),
    swings: Array.from({ length: signals }, () => []),
  };
  let path = null; // the light on its way: { light, from, to, t0, told: how much of it was counted }
  const copy = (s) => ({ ref: s.ref.slice(), way: s.way.slice(), swings: s.swings.map((x) => x.slice()) });
  /** What the blocks give now is counted. */
  function count(s, light, t) {
    const all = new Float64Array(signals);
    all.set(light);
    for (let i = 0; i < 3 * n; i++) all[3 * n + (i % 3)] += light[i] / n;
    const swung = (i) => {
      const d = all[i] - s.ref[i],
        way = Math.sign(d);
      if (way === s.way[i]) {
        s.ref[i] = all[i];
        return false;
      }
      if (Math.abs(d) < (Math.min(all[i], s.ref[i]) < DIM ? DIM : SWING) - 1e-9) return false;
      s.way[i] = way;
      s.ref[i] = all[i];
      return true;
    };
    for (let j = 0; j < 3; j++) {
      // each colour has a count of its own
      let blocks = 0;
      for (let i = j; i < 3 * n; i += 3)
        if (swung(i)) {
          blocks++;
          s.swings[i].push(t);
        }
      if (swung(3 * n + j) || blocks >= MANY * n) s.swings[3 * n + j].push(t);
    }
  }
  const at = (p, t) => fadeAt(p.light, p.light.age + (t - p.t0) / 1000);
  // Halfway to another colour, at another brightness, one of its colours can be stronger than at either end. So the middle counts in both colours.
  function steps(p, k0, k1) {
    if (k0 >= 0.5 || k1 <= 0.5) return [];
    const top = (l, i) => Math.max(l[i], l[i + 1], l[i + 2]);
    return [p.from, p.to].map((l) =>
      l.map((v, x) => {
        const i = x - (x % 3),
          own = top(l, i);
        return own ? (v / own) * eyeBack(mix(eye(top(p.from, i)), eye(top(p.to, i)), 0.5)) : 0;
      }),
    );
  }
  /** Count what was sent before as far as it has come, and answer what the blocks give now. */
  function settle(t) {
    if (!path) return new Float64Array(3 * n);
    const k = at(path, t),
      is = between(path.from, path.to, k);
    for (const x of steps(path, path.told, k)) count(kept, x, t);
    count(kept, is, t);
    path.told = k;
    for (const list of kept.swings) while (list.length && t - list[0] >= SECOND) list.shift();
    return is;
  }
  return {
    n,
    settle,
    try(light, t) {
      const is = settle(t),
        from = light.from ? amounts(light.from, n) : is,
        to = amounts(light.points, n),
        next = { light, from, to, t0: t, told: 0 },
        k = at(next, t),
        first = between(from, to, k);
      const s = copy(kept);
      count(s, first, t);
      const begun = copy(s);
      for (const x of [...steps(next, k, 1), to]) count(s, x, t);
      const over = (list, before, most) => list.length > most && list.length > before.length; // what was sent already can't be taken back
      if (s.swings.some((list, i) => over(list, kept.swings[i], i < 3 * n ? ONE : WHOLE))) return false;
      kept = begun;
      path = { ...next, told: k };
      return true;
    },
  };
}

/**
 * from(id): the card whose light comes into this one, or null. runs(card): whether its code runs. nudge(): light that was there before this may
 * come now. page: the window this is in. far(id, body): ask the server about a strip that the Hetu app on a computer at home plays (src/cards/strip.js);
 * it answers what that says, with ok. null where there's no such thing. kind(app): what a kind of card is called.
 */
export function makeHomeLight(
  { el, iconButton, setIcon },
  {
    from,
    runs,
    nudge = () => {},
    page = window,
    now = () => Date.now(),
    every = setInterval,
    never = clearInterval,
    later = setTimeout,
    far = null,
    kind = () => 'A card',
  },
) {
  const cards = new Map(); // pane id → { light, at, sent, on, bad, note, blocks, home, show() }. home: what the server said last of a strip at home. light, at: the newest that came in, and when. sent: the same for what went out
  const calms = new Map(); // a light's origin → what was sent there, and when. It outlives stop and start, a cord pulled out, and the card
  const of = (id) => {
    if (!cards.has(id))
      cards.set(id, {
        light: null,
        at: 0,
        sent: null,
        waits: false,
        on: null,
        bad: '',
        note: '',
        blocks: 0,
        home: null,
        show: () => {},
      });
    return cards.get(id);
  };
  // on, while it plays: { key, name, away, beats, here, timer } and, in a window, { to, win }, or at a computer { id, state, next, due, going, last, heard, slept }
  // x: { light, at }, or null
  const tell = (on, x) => {
    if (on.win)
      try {
        on.win.postMessage(message(x && aged(x)), on.to.origin);
      } catch {}
    else {
      on.next = x;
      pump(on);
    }
  }; // only that address can read it
  // hold stays here: going back to its own light and on again would be a flash nobody counted.
  const aged = ({ light: { hold, ...light }, at }) => ({ ...light, age: light.age + (now() - at) / 1000 });
  const over = (x) => x.light.hold !== undefined && x.light.age + (now() - x.at) / 1000 > x.light.hold;
  const calm = (on) => {
    const k = on.key,
      n = of(on.id).blocks || calms.get(k)?.n || SAMPLES;
    if (calms.get(k)?.n !== n) calms.set(k, makeCalm(n));
    return calms.get(k);
  }; // counted at each block the light has, so none flashes between two places
  /** Send the newest light, or wait while it would make the strip flash too fast. */
  function push(m) {
    m.waits = false;
    if (!m.on || !(m.on.win || m.on.state === 'on') || !m.light || m.sent?.light === m.light || over(m)) return;
    const light = aged(m);
    if (calm(m.on).try(light, now())) {
      m.sent = { light: m.light, at: m.at };
      tell(m.on, m.sent);
      m.show();
    } else if (!m.waits) {
      m.waits = true;
      later(() => push(m), AGAIN);
    }
  }
  // ---------- a strip at home, by way of a computer there ----------
  const me = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join(''),
    ask = (id, body) => far(id, { ...body, by: me }); // which page this is, to the server
  let count = 0;
  /** Send the newest light, at most 25 a second and three on their way at once. Older ones are left out. */
  function pump(on) {
    if (on.over || on.next === undefined || on.going >= 3 || on.due) return;
    const wait = on.last + GAP - now();
    if (wait > 0) {
      on.due = true;
      later(() => {
        on.due = false;
        pump(on);
      }, wait);
      return;
    }
    const x = on.next;
    on.next = undefined;
    post(on, x === HERE ? {} : { n: ++count, light: x && aged(x) });
  }
  async function post(on, body) {
    on.last = now();
    on.going++;
    const r = await ask(on.id, { do: 'light', ...body }).catch(() => null);
    on.going--;
    if (on.over) return;
    if (r?.ok) heard(on, r);
    else if (now() - on.heard > LOST) return stop(on.id, 'Hetu can’t be reached, so the light stopped.');
    pump(on);
  }
  /** What the server says of the strip while this card has it, or asks for it. */
  function heard(on, r) {
    const m = of(on.id),
      was = on.state;
    on.heard = now();
    on.state = r.state;
    on.here = r.state === 'on';
    if (r.blocks) m.blocks = r.blocks;
    if (r.from) on.from = r.from;
    else if (r.state !== 'asking') on.from = [];
    if (r.state === 'off' && r.can === undefined) return look(on.id); // the short answer: ask why
    if (!['starting', 'asking', 'on'].includes(r.state))
      return end(
        m,
        on.slept
          ? 'This tab was in the background, so the light stopped. Press play again.'
          : r.note || 'The strip stopped.',
      );
    m.bad = '';
    m.note = r.note || '';
    if (was !== 'on' && on.here) push(m);
    m.show();
  }
  /** How the strip is, for a card that has it or could. */
  async function look(id, body = { do: 'look' }) {
    const m = of(id),
      on = m.on,
      r = await ask(id, body).catch(() => null);
    if (cards.get(id) !== m) return;
    if (r?.ok) m.home = r;
    if (on && !on.win && m.on === on) {
      if (r?.ok) heard(on, r);
      else if (r) end(m, r.error || 'That didn’t work. Try again.');
      else if (now() - on.heard > LOST) end(m, 'Hetu can’t be reached, so the light stopped.');
    } else if (r && !r.ok && body.do !== 'look') m.bad = r.error || 'That didn’t work. Try again.';
    m.show();
  }
  /** Play on the strip that a computer at home has. Someone there may have to say yes first. */
  function playHome(id) {
    const m = of(id);
    stop(id);
    for (const [other, x] of cards) if (x.on && !x.on.win) stop(other, 'The strip plays from another card now.');
    m.bad = '';
    m.blocks = 0;
    m.on = {
      key: 'home',
      name: m.home?.on || 'your computer',
      id,
      state: 'starting',
      from: [],
      going: 0,
      last: -Infinity,
      heard: now(),
      ticked: now(),
      away: 0,
      beats: 0,
      here: false,
      timer: every(() => beat(id), BEAT),
    };
    look(id, { do: 'start' });
    m.show();
  }
  function end(m, why) {
    const on = m.on;
    on.over = true;
    never(on.timer);
    m.on = null;
    m.sent = null;
    m.note = '';
    m.bad = why;
    m.show();
  }

  page.addEventListener('message', (e) => {
    if (e.data?.hetu !== 'light' || e.data.v !== 1) return;
    for (const m of cards.values()) {
      if (!m.on?.win || e.source !== m.on.win || e.origin !== m.on.to.origin) continue;
      const n = e.data.here?.blocks;
      m.on.here = true;
      m.bad = '';
      m.blocks = Number.isInteger(n) && n > 0 && n <= 2000 ? n : 0;
      m.show();
    }
  });

  /** Light comes in, or null once its cord is out. The window stays then: the real light goes back to its own by itself when Hetu is silent. */
  function take(id, light) {
    const m = of(id);
    m.light = light;
    m.at = now();
    if (!light) {
      if (m.sent && m.on && !m.on.win) tell(m.on, null);
      m.sent = null;
    } else if (!m.waits) push(m);
    m.show();
    return true;
  }
  function stop(id, why = '') {
    const m = of(id),
      on = m.on;
    if (!on) return;
    if (on.win) tell(on, null);
    else
      ask(id, { do: 'stop' })
        .catch(() => {})
        .then(() => {
          if (cards.has(id)) look(id);
        }); // its page closes itself: it isn't this page's to close any more
    end(m, why);
  }
  function beat(id) {
    const m = of(id),
      on = m.on,
      card = from(id);
    if (on.win?.closed) return stop(id, 'The light’s window was closed. Press play to open it again.');
    on.away = !card || runs(card) ? 0 : on.away + 1;
    if (on.away >= GONE) return stop(id, 'The card before this one stopped, so the light did too.');
    if (!on.win) {
      if (now() - on.ticked > SLEPT) on.slept = true; // a browser slows a tab in the background down, and the strip doesn't wait that long
      on.ticked = now();
      if (on.state !== 'on') return look(id);
    }
    if (on.win && ++on.beats === PATIENCE && !on.here) {
      m.bad = `${on.to.host} doesn’t answer. Is it on, and does its window show its page?`;
      m.show();
    }
    // Again when nothing changed too: the page may have been opened anew, and it goes back to its own light when Hetu is silent.
    calm(on).settle(now());
    if (m.sent && over(m.sent)) {
      m.sent = null;
      if (!on.win) tell(on, null);
    } // a window is told nothing more, and its light goes back to its own in a few seconds
    if (!m.sent) {
      if (!m.waits) push(m);
    } else if (on.win) tell(on, m.sent);
    if (!on.win && now() - on.last >= STILL && on.next === undefined) tell(on, HERE);
  }
  /** Open the light's page and play on it. Only in a press: browsers open no window otherwise. Answers whether it does. */
  function play(id, text) {
    const m = of(id),
      to = lightAddress(text),
      no = (why) => {
        m.bad = why;
        m.show();
        return false;
      };
    if (!to) return no('Only a home address works, like wled.local or 192.168.1.20.');
    stop(id);
    // One light takes from one card at a time.
    for (const [other, x] of cards) if (x.on?.key === to.origin) stop(other, `${to.host} plays from another card now.`);
    const win = page.open('about:blank', '_blank', 'popup,width=900,height=720');
    if (!win) return no('The browser didn’t open the window. Allow pop-ups for Hetu, then press play again.');
    win.opener = null; // so that page can't send this one somewhere else
    win.location = to.url;
    m.bad = '';
    m.on = {
      id,
      key: to.origin,
      name: to.host,
      to,
      win,
      away: 0,
      beats: 0,
      here: false,
      timer: every(() => beat(id), BEAT),
    };
    try {
      localStorage.setItem(KEPT, to.url.replace(/^http:\/\//, ''));
    } catch {}
    push(m);
    m.show();
    return true;
  }

  function view(p) {
    const m = of(p.id),
      canvas = el('canvas', { role: 'img', 'aria-label': 'The light as it’s sent, block by block' });
    const none = el('div', { class: 'card-off card-fade' }, el('p', {}, 'Plug a light into the top.'));
    const said = el('span', { class: 'card-said', role: 'status' }),
      bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
    let last = FIRST;
    try {
      last = localStorage.getItem(KEPT) || FIRST;
    } catch {}
    const at = el('input', {
      type: 'text',
      value: last,
      autocomplete: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          start();
        }
      },
    });
    let way = 'home';
    try {
      way = localStorage.getItem(WAY) || way;
    } catch {}
    const by = el(
      'select',
      {
        onchange: () => {
          way = by.value;
          try {
            localStorage.setItem(WAY, way);
          } catch {}
          m.bad = '';
          m.show();
        },
      },
      el('option', { value: 'home' }),
      el('option', { value: 'page' }, 'A page in a window'),
    );
    const byRow = el('label', {}, el('span', {}, 'Plays on'), by),
      atRow = el('label', { class: 'home-light-at' }, el('span', {}, 'Address'), at);
    const forget = el(
      'button',
      {
        type: 'button',
        title: 'Agents may change what leads to this card again',
        onclick: () => look(p.id, { do: 'forget' }),
      },
      'Forget the strip',
    );
    const more = el('div', { class: 'card-more', hidden: true }, byRow, atRow, forget),
      leads = el('p', { class: 'card-said', role: 'status', hidden: true });
    const homely = () => way === 'home' && !!(m.home?.can || m.home?.stopped || m.home?.old); // the strip at a computer, and not a window
    const open = (on) => {
      more.hidden = !on;
      tune.setAttribute('aria-expanded', String(on));
      m.show();
    };
    const go = iconButton('play', 'Play on the real light', () => (m.on ? stop(p.id) : start()), {
      class: 'icon card-go',
    });
    const tune = iconButton(
      'tune',
      'Where it plays',
      () => {
        open(more.hidden);
        if (!more.hidden) startIn(byRow.hidden ? at : by);
      },
      { 'aria-expanded': 'false' },
    );
    const root = el(
      'div',
      { class: 'card-root home-light' },
      el('div', { class: 'card-look full' }, canvas, none),
      leads,
      bad,
      more,
      el('div', { class: 'card-bar' }, go, tune, said),
    );
    function start() {
      if (homely()) {
        if (m.home.can) {
          playHome(p.id);
          open(false);
        }
      } else if (play(p.id, at.value)) open(false);
      else if (!lightAddress(at.value)) {
        open(true);
        at.focus();
      }
    }
    let was = null,
      to = null,
      light = null,
      began = 0,
      frame = 0; // the picture's own fade: block by block, from and to
    const blocks = () => m.blocks || SHOWN,
      age = () => (now() - began) / 1000;
    const here = () => {
      const k = fadeAt(light, age());
      return to.map(([v, c], i) => {
        const [w, d] = was[i];
        return [mix(w, v, k), c.map((x, j) => mix(d[j], x, k))];
      });
    };
    function draw() {
      frame = 0;
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        sharp = Math.min(2, window.devicePixelRatio || 1);
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) {
        canvas.width = Math.round(w * sharp);
        canvas.height = Math.round(h * sharp);
      }
      const c = canvas.getContext('2d', { alpha: false });
      c.setTransform(sharp, 0, 0, sharp, 0, 0);
      const n = blocks(),
        rows = light && to?.length === n ? here() : null,
        side = 16,
        step = (w - 2 * side) / n,
        gap = step > 5 ? 1.5 : 0,
        high = Math.min(h - 2 * side, 44),
        y = (h - high) / 2;
      c.fillStyle = '#0c0b0d';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) {
        const [v, hue] = rows ? rows[i] : [0, [1, 1, 1]];
        c.fillStyle = `rgb(${hue.map((x) => Math.round(26 + x * v * 229)).join(' ')})`;
        c.fillRect(side + i * step, y, step - gap, high);
      }
      if (rows && age() < light.fade) turn();
    }
    function turn() {
      if (!frame && root.isConnected) frame = requestAnimationFrame(draw);
    }
    m.show = () => {
      const n = blocks(),
        is = m.on ? m.sent : m; // while it plays, what went out
      if ((is?.light || null) !== light || to?.length !== n) {
        const before = light && to?.length === n ? here() : null;
        light = is?.light || null;
        began = light ? is.at - light.age * 1000 : 0;
        to = light && spread(light.points, n);
        was = light && (light.from ? spread(light.from, n) : before || to);
      }
      none.hidden = !!m.light || !!m.on;
      const says = m.on
        ? m.on.state === 'asking'
          ? `Say yes on ${m.on.name}`
          : m.on.state === 'starting'
            ? `Asking ${m.on.name}`
            : !m.light
              ? 'Nothing plugged in'
              : m.on.here
                ? `${m.on.name}${m.blocks ? `, ${m.blocks} ${m.blocks === 1 ? 'block' : 'blocks'}` : ''}`
                : `Waiting for ${m.on.name}`
        : homely() && !m.home.can
          ? m.home.stopped
            ? `Stopped on ${m.home.stopped}`
            : 'Its strip is away'
          : 'Off';
      const from = m.on?.from || [],
        lists = from.length ? leadsTold(from, 'strip', kind) : m.note,
        where = `The strip on ${m.home?.on || m.home?.stopped || 'a computer'}`;
      leads.hidden = !lists;
      if (leads.textContent !== lists) leads.textContent = leads.title = lists;
      root.classList.toggle('tells', !!lists && (from.length > 0 || !more.hidden)); // around another card its bar is one line: these need more
      if (by.options[0].textContent !== where) by.options[0].textContent = where;
      by.value = way;
      by.disabled = !!m.on;
      byRow.hidden = !m.home?.can && !m.home?.stopped && !m.home?.old;
      atRow.hidden = m.on ? !m.on.win : homely();
      forget.hidden = !m.home?.old || !!m.on;
      go.disabled = !m.on && homely() && !m.home.can;
      if (said.textContent !== says) said.textContent = said.title = says;
      if (bad.textContent !== m.bad) bad.textContent = m.bad;
      bad.hidden = !m.bad;
      at.disabled = !!m.on;
      if (go.dataset.on !== String(!!m.on)) {
        go.dataset.on = String(!!m.on);
        setIcon(go, m.on ? 'stop' : 'play', m.on ? 'Stop' : 'Play on the real light');
      }
      root.closest('.pane')?.classList.toggle('working', !!m.on?.here);
      turn();
    };
    new ResizeObserver(() => turn()).observe(canvas);
    m.show();
    nudge();
    // A computer at home may wake up, or go to sleep, while the board is open.
    if (far) {
      let seen = false;
      const again = () => {
        seen ||= root.isConnected;
        if ((seen && !root.isConnected) || cards.get(p.id) !== m) return;
        if (!document.hidden && !m.on) look(p.id);
        setTimeout(again, AGAIN_LOOK);
      };
      again();
    }
    return root;
  }
  /** Only these panes are still on the open board. */
  const keep = (ids) => {
    for (const id of [...cards.keys()])
      if (!ids.has(id)) {
        stop(id);
        cards.delete(id);
      }
  };
  return {
    view,
    take,
    play,
    playHome,
    stop,
    keep,
    is: (id) => {
      const m = cards.get(id);
      return m ? { on: !!m.on, here: !!m.on?.here, bad: m.bad, note: m.note, blocks: m.blocks } : null;
    },
  };
}
