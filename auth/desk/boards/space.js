// Where cards go on a board. The page and the server (src/custom/made.js) both place cards, by the same rules.
export const GRID = 24; // world units; panes snap to it
export const FOLD_W = 240,
  FOLD_H = 48; // a collapsed card: only its bar
export const snap = (v) => Math.round(v / GRID) * GRID;
/** How high a card is while it shows only its essentials (collapsed: 'brief'), by its type. A type that isn't here goes from open straight to its bar:
 *  an app, a stack (which has a front), and what's no use this small. */
export const BRIEF_H = Object.fromEntries(
  [
    [96, 'slider button enter leave'],
    [120, 'osc volume timer mouse'],
    [144, 'thought range tone sample env mic loop route key arrival hook listen happen act'],
    [168, 'usage source send ask'],
    [
      192,
      'pd note camera screen media filter capture lights scope spectrum wave midi piano pads ai paint shot spot file item items tasks thoughts records ais invites system entry made',
    ],
  ].flatMap(([h, apps]) => apps.split(' ').map((app) => [app, h])),
);
/** Whether a card has essentials to show that are less than all of it. */
export const hasBrief = (p) => !p.empty && !p.frozen && !!BRIEF_H[p.app] && (p.w > FOLD_W || p.h > BRIEF_H[p.app]);
/** The room a pane takes on the board: its own size, or while it's collapsed, that of its essentials or its bar. */
export const roomOf = (p) =>
  p.collapsed === 'brief'
    ? { ...p, w: Math.min(p.w, Math.max(FOLD_W, sockets.get(p.id) || 0)), h: Math.min(p.h, BRIEF_H[p.app] || 192) }
    : p.collapsed
      ? { ...p, w: Math.min(p.w, Math.max(FOLD_W, sockets.get(p.id) || 0)), h: FOLD_H }
      : p;
/** How wide each card's sockets are, by the card's id: the page keeps this, so that a bar is never too narrow for them. */
export const sockets = new Map();

/** The free grid spot nearest a point, rings outward, so a new pane never lands on another. */
export function freeSpot(panes, cx, cy, W, H) {
  const clash = (x, y) =>
    panes
      .map(roomOf)
      .some((p) => x < p.x + p.w + GRID && x + W + GRID > p.x && y < p.y + p.h + GRID && y + H + GRID > p.y);
  const x0 = snap(cx - W / 2),
    y0 = snap(cy - H / 2),
    sx = W + GRID,
    sy = H + GRID;
  for (let ring = 0; ring < 12; ring++) {
    const spots = [];
    for (let i = -ring; i <= ring; i++)
      for (let j = -ring; j <= ring; j++) if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push([i, j]);
    // Same row first, then below, and to the right before the left: the board reads left to right.
    spots.sort(
      (a, b) =>
        Math.abs(a[1]) - Math.abs(b[1]) ||
        (a[1] < 0) - (b[1] < 0) ||
        (a[0] < 0) - (b[0] < 0) ||
        Math.abs(a[0]) - Math.abs(b[0]),
    );
    for (const [i, j] of spots) if (!clash(x0 + i * sx, y0 + j * sy)) return { x: x0 + i * sx, y: y0 + j * sy };
  }
  return { x: x0, y: y0 };
}
/** The view a phone counts by: its column hides the board, which has no size there, so it's as if a usual window showed it. */
export const PHONE_VIEW = { width: 1200, height: 800 };
/** The middle of the card that's nearest a point, or the point itself on an empty board: where a new card goes when nobody sees where that point is. */
export function byNearest(panes, x, y) {
  const middles = panes.map(roomOf).map((p) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 })),
    off = (m) => Math.hypot(m.x - x, m.y - y);
  return middles.length ? middles.reduce((a, m) => (off(m) < off(a) ? m : a)) : { x, y };
}
/** The free grid spot that's nearest a point of all, for a card that belongs right there, with room for cords round it. freeSpot keeps to rows instead. */
export function nearSpot(panes, cx, cy, W, H) {
  const gap = 2 * GRID,
    rooms = panes.map(roomOf),
    x0 = snap(cx - W / 2),
    y0 = snap(cy - H / 2);
  // The nearest is in the middle, or right against some card's side.
  const along = (start, at, size, mine) => [
    ...new Set([
      start,
      ...rooms.flatMap((r) => [
        Math.floor((r[at] - gap - mine) / GRID) * GRID,
        Math.ceil((r[at] + r[size] + gap) / GRID) * GRID,
      ]),
    ]),
  ];
  const ys = along(y0, 'y', 'h', H);
  let best = null;
  for (const x of along(x0, 'x', 'w', W))
    for (const y of ys) {
      const off = Math.hypot(x - x0, y - y0);
      if (best && off >= best.off) continue;
      if (!rooms.some((r) => x < r.x + r.w + gap && x + W + gap > r.x && y < r.y + r.h + gap && y + H + gap > r.y))
        best = { x, y, off };
    }
  return { x: best.x, y: best.y };
}
