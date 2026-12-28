// Camera over the desk's infinite board, taken from mor (src/app/camera.js, spec §4 Navigating). The camera is
// { x, y, scale }: x, y is the screen translation of the world layer and scale its zoom.
//
//   screen = world × scale + camera
//   world  = (screen − camera) / scale

export const MIN_SCALE = 0.05; // under 0.4 the cards are drawn as shapes (far.js)
export const READS = 0.4; // the least at which the cards themselves are sure to be drawn
export const LEAVES = 0.34; // zooming out from them, they stay down to this
export const MAX_SCALE = 1.5;

export const screenToWorld = (sx, sy, cam) => ({ x: (sx - cam.x) / cam.scale, y: (sy - cam.y) / cam.scale });
export const worldToScreen = (wx, wy, cam) => ({ x: wx * cam.scale + cam.x, y: wy * cam.scale + cam.y });
export const clampScale = (s) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
export const cameraTransform = (cam) => `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`;

const LINES = [1, 1.25, 1.6, 2, 2.5, 3]; // the widths desk.css has a rule for ([data-line]); the last is enough at LEAVES
/** How wide a card's thinnest lines are drawn on the board, so that zoomed out they still take a whole pixel of the page. In steps, so that zooming seldom changes any. */
export const lineAt = (scale) => LINES.find((w) => w * scale >= 1) || LINES.at(-1);

/** How wide a thin line in a card is (--hair in guide/card.css), so that none drops out however small the board is: at least a whole
 *  pixel of the screen, and one and a half where a CSS pixel is two of those. 1px, and more nearer the shapes. dots: the screen's
 *  pixels to a CSS one. Browsers cut a border down to whole ones of those before they make it smaller, so it's worked out in them;
 *  a hundredth over, or 1.5 could be cut to 1. */
export const hairAt = (scale, dots = 1) => {
  const n = Math.ceil(Math.max(1, 0.75 * dots) / Math.max(READS, scale) - 0.15);
  return n <= dots ? 1 : (n + 0.01) / dots;
};

/** How big a menu about something on the board is drawn: a little smaller as the board is zoomed out, and never too small to read. */
export const menuScale = (scale) => Math.min(1, 0.7 + 0.3 * Math.max(READS, scale));

const CROWDED = 9, // pixels between two dots of the board's grid: closer than this, only every second one is drawn
  THINS = 14; // and from here down to it, every second one fades
/** The board's dots seen through this camera, as styles for the stage. Zooming out, every second one has faded away by the time it goes, so the board never
 *  changes at once. Four layers of the same dot, twice as far apart as the dots: the ones that stay, and beside, under and across from them the ones that fade. */
export function dotsAt(cam, grid = 24) {
  let apart = grid * cam.scale;
  while (apart < CROWDED) apart *= 2;
  const left = Math.round(Math.min(1, (apart - CROWDED) / (THINS - CROWDED)) * 100),
    dot = (color) => `radial-gradient(circle, ${color} 1px, transparent 1.2px)`,
    fades = dot(left === 100 ? 'var(--dot)' : `color-mix(in srgb, var(--dot) ${left}%, transparent)`),
    // The dots are in the middle of the grid's squares, and those that stay are so at every zoom.
    x = cam.x + (grid * cam.scale) / 2 - apart,
    y = cam.y + (grid * cam.scale) / 2 - apart;
  return {
    backgroundImage: [dot('var(--dot)'), fades, fades, fades].join(', '),
    backgroundSize: `${2 * apart}px ${2 * apart}px`,
    backgroundPosition: [
      [x, y],
      [x + apart, y],
      [x, y + apart],
      [x + apart, y + apart],
    ]
      .map((at) => at.map((n) => `${n}px`).join(' '))
      .join(', '),
  };
}

/** Zoom by factor about a screen point, keeping the world point under it still (mor: zoom toward the cursor). */
export function zoomAt(cam, factor, sx, sy) {
  const scale = clampScale(cam.scale * factor);
  const w = screenToWorld(sx, sy, cam);
  return { scale, x: sx - w.x * scale, y: sy - w.y * scale };
}

/** The camera once two fingers have gone from one hold to another, each { x, y, spread }: what was between them still is. */
export function pinched(cam, from, to) {
  const z = zoomAt(cam, to.spread / from.spread, from.x, from.y);
  return { ...z, x: z.x + to.x - from.x, y: z.y + to.y - from.y };
}

/** A camera that fits the rectangles into a view of width × height, with a margin, at most 100%, and no smaller than least: READS when the cards themselves are to be seen. */
export function fit(rects, width, height, margin = 48, least = MIN_SCALE) {
  if (!rects.length) return { x: 0, y: 0, scale: 1 };
  const x0 = Math.min(...rects.map((r) => r.x)),
    y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w)),
    y1 = Math.max(...rects.map((r) => r.y + r.h));
  const scale = Math.max(least, Math.min(1, (width - 2 * margin) / (x1 - x0), (height - 2 * margin) / (y1 - y0)));
  return { scale, x: (width - (x1 - x0) * scale) / 2 - x0 * scale, y: (height - (y1 - y0) * scale) / 2 - y0 * scale };
}

/** The camera for a board just installed. All of it when that's near enough to read, or else its first card, the one nearest the top left corner, clear of
 *  the buttons there and of the keys a touch screen has at the left, with the cards beside it going out of view: a board shown whole and small is only shapes, and what its maker wrote to start with can't be read. */
export function firstLook(rects, width, height, near = 0.7) {
  const all = fit(rects, width, height);
  if (!rects.length || all.scale >= near) return all;
  const x0 = Math.min(...rects.map((r) => r.x)),
    y0 = Math.min(...rects.map((r) => r.y)),
    far = (r) => r.x - x0 + r.y - y0;
  const one = rects.reduce((a, r) => (far(r) < far(a) ? r : a)),
    at = 96,
    rest = 48;
  const scale = Math.max(READS, Math.min(near, (width - at - rest) / one.w, (height - at - rest) / one.h));
  return { scale, x: at - one.x * scale, y: at - one.y * scale };
}

const round = (boxes) => {
  const x0 = Math.min(...boxes.map((b) => b.x)),
    y0 = Math.min(...boxes.map((b) => b.y)),
    x1 = Math.max(...boxes.map((b) => b.x + b.w)),
    y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x0, y0, x1, y1, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
};
/** The camera with these boxes in the middle of a view of width × height, at this scale. */
export const centred = (boxes, scale, { width, height }) => {
  const { x, y } = round(boxes);
  return { scale, x: width / 2 - x * scale, y: height / 2 - y * scale };
};
/** The camera with one box in the middle and as many of the others round it as can be read: no closer than most, and no further off than reads, unless the box itself needs it. */
export function among(box, others, view, { margin = 32, reads = 0.75, most = 1.1 } = {}) {
  const { x, y } = round([box]),
    all = round([box, ...others]),
    near = (dx, dy) => Math.min((view.width / 2 - margin) / dx, (view.height / 2 - margin) / dy),
    both = near(Math.max(x - all.x0, all.x1 - x), Math.max(y - all.y0, all.y1 - y));
  return centred([box], clampScale(Math.min(most, near(box.w / 2, box.h / 2), Math.max(reads, both))), view);
}
