// A Lights card takes video in and lights a room to match it: lamps take the picture's main colours, slowly, and light bars
// follow the picture itself, top to bottom. The room is a pretend one, drawn on the card. Real lamps can follow too, once a computer at home
// offers some and they press for it: this says which colours it would like, and that computer decides (src/cards/lights.js).
//
// Light is counted in linear RGB, 0 to 1, as lamps add up, and only turned into screen colours when it's drawn.

import { valueOf } from './numbers.js';
import { ownId } from '../boards/nest.js';
import { api } from '../shared/api.js';

export const LAMPS = 3,
  BARS = 2,
  STEPS = 24; // lamps in the room, light bars, and the lights along each bar
const REST = [0.16, 0.075, 0.025]; // with no video: a low, warm light
const LAMP_EVERY = 1000; // ms between two colours sent to a lamp, as real ones on a Hue Bridge would get them
const AGAIN = 15_000; // ms until a card that has no lamps looks whether a computer offers some
const ACROSS = 48,
  DOWN = 27; // the small copy of the picture that colours are read from

const linear = Float32Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
const screen = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055));
/** A light as a screen colour; more: brighter or darker than it is. */
export const cssOf = (c, a = 1, more = 1) =>
  `rgba(${screen(c[0] * more)}, ${screen(c[1] * more)}, ${screen(c[2] * more)}, ${a})`;
/** What leads to a card's real lights, for the one who is asked at home. from: as src/cards/lights.js has it. */
export const leadsTold = (from, what, kind) =>
  `These lead to your ${what}: ${from.map((c) => `${c.name || kind(c.app)}${c.agent && c.used ? ' (made by an AI, agents can use it)' : c.agent ? ' (made by an AI)' : c.used ? ' (agents can use it)' : ''}`).join(', ')}.`;
/** How bright a light looks, 0 to 1. */
export const luminance = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const apart = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * The few main colours of a picture (RGBA bytes), strongest first, and how bright it is all in all: { colours, bright }.
 * Each colour is at full strength. A grey picture gives white, and a black one gives white at bright 0.
 */
export function mainColours(data, most = LAMPS) {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]),
    pixels = data.length / 4;
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = linear[data[i]],
      g = linear[data[i + 1]],
      b = linear[data[i + 2]],
      top = Math.max(r, g, b),
      span = top - Math.min(r, g, b);
    bright += luminance([r, g, b]);
    if (span < 0.02) continue;
    const hue = top === r ? ((g - b) / span + 6) % 6 : top === g ? (b - r) / span + 2 : (r - g) / span + 4;
    const bin = bins[Math.round(hue * 2) % 12],
      w = span * (span / top); // strong, pure colours count most
    bin[0] += r * w;
    bin[1] += g * w;
    bin[2] += b * w;
    bin[3] += w;
  }
  const colours = [],
    taken = new Set(),
    order = bins.map((b, i) => [b[3], i]).sort((a, z) => z[0] - a[0]),
    first = order[0][0];
  for (const [w, i] of order) {
    if (colours.length >= most || w < first * 0.12 || w < pixels * 0.0005) break;
    if (taken.has(i)) continue;
    for (const j of [i, (i + 1) % 12, (i + 11) % 12]) taken.add(j); // its neighbours are the same colour to the eye
    const top = Math.max(bins[i][0], bins[i][1], bins[i][2]);
    colours.push([bins[i][0] / top, bins[i][1] / top, bins[i][2] / top]);
  }
  return { colours: colours.length ? colours : [[1, 1, 1]], bright: bright / pixels };
}

/** Which colour goes to which lamp: the way round that changes the lamps least, so two of them don't swap for nothing. */
export function shareOut(lamps, colours) {
  const all = lamps.map((_, i) => colours[i % colours.length]);
  let best = all,
    least = Infinity;
  const go = (left, picked, cost) => {
    if (cost >= least) return;
    if (!left.length) {
      best = picked;
      least = cost;
      return;
    }
    left.forEach((c, i) =>
      go(
        left.filter((_, j) => j !== i),
        [...picked, c],
        cost + apart(c, lamps[picked.length]),
      ),
    );
  };
  go(all, [], 0);
  return best;
}

/** What each light along the bars gets: a bar follows its own side of the picture, a row for each light. Answers BARS lists of STEPS colours. */
export function rowsOf(data, w, h) {
  return Array.from({ length: BARS }, (_, bar) =>
    Array.from({ length: STEPS }, (_, step) => {
      const y0 = Math.floor((step * h) / STEPS),
        y1 = Math.max(y0 + 1, Math.floor(((step + 1) * h) / STEPS)),
        x0 = Math.floor((bar * w) / BARS),
        x1 = Math.floor(((bar + 1) * w) / BARS),
        sum = [0, 0, 0];
      let all = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = 4 * (y * w + x),
            r = linear[data[i]],
            g = linear[data[i + 1]],
            b = linear[data[i + 2]],
            n = 0.05 + Math.max(r, g, b) - Math.min(r, g, b);
          sum[0] += r * n;
          sum[1] += g * n;
          sum[2] += b * n;
          all += n;
        }
      return sum.map((v) => v / all);
    }),
  );
}

// How fast a light may change, in one second. A flash is a pair of changes, up and down, of a tenth of full brightness, or
// with strong red in it a pair of 0.0625 in red against green and blue. At these speeds no more than two and a half of them
// fit in a second, under the three that WCAG 2.3.1 allows on a screen, whatever the video does.
const FASTEST = 0.5,
  FASTEST_RED = 0.3;
const reds = (c) => c[0] > 0.02 && c[0] / (c[0] + c[1] + c[2]) >= 0.8,
  redness = (c) => c[0] - c[1] - c[2];
/** A light on its way to another colour, dt seconds later. ease: seconds it takes to get most of the way, if nothing holds it back. */
export function toward(now, to, dt, ease) {
  const k = 1 - Math.exp(-dt / ease),
    step = [0, 1, 2].map((i) => (to[i] - now[i]) * k),
    most = Math.abs(luminance(step));
  let part = Math.min(1, (FASTEST * dt) / (most || 1e-9));
  if (reds(now) || reds(to)) part = Math.min(part, (FASTEST_RED * dt) / (Math.abs(redness(step)) || 1e-9));
  return now.map((v, i) => v + step[i] * part);
}

// Good night: the light bars go first, with the art, and then one lamp after another, each in its own slow fade.
const FADE = 7,
  NEXT = 5,
  LAST = [2, 0, 1]; // seconds a fade takes and until the next begins, and the lamps in the order they go
/** How much of its light is left `t` seconds after good night, 1 to 0. nth: 0 for the bars, 1 for the first lamp to go, and so on. */
export const nightLeft = (t, nth) => {
  const k = Math.max(0, Math.min(1, (t - nth * NEXT) / FADE));
  return 1 - k * k * (3 - 2 * k);
};
export const NIGHT = LAMPS * NEXT + FADE; // seconds until the last lamp is out

/**
 * The lights of a room, without a page: see(data, w, h, now) a new picture, or see(null) when there's none; step(dt, level) moves them on.
 * night(on): begin to put them out, or light them again. at() is how many seconds ago it was good night, or null.
 */
export function makeRoom() {
  const rest = () => [...REST],
    room = {
      lamps: Array.from({ length: LAMPS }, rest),
      bars: Array.from({ length: BARS }, () => Array.from({ length: STEPS }, rest)),
    };
  room.main = null; // the picture's main colours, and how bright it calls for
  let want = null,
    rows = null,
    bright = 0,
    sent = -Infinity,
    asleep = null;
  const left = (nth) => (asleep === null ? 1 : nightLeft(asleep, nth));
  room.night = (on) => {
    asleep = on ? (asleep ?? 0) : null;
  };
  room.at = () => asleep;
  room.see = (data, w, h, now) => {
    if (!data) {
      want = rows = room.main = null;
      sent = -Infinity;
      return;
    }
    rows = rowsOf(data, w, h);
    if (now - sent < LAMP_EVERY) return;
    sent = now;
    const main = mainColours(data);
    want = shareOut(want || room.lamps, main.colours);
    bright = Math.min(1, 0.12 + 1.6 * Math.sqrt(main.bright)) * (main.bright > 0.002 ? 1 : 0);
    room.main = { colours: main.colours, bright };
  };
  /** Answers whether anything still moves. */
  room.step = (dt, level) => {
    let moved = 0;
    if (asleep !== null) asleep += dt;
    const go = (now, to, ease) => {
      const next = toward(now, to, dt, ease);
      moved = Math.max(moved, Math.abs(next[0] - now[0]), Math.abs(next[1] - now[1]), Math.abs(next[2] - now[2]));
      return next;
    };
    room.lamps = room.lamps.map((c, i) =>
      go(
        c,
        (want ? want[i].map((v) => v * bright * level) : REST).map((v) => v * left(1 + LAST.indexOf(i))),
        1.2,
      ),
    );
    room.bars = room.bars.map((bar, b) =>
      bar.map((c, i) =>
        go(
          c,
          (rows ? rows[b][i].map((v) => Math.min(1, v * 1.5) * level) : REST).map((v) => v * left(0)),
          0.35,
        ),
      ),
    );
    return moved > 0.0004 || (asleep !== null && asleep < NIGHT);
  };
  return room;
}

/** What real lamps are asked for: [r, g, b] for each, as a screen has them, 0 to 1, with their brightness in them. was: the lamps' full colours from the time before. */
export function askFor(was, n, { colours, bright }, level) {
  const full = shareOut(
    Array.from({ length: n }, (_, i) => was[i] || REST),
    colours,
  );
  return { full, lamps: full.map((c) => c.map((v) => Math.min(255, screen(Math.max(0, v * bright * level))) / 255)) };
}

// ---------- the pretend room ----------
/** Draw it: art, the video on its wall (a canvas), or null. */
export function drawRoom(c, w, h, room, art) {
  const floor = h * 0.8,
    box = Math.min(w, h * 1.7),
    mid = w / 2,
    u = box / 100; // u: a hundredth of what the furniture stands in
  const glow = (x, y, r, light, a) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, k] of [
      [0, 1],
      [0.25, 0.55],
      [0.55, 0.18],
      [1, 0],
    ])
      g.addColorStop(at, cssOf(light, a * k));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#17161a';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#0f0e11';
  c.fillRect(0, floor, w, h - floor);
  const lamps = [
      { x: mid - 42 * u, y: floor - 27 * u },
      { x: mid + 42 * u, y: floor - 13 * u },
      { x: mid, y: floor - 2.5 * u },
    ],
    bars = [mid - 29 * u, mid + 29 * u],
    tall = 34 * u,
    foot = floor - 3 * u;
  // The light on the walls first, and everything that stands in front of it after.
  c.globalCompositeOperation = 'lighter';
  lamps.forEach((l, i) => glow(l.x, l.y, (i === 2 ? 40 : 46) * u, room.lamps[i], 0.75));
  bars.forEach((x, b) => {
    for (let s = 1; s < STEPS; s += 3) glow(x, foot - tall + ((s + 0.5) * tall) / STEPS, 15 * u, room.bars[b][s], 0.4);
  });
  // The same light, fainter, on the floor.
  c.save();
  c.beginPath();
  c.rect(0, floor, w, h - floor);
  c.clip();
  lamps.forEach((l, i) => glow(l.x, floor + 2 * u, 30 * u, room.lamps[i], 0.35));
  c.restore();
  c.globalCompositeOperation = 'source-over';
  // The art on the wall.
  const aw = 44 * u,
    ah = 27 * u,
    ax = mid - aw / 2,
    ay = floor - 37 * u;
  c.fillStyle = '#050506';
  c.fillRect(ax - 0.6 * u, ay - 0.6 * u, aw + 1.2 * u, ah + 1.2 * u);
  const shown = room.at() === null ? 1 : nightLeft(room.at(), 0);
  if (art?.width && shown > 0) {
    c.globalAlpha = shown;
    const k = Math.max(aw / art.width, ah / art.height),
      sw = aw / k,
      sh = ah / k;
    c.drawImage(art, (art.width - sw) / 2, (art.height - sh) / 2, sw, sh, ax, ay, aw, ah);
    c.globalAlpha = 1;
  }
  // The light bars: a thin case, with its lights in it.
  bars.forEach((x, b) => {
    c.fillStyle = '#060607';
    c.fillRect(x - 1.1 * u, foot - tall - 0.6 * u, 2.2 * u, tall + 1.2 * u);
    c.fillRect(x - 3 * u, foot + 0.6 * u, 6 * u, 1 * u);
    room.bars[b].forEach((light, s) => {
      c.fillStyle = cssOf(light, 1, 1.5);
      c.fillRect(x - 0.6 * u, foot - tall + (s * tall) / STEPS, 1.2 * u, tall / STEPS - 0.25 * u);
    });
  });
  // A floor lamp on the left, a round one on a low table on the right, and a strip of light under the bench in the middle.
  const dark = '#08080a',
    bulb = (light) =>
      cssOf(
        light.map((v) => v * 0.85 + luminance(light) * 0.25),
        1,
        1.5,
      );
  c.fillStyle = dark;
  c.fillRect(lamps[0].x - 0.4 * u, lamps[0].y, 0.8 * u, floor - lamps[0].y + 1 * u);
  c.fillRect(lamps[0].x - 3.5 * u, floor, 7 * u, 1 * u);
  c.fillStyle = bulb(room.lamps[0]);
  c.beginPath();
  c.moveTo(lamps[0].x - 3 * u, lamps[0].y - 4 * u);
  c.lineTo(lamps[0].x + 3 * u, lamps[0].y - 4 * u);
  c.lineTo(lamps[0].x + 4.6 * u, lamps[0].y + 3 * u);
  c.lineTo(lamps[0].x - 4.6 * u, lamps[0].y + 3 * u);
  c.fill();
  c.fillStyle = dark;
  c.fillRect(lamps[1].x - 6 * u, lamps[1].y + 4 * u, 12 * u, 1 * u);
  c.fillRect(lamps[1].x - 5 * u, lamps[1].y + 5 * u, 0.7 * u, floor - lamps[1].y - 4 * u);
  c.fillRect(lamps[1].x + 4.3 * u, lamps[1].y + 5 * u, 0.7 * u, floor - lamps[1].y - 4 * u);
  c.fillStyle = bulb(room.lamps[1]);
  c.beginPath();
  c.arc(lamps[1].x, lamps[1].y, 4 * u, 0, 7);
  c.fill();
  c.fillStyle = dark;
  c.fillRect(mid - 20 * u, floor - 6.5 * u, 40 * u, 3 * u);
  c.fillRect(mid - 18 * u, floor - 3.5 * u, 1 * u, 4.5 * u);
  c.fillRect(mid + 17 * u, floor - 3.5 * u, 1 * u, 4.5 * u);
  c.fillStyle = bulb(room.lamps[2]);
  c.fillRect(mid - 16.5 * u, floor - 3.4 * u, 33 * u, 0.7 * u);
}

/**
 * h: { el }. tap(id, root, drawn, { ready, seen, refresh }): look at the video plugged into a card, and arriving(id, canvas, note, unplugged): show the canvas,
 * or say why there's no video (video.js). pane(id), save(id, change). cables(): the open board's cords. real: whether this desk can reach lamps at home, which only its owner's own can.
 * kind(app): what a kind of card is called. levelInto(id): the number coming into Brightness, or null.
 */
export function makeLights(h, { tap, arriving, pane, save, cables, levelInto, real = false, kind = () => 'A card' }) {
  const { el, iconButton, setIcon } = h,
    by = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join(''),
    cards = new Map(); // pane id → { end(): stop its drawing, night(on) }
  function view(p) {
    const canvas = el('canvas', {
        role: 'img',
        'aria-label': 'A pretend room, its lamps and light bars in the colours of the video',
      }),
      note = el('div', { class: 'card-off video-note' });
    const level = el('input', {
      type: 'range',
      'aria-label': 'Brightness',
      min: '0',
      max: '1',
      step: '0.01',
      oninput: () => {
        save(p.id, { value: Number(level.value) });
        wake();
      },
    });
    const said = el('span', { class: 'card-said', role: 'status' }, 'Pretend room'),
      bed = iconButton('moon', 'Good night', () => sleep(room.at() === null)),
      use = iconButton('bulb', 'Use my lamps', () => {
        full = [];
        if (!busy() && is.can && room.at() !== null) sleep(false); // after a good night the room has no colours to give
        post({ do: busy() ? 'stop' : is.can ? 'start' : 'forget' });
      }),
      leads = el('p', { class: 'card-said', role: 'status', hidden: true });
    use.hidden = true;
    const root = el(
      'div',
      { class: 'card-root video-card lights-card' },
      el('div', { class: 'video-screen' }, canvas, note),
      leads,
      el('div', { class: 'card-bar' }, el('label', {}, el('span', {}, 'Brightness'), level), said, use, bed),
    );
    const c = canvas.getContext('2d', { alpha: false }),
      small = el('canvas', { width: ACROSS, height: DOWN }),
      look = small.getContext('2d', { willReadFrequently: true });
    const room = makeRoom();
    let art = null,
      on = false,
      turning = 0,
      last = 0,
      seen = false,
      inSight = true;
    let is = { state: 'off', can: false, on: '', lamps: [], note: '', old: false, from: [] },
      full = [],
      beat = 0,
      over = false;
    cards.get(p.id)?.end();
    cards.set(p.id, {
      end: () => {
        if (busy()) post({ do: 'stop' });
        over = true;
        clearTimeout(beat);
        cancelAnimationFrame(turning);
        turning = -1;
      },
      night: () => sleep(true, true),
    });
    /** Put the lights out one by one, or light them again. cord: a trigger did it. That's for the pretend room: real lamps go out only when someone presses here. */
    function sleep(on, cord = false) {
      room.night(on);
      if (on && !cord && is.state === 'on') post({ do: 'night' });
      setIcon(
        bed,
        on ? 'sun' : 'moon',
        on ? 'Light it again' : 'Good night',
        on ? 'Light the room again' : 'Good night: the lights go out one by one',
      );
      wake();
    }
    // ---------- real lamps ----------
    const busy = () => ['starting', 'asking', 'on', 'night'].includes(is.state);
    /** Tell the server something. It answers how the lamps are. While they're in use it hears from here every second, or lets them go. */
    async function post(body) {
      let next = null,
        none = false;
      try {
        const r = await api(`/desk/api/lights/${ownId(p.id)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, by }),
        });
        next = await r.json().catch(() => null);
        none = r.status === 404 && body.do === 'look';
        if (!r.ok)
          next =
            r.status === 404 && body.do === 'look'
              ? is
              : { ...is, note: next?.error || 'That didn’t work. Try again.' };
      } catch {
        next = { ...is, note: busy() ? 'You’re offline, so the lamps go back.' : is.note };
      }
      if (over || !next) return;
      is = next;
      say();
      clearTimeout(beat);
      if (busy() && root.isConnected) beat = setTimeout(tick, 1000);
      else if (!none) beat = setTimeout(idle, AGAIN); // the computer at home may wake up, or go to sleep, while the board is open
    }
    function idle() {
      if (document.hidden) beat = setTimeout(idle, AGAIN);
      else post({ do: 'look' });
    }
    function tick() {
      if (is.state !== 'on' || !is.lamps.length || !on || !room.main || room.at() !== null) return post({ do: 'look' });
      const asked = askFor(full, is.lamps.length, room.main, levelInto(p.id) ?? valueOf(pane(p.id) || p));
      full = asked.full;
      return post({ do: 'colours', lamps: Object.fromEntries(is.lamps.map((id, i) => [id, asked.lamps[i]])) });
    }
    function say() {
      const says =
        {
          starting: `Asking ${is.on}`,
          asking: `Say yes on ${is.on}`,
          on: is.lamps.length
            ? `${is.lamps.length} ${is.lamps.length === 1 ? 'lamp' : 'lamps'} on ${is.on}`
            : `On ${is.on}`,
          night: 'Good night',
        }[is.state] ||
        (is.stopped && is.state === 'off' ? `Stopped on ${is.stopped}` : '') ||
        is.note ||
        (is.old ? 'Its lamps are away' : 'Pretend room');
      const from = is.state === 'asking' ? is.from || [] : [],
        lists = from.length ? leadsTold(from, 'lamps', kind) : '';
      leads.hidden = !lists;
      if (leads.textContent !== lists) leads.textContent = lists;
      if (said.textContent !== says) said.textContent = said.title = says;
      use.hidden = !is.can && !busy() && !is.old;
      use.disabled = is.state === 'away' || is.state === 'night';
      setIcon(
        use,
        busy() ? 'power' : is.can ? 'bulb' : 'close',
        busy() ? 'Stop' : is.can ? 'Use my lamps' : 'Pretend room again',
        busy()
          ? 'Stop: the lamps go back to how they were'
          : is.can
            ? `Light the real lamps on ${is.on} too`
            : 'Forget the real lamps: agents may change what leads to this card again',
      );
      root.closest('.pane')?.classList.toggle('working', busy());
    }
    if (real) post({ do: 'look' });
    function frame(now) {
      if (turning === -1 || (seen && !root.isConnected)) return;
      seen ||= root.isConnected;
      turning = 0;
      const into = levelInto(p.id);
      const own = into ?? valueOf(pane(p.id) || p);
      if (document.activeElement !== level || into !== null) level.value = String(own);
      h.driven().show(level, p.id, 'level');
      const moves = room.step(Math.min(0.1, (now - last) / 1000), own); // after a pause it goes on from where it was, and doesn't jump
      last = now;
      if (on && canvas.clientWidth && !root.closest('.collapsed, .tucked')) {
        const k = Math.min(2, window.devicePixelRatio || 1),
          w = Math.round(canvas.clientWidth * k),
          high = Math.round(canvas.clientHeight * k);
        if (canvas.width !== w || canvas.height !== high) {
          canvas.width = w;
          canvas.height = high;
        }
        drawRoom(c, w, high, room, art);
      }
      if (on && (moves || into !== null || !root.isConnected)) turn();
    }
    function turn() {
      if (!turning) turning = requestAnimationFrame(frame);
    }
    function wake() {
      if (!turning) {
        last = performance.now();
        turn();
      }
    }
    tap(
      p.id,
      root,
      (picture) => {
        art = picture;
        look.drawImage(picture, 0, 0, ACROSS, DOWN);
        room.see(look.getImageData(0, 0, ACROSS, DOWN).data, ACROSS, DOWN, performance.now());
        wake();
      },
      {
        ready: () => inSight || busy(),
        seen: (lit) => {
          inSight = lit;
        },
        refresh() {
          // out of sight, only real lamps need the pictures
          on = arriving(p.id, canvas, note, 'Plug moving art, a video or a filter into the first inlet on top.');
          if (!on) {
            art = null;
            room.see(null);
          }
          wake();
        },
      },
    );
    return root;
  }
  /** A trigger went off: good night in the rooms it's plugged into. Answers whether there were some. A second one changes nothing: only the button lights a room again. */
  function fire(id, outlet = null) {
    let any = false;
    for (const c of cables())
      if (c.from === id && c.in === 'night' && (!outlet || c.out === outlet)) {
        any = true;
        cards.get(c.to)?.night();
      }
    return any;
  }
  /** Only these panes are still on the open board. */
  const keep = (ids) => {
    for (const [id, card] of cards)
      if (!ids.has(id)) {
        card.end();
        cards.delete(id);
      }
  };
  return { view, fire, keep };
}
