// What a mod (mods.js) may put on the screen, and the drawing of it. A mod never draws on Hetu itself: it answers with marks, which are
// small squares near the pointer, and with little pictures for the cursor, as numbers and colours. This file checks them and draws them,
// on the desk and in the mod's own card (src/custom/made.js puts it in the page there), so both look the same.
//
// The limits are what keeps a mod from passing for Hetu: nothing big, nothing far from the pointer, nothing that stays.
export const MOST = 400,
  AT_ONCE = 40,
  BIG = 12,
  NEAR = 64,
  FAR = 120,
  LONG = 1500,
  CURSOR = 32;
/** What the browser calls a cursor, and what a mod calls it. Every other cursor, as over text or an edge to pull, stays the browser's. */
const SHAPES = { default: 'arrow', pointer: 'hand', grab: 'grab', grabbing: 'grabbing' };
const HEX = /^#[0-9a-f]{6}$/i,
  ALPHA = 0.9;
const within = (v, low, high, other = 0) => (Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : other);

/** How far a place is from the line the pointer took. */
function off(x, y, { x: bx, y: by, px: ax, py: ay }) {
  const dx = bx - ax,
    dy = by - ay,
    long = dx * dx + dy * dy,
    k = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}
/**
 * The marks that may be drawn, of whatever a mod answered. moves: where the pointer was lately, [{ x, y, px, py }].
 * { x, y, size: 1 to 12, colors: up to 4 that it goes through, life: ms, vx, vy: px a second, fall: px a second each second, step: the grid it keeps to, shrink }
 */
export function cleanMarks(list, moves) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, AT_ONCE).flatMap((m) => {
    if (
      !m ||
      typeof m !== 'object' ||
      !Number.isFinite(m.x) ||
      !Number.isFinite(m.y) ||
      !moves.some((p) => off(m.x, m.y, p) <= NEAR)
    )
      return [];
    const colors = (Array.isArray(m.colors) ? m.colors : [m.color])
      .slice(0, 4)
      .filter((c) => typeof c === 'string' && HEX.test(c));
    if (!colors.length) return [];
    const size = Math.round(within(m.size, 1, BIG, 4));
    return [
      {
        x: m.x,
        y: m.y,
        size,
        colors,
        life: within(m.life, 50, LONG, 500),
        vx: within(m.vx, -200, 200),
        vy: within(m.vy, -200, 200),
        fall: within(m.fall, -600, 600),
        step: Math.round(within(m.step, 1, BIG, size)),
        shrink: m.shrink === true,
      },
    ];
  });
}

/** Draws marks on a canvas over the whole window. avoid(): the places, { left, top, right, bottom }, that no mark may touch, asked each time it draws. Between them it does nothing at all, and the canvas is away. */
export function makeTrail(
  canvas,
  { frame = (fn) => requestAnimationFrame(fn), now = () => performance.now(), avoid = () => [] } = {},
) {
  const draw = canvas.getContext('2d');
  let all = [],
    going = false,
    was = null;
  function wipe() {
    if (was) draw.clearRect(was[0], was[1], was[2] - was[0], was[3] - was[1]);
    was = null;
  }
  function step() {
    const t = now(),
      shut = avoid(),
      box = [Infinity, Infinity, -Infinity, -Infinity];
    wipe();
    all = all.filter((m) => t - m.at < m.life);
    draw.globalAlpha = ALPHA;
    for (const m of all) {
      const s = (t - m.at) / 1000,
        k = (t - m.at) / m.life,
        dx = m.vx * s,
        dy = m.vy * s + (m.fall * s * s) / 2;
      if (Math.hypot(dx, dy) > FAR) {
        m.life = 0;
        continue;
      }
      const size = m.shrink ? Math.max(1, Math.round(m.size * (1 - k))) : m.size,
        x = Math.floor((m.x + dx) / m.step) * m.step,
        y = Math.floor((m.y + dy) / m.step) * m.step;
      if (shut.some((r) => x < r.right && x + size > r.left && y < r.bottom && y + size > r.top)) continue;
      draw.fillStyle = m.colors[Math.min(m.colors.length - 1, Math.floor(k * m.colors.length))];
      draw.fillRect(x, y, size, size);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x + size);
      box[3] = Math.max(box[3], y + size);
    }
    was = box[0] < Infinity ? box : null;
    going = all.length > 0;
    if (going) frame(step);
    else canvas.hidden = true;
  }
  return {
    add(marks) {
      if (!marks.length) return;
      if (canvas.hidden || !going) {
        // one dot for each of the page's, whatever the screen has: they're meant to be pixels
        const w = innerWidth,
          h = innerHeight;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        canvas.hidden = false;
      }
      const at = now();
      all.push(...marks.map((m) => ({ ...m, at })));
      if (all.length > MOST) all = all.slice(-MOST);
      if (!going) {
        going = true;
        frame(step);
      }
    },
    clear() {
      all = [];
      wipe();
      canvas.hidden = true;
    },
    get size() {
      return all.length;
    },
  };
}

/** The biggest group of dots that touch each other, corners too. */
function shape(dots) {
  const left = new Map(dots.map((d) => [`${d.x} ${d.y}`, d]));
  let most = [];
  for (const d of dots) {
    if (!left.delete(`${d.x} ${d.y}`)) continue;
    const all = [d];
    for (const { x, y } of all)
      for (const i of [-1, 0, 1])
        for (const j of [-1, 0, 1]) {
          const k = `${x + i} ${y + j}`,
            n = left.get(k);
          if (n) {
            left.delete(k);
            all.push(n);
          }
        }
    if (all.length > most.length) most = all;
  }
  return most;
}
/** The cursor pictures that may be used: { arrow, hand, grab, grabbing }, each { picture: rows of letters, colors: { letter: '#rrggbb' }, at: [column, row] of its point, pixel: how big one is }. */
export function cleanCursor(cursor) {
  const out = {};
  for (const name of Object.values(SHAPES)) {
    const c = cursor?.[name];
    if (!c || !Array.isArray(c.picture) || !c.colors || typeof c.colors !== 'object') continue;
    const pixel = Math.round(within(c.pixel, 1, 4, 1)),
      rows = c.picture
        .slice(0, Math.floor(CURSOR / pixel))
        .map((r) => [...String(r)].slice(0, Math.floor(CURSOR / pixel)));
    const dots = rows.flatMap((r, y) =>
      r.flatMap((k, x) => {
        const color = Object.hasOwn(c.colors, k) ? c.colors[k] : null;
        return typeof color === 'string' && HEX.test(color) ? [{ x, y, color }] : [];
      }),
    );
    const [x, y] = Array.isArray(c.at) ? c.at : [0, 0];
    // It points with something that's seen, at or beside the main shape, and is big enough to be found.
    if (
      dots.length * pixel * pixel < 24 ||
      !dots.some((d) => d.x === x && d.y === y) ||
      !shape(dots).some((d) => Math.max(Math.abs(d.x - x), Math.abs(d.y - y)) <= 2)
    )
      continue;
    out[name] = {
      dots,
      pixel,
      at: [x * pixel, y * pixel],
      w: Math.max(...dots.map((d) => d.x + 1)) * pixel,
      h: Math.max(...dots.map((d) => d.y + 1)) * pixel,
    };
  }
  return out;
}

/** Puts cursor pictures in place of the browser's own in a page, by its style rules, and takes them out again. never: where the browser's own stay. */
export function makeCursors(doc, never = '') {
  const had = new Map();
  let last = null; // rule → [cursor, priority] as it was written
  const image = ({ dots, pixel, w, h }, k) => {
    const c = doc.createElement('canvas'),
      d = c.getContext('2d');
    c.width = w * k;
    c.height = h * k;
    for (const { x, y, color } of dots) {
      d.fillStyle = color;
      d.fillRect(x * pixel * k, y * pixel * k, pixel * k, pixel * k);
    }
    return `url("${c.toDataURL()}")`;
  };
  const can = (v) => doc.defaultView.CSS.supports('cursor', v);
  function value(c, usual) {
    const one = image(c, 1),
      sharp = `image-set(${one} 1x, ${image(c, 2)} 2x) ${c.at.join(' ')}, ${usual}`;
    return can(sharp) ? sharp : `${one} ${c.at.join(' ')}, ${usual}`;
  }
  function walk(rules, fn) {
    for (const r of rules) {
      if (r.style?.cursor) fn(r);
      if (r.cssRules) walk(r.cssRules, fn);
    }
  }
  function clear() {
    for (const [r, [v, p]] of had) r.style.setProperty('cursor', v, p);
    had.clear();
    if (last) {
      const s = last.parentStyleSheet,
        i = s ? [...s.cssRules].indexOf(last) : -1;
      if (i >= 0) s.deleteRule(i);
      last = null;
    }
    for (const e of doc.querySelectorAll('style[data-cursors]')) e.remove();
  }
  return {
    set(cursor) {
      clear();
      const now = Object.fromEntries(
        Object.entries(SHAPES)
          .filter(([, name]) => cursor?.[name])
          .map(([usual, name]) => [usual, value(cursor[name], usual)]),
      );
      if (!Object.keys(now).length) return;
      const sheets = [...doc.styleSheets].filter((s) => {
        try {
          return !!s.cssRules;
        } catch {
          return false;
        }
      });
      for (const s of sheets)
        walk(s.cssRules, (r) => {
          const v = r.style.cursor;
          if (Object.hasOwn(now, v)) {
            had.set(r, [v, r.style.getPropertyPriority('cursor')]);
            r.style.setProperty('cursor', now[v], r.style.getPropertyPriority('cursor'));
          }
        });
      const s = sheets.at(-1);
      if (!s) return;
      // Where no rule says, the page's own takes over, also from the browser's rule for buttons. Text keeps its line.
      const more = [
        now.default
          ? `:where(html) { cursor: ${now.default}; } :where(button, select, summary, label) { cursor: inherit; }`
          : '',
        never ? `:is(${never}), :is(${never}) * { cursor: revert !important; }` : '',
      ].join(' ');
      if (more.trim()) {
        s.insertRule(`@media all { ${more} }`, s.cssRules.length);
        last = s.cssRules[s.cssRules.length - 1];
      }
    },
    clear,
  };
}
