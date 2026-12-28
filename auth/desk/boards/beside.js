// Further out than one whole board: all the boards beside each other, each as a small map of its cards (far.js draws one board
// from far away). They stand in rows, in the order of the tabs, with a frame round each group. The boards that aren't open are
// only drawn, from what the desk keeps of them: nothing on them loads or runs. The rules come first and need no page.
import { fit, MIN_SCALE } from './camera.js';
import { coverOf, roomsOf } from './folder.js';
import { standing, bundles, makePaths } from './far.js';

/** Of one board's place among the others: its size, the space beside it, and the space under it, where its name goes. */
export const TILE = { w: 2400, h: 1600 },
  BESIDE = 320,
  UNDER = 660;
const BAR = 48; // pixels at the bottom for the zoom bar, so it lies on no name
const EDGE = 130,
  HEAD = 340,
  PAD = 120,
  MOST = 1.6,
  COLUMNS = 6,
  EMPTY = { x: 0, y: 0, w: 1000, h: 700 };
/** The least the rows are drawn at, where a name still has room. With more boards than fit then, they move the view. */
export const LEAST = 0.06;

/** Where the boards stand, in rows of so many. items: as inGroups gives them (tabs.js). A group begins a row of its own. */
export function rowsOf(items, columns) {
  const tiles = [],
    frames = [],
    stepX = TILE.w + BESIDE,
    stepY = TILE.h + UNDER;
  let y = 0,
    loose = [];
  const put = (ids, top) => {
    ids.forEach((id, i) =>
      tiles.push({ id, x: (i % columns) * stepX, y: top + Math.floor(i / columns) * stepY, ...TILE }),
    );
    return top + Math.ceil(ids.length / columns) * stepY;
  };
  const flush = () => {
    if (loose.length) y = put(loose, y);
    loose = [];
  };
  for (const it of items) {
    if (it.board) {
      loose.push(it.board.id);
      continue;
    }
    flush();
    const top = y,
      ids = it.boards.map((b) => b.id),
      end = put(ids, top + HEAD);
    frames.push({
      id: it.group.id,
      name: it.group.name,
      x: -PAD,
      y: top,
      w: Math.min(columns, ids.length) * stepX - BESIDE + 2 * PAD,
      h: end - top - PAD,
    });
    y = end + PAD;
  }
  flush();
  return { tiles, frames };
}
const allOf = ({ tiles, frames }) => [...frames, ...tiles.map((t) => ({ ...t, h: t.h + UNDER - PAD }))];
/** The rows that show the boards largest in a view of this size. */
export function arranged(items, width, height) {
  let best = null;
  for (let n = 1; n <= COLUMNS; n++) {
    const rows = rowsOf(items, n),
      all = allOf(rows),
      scale = fit(all, width, height - BAR, 40, 0.001).scale;
    // More than fit at once: as many beside each other as the window is wide, and the rest further down.
    if (
      best &&
      best.scale < LEAST &&
      fit(
        all.map((r) => ({ ...r, y: 0, h: 1 })),
        width,
        height,
        40,
        0.001,
      ).scale < LEAST
    )
      break;
    if (!best || scale > best.scale + 1e-9 || (scale < LEAST && best.scale < LEAST)) best = { ...rows, scale };
  }
  return best;
}
/** The view with all the boards in it, or as many as fit, from the top. */
export function wholeOf(rows, width, height) {
  const cam = fit(allOf(rows), width, height - BAR, 40, LEAST),
    top = Math.min(...allOf(rows).map((r) => r.y));
  return { ...cam, y: Math.max(cam.y, 40 - top * cam.scale) };
}
const around = (boxes) => {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};
const boxOf = (layout) => {
  const all = roomsOf(layout);
  return all.length ? around(all) : EMPTY;
};
/** Below this zoom the other boards come into view: the whole board takes up half the window then. */
export const leavesAt = (layout, width, height) =>
  Math.min(0.2, Math.max(MIN_SCALE * 1.1, fit([boxOf(layout)], width, height).scale / 2));
/** How a board lies in its tile: a point of the board, times m, plus x and y, is that point among the boards. */
export function laidIn(tile, layout) {
  const b = boxOf(layout),
    m = Math.min(MOST, (tile.w - 2 * EDGE) / b.w, (tile.h - 2 * EDGE) / b.h);
  return { m, x: tile.x + (tile.w - b.w * m) / 2 - b.x * m, y: tile.y + (tile.h - b.h * m) / 2 - b.y * m };
}
/** A board's own camera that shows it just where it's drawn among the boards, and the other way round. */
export const nearer = (cam, at) => ({
  scale: cam.scale * at.m,
  x: cam.x + at.x * cam.scale,
  y: cam.y + at.y * cam.scale,
});
export const further = (cam, at) => {
  const scale = cam.scale / at.m;
  return { scale, x: cam.x - at.x * scale, y: cam.y - at.y * scale };
};
/** Part of the way from one camera to another, zooming evenly about the one point that stays where it is. */
export function between(a, b, t) {
  const k = b.scale / a.scale;
  if (Math.abs(k - 1) < 0.001)
    return { scale: a.scale + (b.scale - a.scale) * t, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  const s = k ** t,
    still = (p, q) => (q - p * k) / (1 - k),
    px = still(a.x, b.x),
    py = still(a.y, b.y);
  return { scale: a.scale * s, x: px + (a.x - px) * s, y: py + (a.y - py) * s };
}
const NS = 'http://www.w3.org/2000/svg',
  FLY = 480;

/**
 * h: the desk's helpers. desk: { stage, items(): the tabs in order (tabs.js), current(), layout(id), camera(): the open board's, accent(p),
 * says(b): what a board has to say, or '', open(id, camera): show this board so, view(id): where a press on it leads, still(): less motion, changed() }.
 */
export function makeBeside({ el }, desk) {
  const svg = (tag, attrs = {}, ...kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const world = svg('g'),
    map = svg('svg', { class: 'beside-map', 'aria-hidden': 'true' }, world),
    names = el('div', { class: 'beside-names', role: 'group', 'aria-label': 'All boards' });
  const root = el('div', { class: 'beside', hidden: true }, map, names);
  desk.stage.append(root);
  let on = false,
    cam = null,
    rows = null,
    at = new Map(),
    drawn = '',
    hiding = 0,
    flying = 0;
  const paths = new Map(); // a board's id → its cords' paths, kept until something on it is elsewhere
  const size = () => {
    const r = desk.stage.getBoundingClientRect();
    return [r.width, r.height];
  };
  const ids = () => desk.items().flatMap((it) => (it.board ? [it.board.id] : it.boards.map((b) => b.id)));

  const pathsFor = (id) => {
    if (!paths.has(id)) paths.set(id, makePaths(true));
    return paths.get(id);
  };

  function draw() {
    const items = desk.items(),
      boards = new Map(items.flatMap((it) => (it.board ? [it.board] : it.boards)).map((b) => [b.id, b])),
      now = desk.current();
    rows = arranged(items, ...size());
    at = new Map(rows.tiles.map((t) => [t.id, laidIn(t, desk.layout(t.id))]));
    const looks = rows.tiles.map((t) => {
      const layout = desk.layout(t.id),
        { cards, frames } = standing(layout),
        box = new Map(cards.map((c) => [c.p.id, c.box])),
        panes = new Map(layout.panes.map((p) => [p.id, p])),
        stands = (id) => {
          const p = panes.get(id),
            on = p && (coverOf(layout, p) || p).id;
          return box.has(on) ? on : null;
        };
      return {
        t,
        now: t.id === now,
        name: boards.get(t.id).name,
        says: desk.says(boards.get(t.id)),
        count: layout.panes.filter((p) => p.app !== 'folder' || p.board).length,
        cards: cards.map((c) => [c.box, desk.accent(c.p)]),
        frames: frames.map((f) => [f.box, desk.accent(f.p)]),
        cords: pathsFor(t.id)(layout, cards, bundles(layout, stands)),
      };
    });
    for (const id of paths.keys()) if (!boards.has(id)) paths.delete(id);
    const key = JSON.stringify([looks, rows.frames]);
    if (key === drawn) return;
    drawn = key;
    const rect = ({ x, y, w, h }, rx, attrs = {}) => svg('rect', { x, y, width: w, height: h, rx, ...attrs });
    world.replaceChildren(
      ...rows.frames.map((f) => rect(f, 130, { class: 'beside-group' })),
      ...looks.map(({ t, now: open, cards, frames, cords }) => {
        const p = at.get(t.id),
          tint = ([box, accent], cls) => {
            const n = rect(box, 10 / p.m, { class: cls });
            n.style.setProperty('--accent', accent);
            return n;
          };
        return svg(
          'g',
          { class: `beside-board${open ? ' now' : ''}`, 'data-board': t.id },
          rect(t, 90, { class: 'beside-tile' }),
          svg(
            'g',
            { transform: `translate(${p.x} ${p.y}) scale(${p.m})` },
            ...frames.map((x) => tint(x, 'beside-frame')),
            ...cords.map((d) => svg('path', { class: 'beside-cord', d })),
            ...cards.map((x) => tint(x, 'beside-card')),
          ),
        );
      }),
    );
    const had = document.activeElement?.closest?.('.beside-name')?.dataset.board;
    names.replaceChildren(
      ...rows.frames.map((f) => el('span', { class: 'beside-title' }, f.name)),
      ...looks.map(({ t, now: open, name, says, count }) =>
        el(
          'button',
          {
            type: 'button',
            class: 'beside-name',
            'data-board': t.id,
            title: name,
            ...(open ? { 'aria-current': 'page' } : {}),
            onclick: (e) => {
              if (!e.detail) fly(t.id);
            },
          },
          el('b', {}, name),
          el('span', {}, `${count} card${count === 1 ? '' : 's'}`, says ? el('em', {}, ` · ${says}`) : null),
        ),
      ),
    );
    if (had) names.querySelector(`[data-board="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  }
  function show() {
    world.setAttribute('transform', `translate(${cam.x} ${cam.y}) scale(${cam.scale})`);
    const put = (n, x, y, w) => {
        n.style.transform = `translate(${Math.round(x * cam.scale + cam.x)}px, ${Math.round(y * cam.scale + cam.y)}px)`;
        n.style.width = `${Math.round(w * cam.scale)}px`;
      },
      all = [...names.children];
    rows.frames.forEach((f, i) => put(all[i], f.x, f.y, f.w));
    rows.tiles.forEach((t, i) => put(all[rows.frames.length + i], t.x, t.y + t.h, t.w));
  }
  /** Go from the open board, where it is on the screen, out to all of them. */
  function enter() {
    clearTimeout(hiding);
    drawn = '';
    root.hidden = false;
    draw();
    on = true;
    cam = further(desk.camera(), at.get(desk.current()));
    show();
    root.getBoundingClientRect();
    desk.stage.classList.add('all-boards');
    desk.changed();
  }
  function leave() {
    if (!on) return;
    on = false;
    cancelAnimationFrame(flying);
    flying = 0;
    desk.stage.classList.remove('all-boards');
    hiding = setTimeout(() => {
      root.hidden = true;
    }, 260);
    desk.changed();
  }
  const open = (id, camera) => {
    leave();
    desk.open(id, camera);
  };
  /** Move the view, and then do something. */
  function glide(to, then = () => {}) {
    cancelAnimationFrame(flying);
    if (desk.still()) {
      cam = to;
      show();
      return then();
    }
    const from = cam,
      t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / FLY)),
        eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      cam = between(from, to, eased);
      show();
      if (t < 1) flying = requestAnimationFrame(step);
      else {
        flying = 0;
        then();
      }
    };
    flying = requestAnimationFrame(step);
  }
  /** Fly into a board. */
  function fly(id) {
    if (!at.has(id)) return;
    const to = desk.view(id);
    glide(further(to, at.get(id)), () => open(id, to));
  }

  return {
    leave,
    fly,
    on: () => on,
    camera: () => cam,
    /** Whether zooming the open board out to this goes past it. */
    past: (scale) => {
      const all = ids();
      return (
        !on &&
        all.length > 1 &&
        all.includes(desk.current()) &&
        scale < leavesAt(desk.layout(desk.current()), ...size())
      );
    },
    enter,
    /** Look at the boards so. Near enough to one, they're on it: then this answers true. */
    see(next) {
      cancelAnimationFrame(flying);
      flying = 0;
      const was = cam,
        k = next.scale / was.scale;
      if (next.scale < LEAST && k < 1) return false;
      cam = { ...next };
      show();
      if (k <= 1) return false;
      // The point that stays still is the one they zoom at. The board there, or the nearest to it, is the one they mean.
      const px = (next.x - was.x * k) / (1 - k),
        py = (next.y - was.y * k) / (1 - k),
        x = (px - cam.x) / cam.scale,
        y = (py - cam.y) / cam.scale;
      const away = (t) => Math.hypot(Math.max(0, t.x - x, x - t.x - t.w), Math.max(0, t.y - y, y - t.y - t.h)),
        t = rows.tiles.reduce((a, b) => (away(b) < away(a) ? b : a));
      const own = nearer(cam, at.get(t.id));
      if (own.scale < 1.15 * leavesAt(desk.layout(t.id), ...size())) return false;
      open(t.id, own);
      return true;
    },
    whole() {
      glide(wholeOf(rows, ...size()));
    },
    /** Something may be different: another name, a card, a board that's gone. */
    fresh() {
      if (!on) return;
      if (!ids().includes(desk.current())) return leave();
      draw();
      show();
    },
    /** The board a press is on, or null. */
    at: (target) => (on && target.closest?.('.beside [data-board]')?.dataset.board) || null,
  };
}
