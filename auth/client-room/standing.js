// Where a board's cards stand in the room: around you, big enough to read, and joined ones side by side. It takes the board's own order from left to
// right, so that what you know from the board is where you look for it. Nothing here is saved, and the board keeps its own layout. No page and no
// 3D in here, only the places, so tests can run it.
//
// A place is { id, x, y, z, w, h }: metres, the middle of the card and its size. Straight ahead is +x, and every card faces you.
export const EYE = 1.6;
const PX = 0.0015, // metres in one of a card's pixels, where nothing stops it
  R = 1.75, // how far off they stand
  GAP = 0.05,
  ROW = 0.09, // between two columns
  TALL = 1.75, // the most a column takes
  MIDDLE = 1.57, // its middle
  WIDE = 1.15,
  HIGH = 1.45, // the most one card takes
  SMALL = 0.42, // and the least wide it is
  AROUND = 3.6; // how far round you they go, in radians, before they get smaller
const NOTES = new Set(['note', 'tasks']);

/** A card that's only its bar. */
export const isPutAway = (c) => c.h <= c.bar + 8 && c.bar > 0;

function sized(c, by) {
  let k = PX * by;
  k = Math.max(k, Math.min(SMALL * by, WIDE) / c.w);
  k = Math.min(k, WIDE / c.w, HIGH / c.h);
  return { c, w: c.w * k, h: c.h * k };
}
/** Units that stay together: what's in one stack, or else a card alone. Joined cards are near each other on a board, so its order keeps them side by side. */
function units(cards) {
  const by = new Map();
  for (const c of cards) {
    const k = c.in || c.id;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(c);
  }
  const mid = (all) => all.reduce((s, c) => s + c.x + c.w / 2, 0) / all.length,
    top = (all) => Math.min(...all.map((c) => c.y));
  return [...by.values()]
    .map((all) => ({ all, x: mid(all), y: top(all), stack: all.length > 1 }))
    .sort((a, b) => a.x - b.x || a.y - b.y);
}
/** Columns from left to right, each from top to bottom. */
function columns(cards, by) {
  const out = [];
  let col = null;
  for (const u of units(cards)) {
    if (u.stack) col = null;
    for (const c of u.all.toSorted((a, b) => a.x - b.x || a.y - b.y)) {
      const s = sized(c, by);
      if (!col || col.h + GAP + s.h > TALL) {
        col = { h: 0, w: 0, all: [] };
        out.push(col);
      }
      col.h += (col.all.length ? GAP : 0) + s.h;
      col.w = Math.max(col.w, s.w);
      col.all.push(s);
    }
    if (u.stack) col = null;
  }
  for (const k of out) k.all.sort((a, b) => a.c.y - b.c.y);
  return out;
}
const across = (cols) => cols.reduce((sum, k) => sum + k.w + ROW, -ROW);

/** The place for a card that comes later: past the last one on the right, so that nothing else moves. */
export function nextPlace(places, c) {
  const { w, h } = sized(c, 1),
    ends = places.map((p) => Math.atan2(p.z, p.x) + p.w / 2 / Math.hypot(p.x, p.z)),
    r = places.length ? Math.hypot(places[0].x, places[0].z) : R,
    a = (ends.length ? Math.max(...ends) + ROW / r : -w / 2 / r) + w / 2 / r;
  return { id: c.id, x: r * Math.cos(a), y: Math.max(MIDDLE, h / 2 + 0.3), z: r * Math.sin(a), w, h };
}
/** The shelf again, where it was, for the bars there are now. */
export function shelfAgain(was, away) {
  const now = shelved(away);
  return now && was ? Object.assign(now, { x: was.x, y: was.y, z: was.z }) : now;
}

export function standing(all) {
  const cards = all.filter((c) => !c.frame),
    away = cards.filter(isPutAway),
    open = cards.filter((c) => !isPutAway(c)),
    notes = open.filter((c) => NOTES.has(c.app)),
    work = open.filter((c) => !NOTES.has(c.app)),
    places = [];
  let by = 1,
    cols,
    side,
    r = R;
  for (;;) {
    cols = columns(work, by);
    side = columns(notes, by);
    const round = (Math.max(0, across(cols)) + Math.max(0, across(side)) + ROW * 2) / r;
    if (round <= AROUND || (by <= 0.72 && r >= 2.6)) break;
    if (by > 0.72) by -= 0.04;
    else r += 0.1;
  }
  const put = (k, a) => {
    let y = MIDDLE + k.h / 2;
    y = Math.max(y, k.h + 0.3);
    for (const { c, w, h } of k.all) {
      places.push({ id: c.id, x: r * Math.cos(a), y: y - h / 2, z: r * Math.sin(a), w, h });
      y -= h + GAP;
    }
  };
  // The work is straight ahead, with its middle in front of you, and the notes go on where it ends, to the right.
  const wide = Math.max(0, across(cols));
  let a = -(wide || Math.max(0, across(side))) / 2 / r;
  const shelf = shelved(away);
  if (shelf) {
    const at = a - (ROW * 1.6 + shelf.w / 2) / r;
    Object.assign(shelf, { x: r * Math.cos(at), y: MIDDLE, z: r * Math.sin(at) });
  }
  for (const k of [...cols, null, ...side]) {
    if (!k) {
      if (cols.length) a += ROW / r;
      continue;
    }
    put(k, a + k.w / 2 / r);
    a += (k.w + ROW) / r;
  }
  return { places, shelf };
}

// ---------- the shelf ----------
const BAR = 0.4,
  MOST = 12, // in one column
  HEAD = 0.075; // for its name
/** Cards that are only a bar are put away on one shelf, left of the rest. u, v: a bar's middle, from the shelf's. */
function shelved(away) {
  if (!away.length) return null;
  const all = away.toSorted((a, b) => a.x - b.x || a.y - b.y),
    n = Math.ceil(all.length / MOST),
    rows = Math.ceil(all.length / n),
    k = Math.min(BAR / Math.max(...all.map((c) => c.w)), 0.0026),
    step = Math.max(...all.map((c) => c.h)) * k + 0.018,
    w = n * BAR + (n - 1) * 0.02 + 0.05,
    h = rows * step + HEAD + 0.018;
  return {
    w,
    h,
    all: all.map((c, i) => ({
      id: c.id,
      u: (Math.floor(i / rows) - (n - 1) / 2) * (BAR + 0.02),
      v: h / 2 - HEAD - step * ((i % rows) + 0.5),
      w: c.w * k,
      h: c.h * k,
    })),
  };
}
