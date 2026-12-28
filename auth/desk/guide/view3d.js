// The 3D part of the kit: a view to turn, with a floor and plain shapes in it (hetu.space), and the handles that move, turn and
// size what's picked (hetu.gumball). src/custom/made.js puts this file only into the cards that name one of the two. It draws on a plain
// canvas, since a browser keeps only some sixteen WebGL drawings going at once and a board can have more cards than that.
//
// Places are [x, y, z] in metres: x to the right, y towards you, z up. Angles are degrees.
const spaceNS = 'http://www.w3.org/2000/svg',
  RAD = Math.PI / 180,
  LETTERS = ['x', 'y', 'z'];
const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const times = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const between = (n, a, b) => Math.max(a, Math.min(b, n));
const UPRIGHT = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** The three directions of a thing that is turned, in degrees, around the upright. */
export const turnedAxes = (turn = 0) => {
  const c = Math.cos(turn * RAD),
    s = Math.sin(turn * RAD);
  return [
    [c, s, 0],
    [-s, c, 0],
    [0, 0, 1],
  ];
};

/** The value someone typed, in metres or degrees, or null: "0.25", "25 cm", "-10 mm", "1,5", "45°". */
export function readValue(text, angle = false) {
  const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(mm|cm|m|°|deg)?\s*$/i.exec(String(text).replace(/\u2212/g, '-'));
  if (!m) return null;
  const unit = (m[2] || '').toLowerCase(),
    isAngle = unit === '°' || unit === 'deg';
  if (unit && isAngle !== angle) return null;
  return Number(m[1].replace(',', '.')) * ({ mm: 0.001, cm: 0.01 }[unit] ?? 1);
}

/** How far to go from the place `at` along one direction, or along two, so that it's drawn at the pixel [x, y]. It only asks
 *  where places are drawn, so it works for any way of drawing: straight, or with things getting smaller far away. */
export function reachTo(to, at, along, [x, y]) {
  const by = along.map(() => 0),
    here = () => along.reduce((p, a, i) => plus(p, a, by[i]), at),
    E = 1e-3;
  for (let i = 0; i < 12; i++) {
    const p = here(),
      P = to(p),
      miss = [x - P[0], y - P[1]];
    if (Math.hypot(...miss) < 1e-3) break;
    const J = along.map((a) => {
      const Q = to(plus(p, a, E));
      return [(Q[0] - P[0]) / E, (Q[1] - P[1]) / E];
    });
    if (J.length === 1) {
      const d = J[0][0] ** 2 + J[0][1] ** 2;
      if (!(d > 1e-6)) break;
      const s = (miss[0] * J[0][0] + miss[1] * J[0][1]) / d;
      by[0] += s;
      if (Math.abs(s) < 1e-6) break;
    } else {
      const d = J[0][0] * J[1][1] - J[1][0] * J[0][1];
      if (!(Math.abs(d) > 1e-6)) break;
      by[0] += (miss[0] * J[1][1] - miss[1] * J[1][0]) / d;
      by[1] += (miss[1] * J[0][0] - miss[0] * J[0][1]) / d;
    }
  }
  return by.every(Number.isFinite) ? by : along.map(() => 0);
}

const LONG = 84,
  RING = 0.68,
  BLOCK = 0.42,
  TURN = [20, 70]; // pixels, and parts of it
const REACH = { mouse: 9, pen: 14, touch: 22 }; // how far beside a handle still takes it
const words = {
  move: (i) => `Move along ${LETTERS[i].toUpperCase()}`,
  turn: (i) => `Turn around ${LETTERS[i].toUpperCase()}`,
  size: (i) => `Size along ${LETTERS[i].toUpperCase()}`,
  free: () => 'Move freely',
};
const near = (n, step) => +(Math.round(n / step) * step).toFixed(6);
/** From the pixel to the nearest point of a line of pixels. */
const offLine = (pts, x, y) =>
  pts.reduce((best, b, i) => {
    if (!i) return Math.hypot(x - b[0], y - b[1]);
    const a = pts[i - 1],
      v = [b[0] - a[0], b[1] - a[1]],
      k = between(((x - a[0]) * v[0] + (y - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1), 0, 1);
    return Math.min(best, Math.hypot(x - a[0] - v[0] * k, y - a[1] - v[1] * k));
  }, Infinity);

/**
 * Handles over a drawing, for the thing that's picked: arrows move it, arcs turn it, squares size it, the dot moves it freely, and a
 * press on one, without dragging, takes a typed value.
 *
 * box: the element over the drawing, which has a position of its own. to(place): where a place is drawn, in the box's CSS pixels.
 * change(what): someone wants to change it. { does: 'move', 'turn', 'size' or 'free', axis: 0, 1, 2, or null for free, by, first, done }.
 * by counts from where the drag began, not from the last call: metres, degrees, or for free [x, y, z]. first is true once, to remember
 * where the thing was; done once, to save it. The gumball changes nothing itself: do as much of it as may be, and call show again.
 *
 * show({ at, axes, size, can }): at: the place. axes: its three directions (turnedAxes(30)). size: its three sizes, for the squares.
 * can: which handles there are, { move: 'xyz', turn: 'z', size: 'xyz', free: true }, which is what it is without can. show(null) puts it away.
 * draw(): again, after the view turned. busy(): whether a handle is held.
 */
export function makeGumball(box, { to, change = () => {}, step = { move: 0.01, turn: 1 } }) {
  let me = null,
    held = null,
    field = null,
    over = null;
  const svg = document.createElementNS(spaceNS, 'svg'),
    bits = new Map(),
    said = document.createElement('output');
  svg.setAttribute('class', 'gumball');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Move, turn and size');
  said.className = 'gumball-says';
  said.hidden = true;
  const make = (name, up, cls = '') => {
    const n = document.createElementNS(spaceNS, name);
    if (cls) n.setAttribute('class', cls);
    up.append(n);
    return n;
  };
  for (const [does, i] of [
    ...[0, 1, 2].flatMap((n) => [
      ['turn', n],
      ['move', n],
      ['size', n],
    ]),
    ['free', null],
  ]) {
    const g = make('g', svg, `${does} ${LETTERS[i] ?? ''}`),
      key = `${does}${i ?? ''}`;
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', words[does](i));
    g.setAttribute('tabindex', '0');
    bits.set(key, {
      does,
      i,
      g,
      back: make('path', g, 'back'),
      line: make('path', g, 'line'),
      solid: make('path', g, 'solid'),
      hit: null,
    });
  }
  const pie = make('path', svg, 'pie');
  svg.append(pie);
  box.append(svg, said);

  const can = (does, i) => {
    const c = me.can ?? {};
    return does === 'free'
      ? c.free !== false
      : (c[does] ?? (does === 'turn' ? 'z' : 'xyz')).includes(LETTERS[i]) &&
          (does !== 'size' || Number.isFinite(me.size?.[i]));
  };
  const d = (pts, shut) => `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}${shut ? 'z' : ''}`;
  /** How the thing's directions are drawn: pixels for a metre along each, and how long 1 pixel is in metres. */
  function seen(it) {
    const P = to(it.at),
      e = 1e-3,
      v = it.axes.map((a) => {
        const Q = to(plus(it.at, a, e));
        return [(Q[0] - P[0]) / e, (Q[1] - P[1]) / e];
      });
    const scale = Math.sqrt(v.reduce((s, [x, y]) => s + x * x + y * y, 0) / 2) || 1;
    return { P, v: v.map(([x, y]) => [x / scale, y / scale]), scale };
  }
  const flat = (v, a, b) => Math.abs(v[a][0] * v[b][1] - v[a][1] * v[b][0]); // 1: the two directions are seen straight on, 0: from the side
  const round = (i) => [(i + 1) % 3, (i + 2) % 3];
  const freely = (it) => {
    const { v } = seen(it);
    if (flat(v, 0, 1) > 0.2) return [0, 1];
    return flat(v, 0, 2) >= flat(v, 1, 2) ? [0, 2] : [1, 2];
  };

  function draw() {
    svg.toggleAttribute('hidden', !me);
    if (!me) {
      said.hidden = true;
      return;
    }
    const { P, v } = seen(me),
      out = (i, k) => [P[0] + v[i][0] * k, P[1] + v[i][1] * k],
      long = (i) => Math.hypot(...v[i]);
    for (const [key, b] of bits) {
      const { does, i, g } = b;
      let hit = null,
        line = '',
        solid = '',
        back = '';
      if (can(does, i)) {
        if (does === 'free') {
          hit = [P];
          solid = `M${P[0] - 5} ${P[1]}a5 5 0 1 0 10 0a5 5 0 1 0-10 0z`;
        }
        if (does === 'move' && long(i) > 0.28) {
          const tip = out(i, LONG),
            u = v[i].map((n) => n / long(i)),
            w = [-u[1], u[0]],
            foot = [tip[0] - u[0] * 11, tip[1] - u[1] * 11];
          line = d([out(i, 9 / long(i)), foot]);
          solid = d([tip, [foot[0] + w[0] * 5, foot[1] + w[1] * 5], [foot[0] - w[0] * 5, foot[1] - w[1] * 5]], true);
          hit = [out(i, LONG * 0.7), tip];
        }
        if (does === 'size' && long(i) > 0.4) {
          const c = out(i, LONG * BLOCK),
            r = 4.5;
          solid = d(
            [
              [c[0] - r, c[1] - r],
              [c[0] + r, c[1] - r],
              [c[0] + r, c[1] + r],
              [c[0] - r, c[1] + r],
            ],
            true,
          );
          hit = [c];
        }
        if (does === 'turn') {
          const [a, c] = round(i);
          if (flat(v, a, c) > 0.2) {
            hit = Array.from({ length: 13 }, (_, n) => {
              const t = (TURN[0] + ((TURN[1] - TURN[0]) * n) / 12) * RAD;
              return [0, 1].map((k) => P[k] + LONG * RING * (v[a][k] * Math.cos(t) + v[c][k] * Math.sin(t)));
            });
            line = d(hit);
          }
        }
        back = `${line}${solid}`;
      }
      b.hit = hit;
      g.toggleAttribute('hidden', !hit || (held && held.key !== key));
      g.classList.toggle('on', held?.key === key || (!held && over === key));
      b.back.setAttribute('d', back);
      b.line.setAttribute('d', line);
      b.solid.setAttribute('d', solid);
    }
    pie.setAttribute('d', held?.does === 'turn' && held.by ? wedge() : '');
    if (held?.moved) say(held.does, held.by, held.last);
    else said.hidden = true;
  }
  /** What was turned so far, as a slice from where the finger took hold. */
  function wedge() {
    const { P, v } = seen(held.was),
      [a, c] = round(held.i),
      sweep = between(held.by, -360, 360),
      n = Math.max(2, Math.ceil(Math.abs(sweep) / 6));
    return d(
      [
        P,
        ...Array.from({ length: n + 1 }, (_, k) => {
          const t = (held.from + (sweep * k) / n) * RAD;
          return [0, 1].map((q) => P[q] + LONG * RING * (v[a][q] * Math.cos(t) + v[c][q] * Math.sin(t)));
        }),
      ],
      true,
    );
  }
  function put(el, [x, y]) {
    const w = box.clientWidth,
      h = box.clientHeight;
    el.style.left = `${between(x, 44, w - 44)}px`;
    el.style.top = `${between(y, 18, h - 18)}px`;
  }
  /** Beside a point, away from the middle of the handles, so what's said doesn't cover what's held. */
  const beside = ([x, y], far) => {
    const P = to(me.at),
      v = [x - P[0], y - P[1]],
      n = Math.hypot(...v);
    return n < 1 ? [x, y - far] : [x + (v[0] / n) * far * 1.3, y + (v[1] / n) * far];
  };
  const metres = (n) => `${n.toFixed(2)} m`;
  function say(does, by, p) {
    said.hidden = false;
    said.textContent =
      does === 'turn'
        ? `${Math.round(by * 10) / 10}°`
        : does === 'size'
          ? metres(me.size[held.i])
          : does === 'free'
            ? metres(Math.hypot(...by))
            : `${by < 0 ? '\u2212' : ''}${metres(Math.abs(by))}`;
    put(said, beside(p, 30));
  }
  const freeze = (it) => ({ ...it, at: [...it.at], axes: it.axes.map((a) => [...a]), size: it.size && [...it.size] });
  /** Tell the card, and draw what it made of it. */
  function ask(what) {
    change({ axis: null, first: false, done: false, ...what });
    draw();
  }

  const spot = (e) => {
    const r = box.getBoundingClientRect();
    return [
      (e.clientX - r.left) * (box.clientWidth / r.width || 1),
      (e.clientY - r.top) * (box.clientHeight / r.height || 1),
    ];
  };
  function under([x, y], kind) {
    if (!me) return null;
    let best = null,
      far = REACH[kind] ?? REACH.mouse;
    for (const [key, b] of bits)
      if (b.hit) {
        const off = offLine(b.hit, x, y);
        if (off < far) {
          far = off;
          best = key;
        }
      }
    return best;
  }
  const angle = (it, i, p) => {
    const [a, c] = round(i),
      [s, t] = reachTo(to, it.at, [it.axes[a], it.axes[c]], p);
    return Math.atan2(t, s) / RAD;
  };
  function down(e) {
    if (field && !field.contains(e.target)) shut();
    if (held) {
      if (e.pointerId !== held.id) stop();
      return;
    } // a second finger: that's a pinch, so it goes back to where it was
    if (e.button || !me || field?.contains(e.target)) return;
    const p = spot(e),
      key = under(p, e.pointerType);
    if (!key) return;
    e.preventDefault();
    e.stopPropagation();
    const { does, i } = bits.get(key),
      was = freeze(me),
      dirs = does === 'free' ? freely(was) : [i];
    held = {
      key,
      does,
      i,
      was,
      id: e.pointerId,
      start: p,
      last: p,
      moved: false,
      by: does === 'free' ? [0, 0, 0] : 0,
      dirs,
    };
    if (does === 'turn') {
      held.from = held.turned = angle(was, i, p);
      held.sum = 0;
    } else
      held.slip = reachTo(
        to,
        was.at,
        dirs.map((n) => was.axes[n]),
        p,
      );
    try {
      box.setPointerCapture(e.pointerId);
    } catch {}
    draw();
  }
  function move(e) {
    if (!held) {
      if (e.pointerType !== 'touch' && !e.buttons) {
        const key = under(spot(e), e.pointerType);
        if (key !== over) {
          over = key;
          box.classList.toggle('on-handle', !!key);
          draw();
        }
      }
      return;
    }
    if (e.pointerId !== held.id) return;
    e.preventDefault();
    e.stopPropagation();
    const p = spot(e),
      { does, i, was, dirs } = held;
    held.last = p;
    if (!held.moved && Math.hypot(p[0] - held.start[0], p[1] - held.start[1]) < 4) return;
    let by;
    if (does === 'turn') {
      const now = angle(was, i, p);
      let more = now - held.turned;
      more -= Math.round(more / 360) * 360;
      held.sum += more;
      held.turned = now;
      const to15 = near(held.sum, 15);
      by = e.shiftKey || Math.abs(held.sum - to15) < 2.5 ? to15 : near(held.sum, step.turn);
    } else {
      const got = reachTo(
        to,
        was.at,
        dirs.map((n) => was.axes[n]),
        p,
      ).map((n, k) => near(n - held.slip[k], e.shiftKey ? step.move * 10 : step.move));
      by =
        does === 'free'
          ? dirs.reduce((s, n, k) => plus(s, was.axes[n], got[k]), [0, 0, 0])
          : does === 'size'
            ? Math.max(got[0], 0.01 - was.size[i])
            : got[0];
    }
    const first = !held.moved;
    held.moved = true;
    held.by = by;
    ask({ does, axis: i, by, first });
  }
  function up(e) {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    const { does, i, by, moved, key } = held;
    held = null;
    if (moved) ask({ does, axis: i, by, done: true });
    else {
      draw();
      if (does !== 'free') type(key);
    }
  }
  /** Back to where it was. */
  function stop() {
    if (!held) return;
    const { does, i, moved } = held;
    held = null;
    if (moved) ask({ does, axis: i, by: does === 'free' ? [0, 0, 0] : 0, done: true });
    else draw();
  }
  function shut(focus = false) {
    if (!field) return;
    const f = field,
      key = f.dataset.of;
    field = null;
    f.remove();
    if (focus) bits.get(key)?.g.focus({ preventScroll: true });
  }
  function type(key) {
    shut();
    const b = bits.get(key),
      { does, i } = b,
      turn = does === 'turn',
      end = b.hit[turn ? 6 : b.hit.length - 1];
    const f = (field = document.createElement('input'));
    f.className = 'gumball-types';
    f.dataset.of = key;
    f.type = 'text';
    f.enterKeyHint = 'done';
    f.autocomplete = 'off';
    f.setAttribute('aria-label', `${words[does](i)}, ${turn ? 'degrees' : 'metres'}`);
    f.placeholder = turn ? '45°' : '0.25 m';
    if (does === 'size') f.value = me.size[i].toFixed(2);
    f.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        shut(true);
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const n = readValue(f.value, turn);
      if (n === null || (does === 'size' && n <= 0)) {
        f.setAttribute('aria-invalid', 'true');
        f.select();
        return;
      }
      const by = does === 'size' ? n - me.size[i] : n;
      shut(true);
      once(does, i, by);
    });
    f.addEventListener('blur', () => {
      if (field === f) shut();
    });
    box.append(f);
    put(f, beside(end, 32));
    f.focus({ preventScroll: true });
    f.select();
  }
  /** A change all at once, typed or by a key. */
  function once(does, i, by) {
    ask({ does, axis: i, by, first: true });
    ask({ does, axis: i, by, done: true });
  }
  for (const [key, { does, i, g }] of bits)
    g.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && does !== 'free') {
        e.preventDefault();
        e.stopPropagation();
        type(key);
        return;
      }
      const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!way) return;
      e.preventDefault();
      e.stopPropagation();
      const n = does === 'turn' ? (e.shiftKey ? 15 : step.turn) : step.move * (e.shiftKey ? 10 : 1);
      if (does === 'free') {
        const [a, b] = freely(me);
        once('free', null, plus(plus([0, 0, 0], me.axes[a], way[0] * n), me.axes[b], (b === 2 ? -1 : 1) * way[1] * n));
        return;
      }
      const by = (way[0] - way[1]) * n;
      once(does, i, does === 'size' ? Math.max(by, 0.01 - me.size[i]) : by);
    });
  const keys = (e) => {
    if (held && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
  };
  // Before the drawing's own listeners: a handle over a thing is the handle's.
  box.addEventListener('pointerdown', down, true);
  box.addEventListener('pointermove', move, true);
  box.addEventListener('pointerup', up, true);
  box.addEventListener(
    'pointercancel',
    (e) => {
      if (held?.id === e.pointerId) stop();
    },
    true,
  );
  addEventListener('keydown', keys, true);
  return {
    show(it) {
      me = it && { ...it, at: [...it.at], axes: it.axes ?? UPRIGHT };
      if (!me) {
        held = null;
        shut();
      }
      if (!held) draw();
      else if (me) draw();
    },
    draw,
    busy: () => !!held,
  };
}

const LOOKS = { space: '3D', plan: 'Plan', front: 'Elevation' };
/**
 * A view of a small space in 3D, plan and elevation, with a floor, to turn by dragging and to zoom with two fingers.
 *
 * box: an empty element, a card-space. room: the two far corners of what's to be seen, [[-2, 0, 0], [2, 3, 2.5]].
 * draw(pen): puts everything in it, each time: pen.box({ id, at, size, turn, color, on }), whose at is the middle of its foot,
 * pen.line(places, color, width), and pen.words(text, place). pick(id): a box was pressed, or null beside them.
 * change: with it, view.gumball is there, on this view.
 */
export function makeSpace(
  box,
  {
    room = [
      [-2, 0, 0],
      [2, 3, 2.5],
    ],
    draw = () => {},
    pick = () => {},
    change = null,
    look = 'space',
    yaw = -32,
    pitch = 28,
  } = {},
) {
  let W = 1,
    H = 1,
    zoom = 1,
    slide = [0, 0],
    cam = null,
    faces = [],
    next = 0,
    turning = null;
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d'),
    bar = document.createElement('div'),
    touches = new Map();
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'A space in 3D. The arrow keys turn it, plus and minus zoom.');
  bar.className = 'view-looks';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'View');
  for (const [name, says] of Object.entries(LOOKS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.look = name;
    b.textContent = says;
    b.addEventListener('click', () => to(name));
    bar.append(b);
  }
  box.append(canvas, bar);

  const directions = () => {
    if (look === 'plan') return { r: [1, 0, 0], u: [0, -1, 0], f: [0, 0, 1] };
    if (look === 'front') return { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] };
    const a = yaw * RAD,
      p = pitch * RAD,
      c = Math.cos,
      s = Math.sin;
    return { r: [c(a), s(a), 0], u: [s(a) * s(p), -c(a) * s(p), c(p)], f: [-s(a) * c(p), c(a) * c(p), s(p)] };
  };
  function aim() {
    const c = directions(),
      [lo, hi] = room,
      corners = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [0, 1, 2].map((k) => ((n >> k) & 1 ? hi : lo)[k]));
    const span = (v) => {
        const all = corners.map((p) => times(p, v));
        return [Math.min(...all), Math.max(...all)];
      },
      [l, r] = span(c.r),
      [b, t] = span(c.u);
    const scale = Math.max(1, Math.min((W - 56) / (r - l), (H - 84) / (t - b))) * zoom;
    cam = {
      ...c,
      scale,
      at: (p) => [
        W / 2 + slide[0] + scale * (times(p, c.r) - (l + r) / 2),
        H / 2 + 10 + slide[1] - scale * (times(p, c.u) - (b + t) / 2),
      ],
    };
  }
  const at = (p) => cam.at(p);
  const style = (n) => getComputedStyle(box).getPropertyValue(n).trim();
  function path(pts, shut) {
    g.beginPath();
    pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...at(p)));
    if (shut) g.closePath();
  }
  function floor(rule, dim) {
    const [lo, hi] = room,
      gap = [0.1, 0.25, 0.5, 1, 2, 5, 10, 50, 100].find((s) => s * cam.scale > 22) ?? 100;
    if (look === 'front') {
      g.strokeStyle = dim;
      g.lineWidth = 1;
      path([
        [lo[0], hi[1], lo[2]],
        [hi[0], hi[1], lo[2]],
      ]);
      g.stroke();
      return;
    }
    for (const [k, o] of [
      [0, 1],
      [1, 0],
    ])
      for (let n = 0, v; (v = Math.min(hi[k], lo[k] + n * gap)) <= hi[k] && n < 400; n++) {
        const a = [0, 0, lo[2]],
          b = [0, 0, lo[2]];
        a[k] = b[k] = v;
        a[o] = lo[o];
        b[o] = hi[o];
        g.strokeStyle = v === lo[k] || v === hi[k] ? dim : rule;
        g.lineWidth = 1;
        path([a, b]);
        g.stroke();
        if (v === hi[k]) break;
      }
  }
  function paint() {
    next = 0;
    const dpr = Math.min(3, devicePixelRatio || 1);
    W = box.clientWidth;
    H = box.clientHeight;
    if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr);
    if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.lineJoin = g.lineCap = 'round';
    aim();
    const surface = style('--surface'),
      dim = style('--dim'),
      accent = style('--accent'),
      fg = style('--fg');
    faces = [];
    const after = [];
    floor(style('--rule'), dim);
    draw({
      box({ id = null, at: [x, y, z], size: [w, h, t], turn = 0, color = dim, on = false }) {
        const [a, b, up] = turnedAxes(turn),
          P = (i, j, k) => plus(plus(plus([x, y, z], a, (i * w) / 2), b, (j * h) / 2), up, k * t),
          mid = times(P(0, 0, 0.5), cam.f);
        for (const [n, tone, pts] of [
          [up, 0.2, [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)]],
          [a, 0.42, [P(1, -1, 0), P(1, 1, 0), P(1, 1, 1), P(1, -1, 1)]],
          [a.map((q) => -q), 0.42, [P(-1, -1, 0), P(-1, 1, 0), P(-1, 1, 1), P(-1, -1, 1)]],
          [b, 0.31, [P(-1, 1, 0), P(1, 1, 0), P(1, 1, 1), P(-1, 1, 1)]],
          [b.map((q) => -q), 0.31, [P(-1, -1, 0), P(1, -1, 0), P(1, -1, 1), P(-1, -1, 1)]],
        ]) {
          if (times(n, cam.f) > 1e-3) faces.push({ id, pts, far: mid, color, tone, on });
        }
      },
      line(places, color = dim, width = 1.5) {
        after.push(() => {
          g.strokeStyle = color;
          g.lineWidth = width;
          path(places);
          g.stroke();
        });
      },
      words(text, place, color = dim) {
        after.push(() => {
          const [px, py] = at(place);
          g.font = `12px ${style('--font-body') || 'sans-serif'}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          const w = g.measureText(text).width;
          g.globalAlpha = 0.85;
          g.fillStyle = surface;
          g.fillRect(px - w / 2 - 3, py - 8, w + 6, 16);
          g.globalAlpha = 1;
          g.fillStyle = color;
          g.fillText(text, px, py);
        });
      },
      fg,
      dim,
      accent,
    });
    // The farthest box first, whole, so a near one covers it.
    faces.sort((a, b) => a.far - b.far);
    for (const f of faces) {
      path(f.pts, true);
      g.fillStyle = surface;
      g.fill();
      g.globalAlpha = f.tone;
      g.fillStyle = f.color;
      g.fill();
      g.globalAlpha = f.on ? 1 : 0.7;
      g.strokeStyle = f.color;
      g.lineWidth = f.on ? 2 : 1;
      g.stroke();
      g.globalAlpha = 1;
    }
    after.forEach((f) => f());
    compass();
    gumball?.draw();
  }
  /** Which way is which, in the corner. */
  function compass() {
    const O = [30, H - 30];
    g.font = `600 11px ${style('--font-body') || 'sans-serif'}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 1.5;
    UPRIGHT.forEach((a, i) => {
      const v = [times(a, cam.r), -times(a, cam.u)];
      if (Math.hypot(...v) < 0.2) return;
      g.strokeStyle = g.fillStyle = style(`--axis-${LETTERS[i]}`);
      g.beginPath();
      g.moveTo(...O);
      g.lineTo(O[0] + v[0] * 15, O[1] + v[1] * 15);
      g.stroke();
      g.fillText(LETTERS[i].toUpperCase(), O[0] + v[0] * 23, O[1] + v[1] * 23);
    });
  }
  const soon = () => {
    next ||= requestAnimationFrame(paint);
  };
  function to(name) {
    look = name;
    zoom = 1;
    slide = [0, 0];
    for (const b of bar.children) b.setAttribute('aria-pressed', String(b.dataset.look === name));
    soon();
  }
  function closer(by, [x, y] = [W / 2, H / 2]) {
    const was = zoom;
    zoom = between(zoom * by, 0.4, 12);
    const k = zoom / was;
    slide = [x - W / 2 - (x - W / 2 - slide[0]) * k, y - H / 2 - 10 - (y - H / 2 - 10 - slide[1]) * k];
    soon();
  }
  const spot = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * (W / r.width || 1), (e.clientY - r.top) * (H / r.height || 1)];
  };
  const within = ([x, y], pts) => {
    let c = false;
    const n = pts.map(at);
    for (let i = 0, j = n.length - 1; i < n.length; j = i++)
      if (n[i][1] > y !== n[j][1] > y && x < ((n[j][0] - n[i][0]) * (y - n[i][1])) / (n[j][1] - n[i][1]) + n[i][0])
        c = !c;
    return c;
  };
  const pair = () => {
    const [a, b] = [...touches.values()];
    return { far: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const p = spot(e);
    touches.set(e.pointerId, p);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    turning = touches.size === 1 ? { p, start: p, moved: false } : null;
    if (touches.size === 2) turning = { two: pair() };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId) || !turning) return;
    const p = spot(e);
    touches.set(e.pointerId, p);
    if (turning.two) {
      if (touches.size < 2) return;
      const now = pair(),
        was = turning.two;
      slide = [slide[0] + now.mid[0] - was.mid[0], slide[1] + now.mid[1] - was.mid[1]];
      closer(now.far / was.far, now.mid);
      turning.two = now;
      return;
    }
    if (!turning.moved && Math.hypot(p[0] - turning.start[0], p[1] - turning.start[1]) < 4) return;
    turning.moved = true;
    const [dx, dy] = [p[0] - turning.p[0], p[1] - turning.p[1]];
    turning.p = p;
    if (look === 'space' && !e.shiftKey) {
      yaw = (yaw - dx * 0.4) % 360;
      pitch = between(pitch + dy * 0.3, 4, 88);
    } else slide = [slide[0] + dx, slide[1] + dy];
    soon();
  });
  const lift = (e) => {
    if (!touches.delete(e.pointerId)) return;
    const t = turning;
    turning = null;
    if (e.type === 'pointerup' && t && !t.two && !t.moved)
      pick([...faces].reverse().find((f) => within(t.start, f.pts))?.id ?? null);
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('dblclick', (e) => {
    e.preventDefault();
    zoom = 1;
    slide = [0, 0];
    soon();
  });
  // A trackpad's pinch comes as this. The wheel alone stays the board's.
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      closer(Math.exp(-e.deltaY * 0.01), spot(e));
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[e.key],
      k = { '+': 1.2, '=': 1.2, '-': 1 / 1.2 }[e.key];
    if ((!by && !k) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (k) {
      closer(k);
      return;
    }
    if (look === 'space') {
      yaw += by[0];
      pitch = between(pitch + by[1], 4, 88);
    } else slide = [slide[0] + by[0] * 3, slide[1] + by[1] * 4];
    soon();
  });
  const gumball =
    change &&
    makeGumball(box, {
      to: at,
      change: (c) => {
        change(c);
        if (next) {
          cancelAnimationFrame(next);
        }
        paint();
      },
    });
  new ResizeObserver(soon).observe(box);
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', soon);
  aim();
  to(look);
  return { draw: soon, look: to, at, gumball, canvas, now: () => ({ look, yaw, pitch, zoom }) };
}
