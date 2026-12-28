// What's in view of the board, for an agent that asks (board_view; the server's part is src/boards/view.js). It's measured from the page as it
// stands: where each card is on the screen, how much of it shows, and what lies over it. Nothing written on a card is in it.
// The server hears it when an agent asks, and as they turn to another window, never while they move about.
import { api } from '../shared/api.js';

const POINTS = [0.1, 0.3, 0.5, 0.7, 0.9],
  MOST = 400;
const cut = (a, b) => {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
    h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y),
  };
};
/** How much of a box shows in a frame, in percent: at least 1 when any of it does, and 100 only when all does. */
export function shown(box, frame) {
  const c = cut(box, frame),
    all = box.w * box.h,
    p = all ? (c.w * c.h * 100) / all : 0;
  return p <= 0 ? 0 : p >= 99.5 ? 100 : Math.max(1, Math.min(99, Math.round(p)));
}
/** Which way a box out of the frame lies: "left", "above-right"… */
export const sideOf = (box, f) =>
  [
    box.y + box.h <= f.y ? 'above' : box.y >= f.y + f.h ? 'below' : '',
    box.x + box.w <= f.x ? 'left' : box.x >= f.x + f.w ? 'right' : '',
  ]
    .filter(Boolean)
    .join('-');
/** What lies over the part of a box that shows. top(x, y): the id of what's on top at a point, or null for nothing. mine: ids that don't count as over it. */
export function covered(box, frame, mine, top) {
  const c = cut(box, frame),
    under = new Set();
  let hits = 0;
  for (const fx of POINTS)
    for (const fy of POINTS) {
      const on = top(c.x + c.w * fx, c.y + c.h * fy);
      if (on !== null && !mine.has(on)) {
        hits++;
        if (on) under.add(on);
      }
    }
  return { behind: Math.round((hits * 100) / POINTS.length ** 2), under: [...under] };
}

/**
 * desk: on() (whether they let AIs see it), board() (the id of the board whose cards are laid out), cards() ([{ id, own (its id on that board), node, fold, frame (an open
 * stack's frame), in (the closed stack it's in), front (it shows on that one) }]), behind() (the ids of the boards that run in the background), own(id), area() (where the board is on the page), level() ('cards', 'shapes', 'groups' or 'boards'), camera(), filled() (an id or null), phone().
 */
export function makeView(desk) {
  const rect = (n) => {
    const r = n.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  /** The card on top at a point, '' for a part of Hetu itself, or null for the board or a cord. */
  const top = (x, y) => {
    for (const n of document.elementsFromPoint(x, y)) {
      const pane = n.closest('.pane');
      if (pane) return pane.dataset.id;
      if (!n.closest('.stage, .deck') && n !== document.body && n !== document.documentElement)
        return n.contains(desk.stage()) ? null : '';
    }
    return null;
  };
  function look() {
    const phone = desk.phone(),
      level = phone ? 'cards' : desk.level(),
      cam = desk.camera(),
      a = desk.area(),
      area = cut({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: 0, y: 0, w: innerWidth, h: innerHeight });
    const over = !!document.querySelector('dialog[open]'),
      whole = level === 'boards' ? [] : desk.cards();
    const cards = whole.slice(0, MOST).map((c) => {
      const said = { id: c.own, fold: c.fold, ...(c.in ? { in: desk.own(c.in), front: c.front } : {}) };
      if (!c.node || (c.in && !c.front)) return { ...said, seen: 0 };
      const at = rect(c.node),
        seen = shown(at, area);
      if (!seen) return { ...said, seen, side: sideOf(at, area) };
      // Under one of Hetu's windows, or far out, the page can't be asked what's on top.
      const { behind, under } =
        over || level !== 'cards' || c.frame
          ? { behind: 0, under: [] }
          : covered(at, area, new Set([c.id, ...(c.in ? [c.in] : []), ...(c.holds || [])]), top);
      return { ...said, seen, at, ...(behind ? { behind, under: under.map(desk.own) } : {}) };
    });
    const f = desk.filled();
    return {
      board: desk.board(),
      level,
      zoom: phone ? 100 : cam.scale * 100,
      shows: phone
        ? null
        : {
            x: (area.x - a.x - cam.x) / cam.scale,
            y: (area.y - a.y - cam.y) / cam.scale,
            w: area.w / cam.scale,
            h: area.h / cam.scale,
          },
      fills: f ? desk.own(f) : null,
      window: over,
      behind: desk.behind(),
      cards,
      page: {
        width: innerWidth,
        height: innerHeight,
        ratio: devicePixelRatio,
        phone,
        touch: matchMedia('(pointer: coarse)').matches,
        dark:
          getComputedStyle(document.documentElement).colorScheme === 'dark' ||
          (getComputedStyle(document.documentElement).colorScheme !== 'light' &&
            matchMedia('(prefers-color-scheme: dark)').matches),
        browser: navigator.userAgent,
        version: /\/v\/([0-9a-f]+)\//.exec(import.meta.url)?.[1] || '',
      },
    };
  }
  let last = 0;
  function tell(left) {
    if (!desk.on() || (left && performance.now() - last < 1000)) return; // a window left and put away says it once
    last = performance.now();
    let body;
    try {
      body = JSON.stringify(look());
    } catch (e) {
      return console.error(e);
    }
    api('/desk/api/view', {
      method: 'POST',
      keepalive: body.length < 60_000,
      headers: { 'content-type': 'application/json' },
      body,
    }).catch(() => {});
  }
  // Not when they only pressed into a card with a page of its own.
  window.addEventListener('blur', () =>
    setTimeout(() => {
      if (!document.hasFocus()) tell(true);
    }, 0),
  );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) tell(true);
  });
  return {
    /** With every look for changes. asked: an agent wants to know. */ heard(asked) {
      if (asked) tell(false);
    },
    look,
  };
}
