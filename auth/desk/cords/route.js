// The way a cord takes over the board: straight runs along the grid with round corners, going around the cards.
// A cord leaves its outlet downwards and arrives at its inlet from above, or from the left at the socket of a control on
// its card's side (side: true on that end). No page in here, so tests can run it.

const GRID = 24,
  LANE = GRID / 2; // lanes run on the grid, and halfway between where two cards leave only one gap
const TURN = 40; // what a corner costs, in lengths: fewer corners win over a slightly shorter way
const HALF_LANE = 1.15,
  HUG = 6,
  THROUGH = 30,
  SHARED = 4,
  JOINED = 0.5; // how much longer a run counts when it isn't ideal
const RADIUS = 12,
  LEAST = 3; // the innermost corner of a bundle, and how tight it may get before the others give way
const PLUG = 10; // how far a port stands out from its card: a cord turns only once it's clear of it
// Cords side by side are as close as the lines of a flat cable, and turn as one, with ROOM of board between any two. A cord says how thick
// it is (wide). One that doesn't, as on a small map, takes this much to either side and is drawn as THIN. At a port they're as far apart as on the way.
const HALF = { single: 2.5, live: 3.5 },
  half = (live) => (live ? HALF.live : HALF.single),
  ROOM = 2,
  THIN = 2.25;
/** From one cord to the next at a port. live: it takes what streams. */
export const portGap = (live = false) => 2 * half(live);
/** How wide the bumps of a port are, given where its cords plug in: 4px, and less where they're close together, so none touch. */
export const bumpWidth = (at) => {
  const all = [...at].sort((a, b) => a - b);
  return Math.max(1.25, Math.min(4, ...all.slice(1).map((x, i) => x - all[i] - 1)));
};
const PORT_SPREAD = 90,
  ASIDE = 8;
const NEST = portGap(true) + 1; // corners no further apart than this may belong to one bundle
const STEP = 60; // a sideways step shorter than this, between two runs that go on the same way, looks like a slip
// Cords that share a gap between cards: how far they keep from the cards, how much board is left between two of them, and how far
// from a card one runs that has just come out of its port or is about to go in, giving way in this order as it gets narrower. That last
// one leaves room for a corner as round as the others (PLUG and RADIUS), on the grid's first line. Only the board between cords gives way: a cord is as thick as ever.
const SQUEEZE = [
  [12, Infinity, GRID],
  [12, Infinity, 12],
  [8, Infinity, 8],
  ...[
    [4, 1.75],
    [4, 1.5],
    [4, 1.25],
    [4, 1],
    [3, 0.75],
    [2, 0.5],
  ].map(([card, cord]) => [card, cord, card]),
];

/** The room a port gets for this many cords, and how wide it is at most, unless one is pushed aside: each cord's bump (4px) has room to the next, and 5px to the port's end. */
export const portWidth = (cords, live = false) => Math.max(22, Math.min(portGap(live) * (cords - 1), PORT_SPREAD) + 14);
// How wide each character of a socket's word is (its style in desk.css: 600, 0.66rem). Worked out, not measured, so that a page and the server agree.
const SLIM = /[iljtfrI.,:;'’|!()\- ]/,
  BROAD = /[mwMW@%]/,
  TALL = /[A-Z0-9&+#?…]/,
  FULL = /[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uff60]|[\u{1f000}-\u{3ffff}]/u;
/** The width of a socket with a word beside its mark. */
export const wordWidth = (word) =>
  word
    ? Math.ceil(
        [...word].reduce(
          (w, c) => w + (FULL.test(c) ? 11 : SLIM.test(c) ? 4 : BROAD.test(c) ? 9.6 : TALL.test(c) ? 7.4 : 6.5),
          27,
        ),
      )
    : 0;
/**
 * Where a card's ports go with words in them: as many as fit in the card's room, first those with a cord, then from the left. The others show their
 * mark alone, so a card never has to grow for a word. Like portSlots, and widths: each one's word's, 0 for one that has none.
 */
export function wordSlots(counts, live, words, room) {
  const widths = counts.map(() => 0);
  let best = portSlots(counts, live);
  for (const i of [...counts.keys()].sort((a, b) => !counts[a] - !counts[b] || a - b)) {
    if (!words[i]) continue;
    widths[i] = words[i];
    const tried = portSlots(counts, live, widths);
    if (tried.width <= room) best = tried;
    else widths[i] = 0;
  }
  return { ...best, widths };
}
/**
 * The same for a card whose ports without a cord are out of sight (play mode): those in use close up to the left. The others keep the
 * middles they had (at), so they're there when they show again, and no room for a name.
 */
export function closedSlots(counts, live, at, widths = []) {
  const used = counts.map((_, i) => i).filter((i) => counts[i]),
    slots = portSlots(
      used.map((i) => counts[i]),
      used.map((i) => live[i]),
      used.map((i) => widths[i]),
    ),
    out = { at: [...at], ends: [] };
  let end = 0;
  counts.forEach((n, i) => {
    if (n) {
      const k = used.indexOf(i);
      out.at[i] = slots.at[k];
      end = slots.ends[k];
    }
    out.ends.push(end);
  });
  return out;
}
/**
 * Where the ports along one edge of a card go, given how many cords each has, and which take what streams (live). at: their middles from the card's left, all on
 * the grid, 48px apart unless wide ports need more. ends: where each one's room ends, for its name. width: what the card needs.
 * widths: at least this wide, for a word (wordSlots). Those lie closer together, on the lanes, which are half as far apart as the grid's lines.
 */
export function portSlots(counts, live = [], widths = []) {
  const half = counts.map((n, i) => Math.max(portWidth(n, live[i]), widths[i] || 0) / 2),
    up = (v, to = GRID) => Math.max(1, Math.ceil(v / to)) * to,
    at = [];
  const ring = (i) => (live[i] ? 3 : 0),
    edge = (i) => (widths[i] ? up(half[i] + 8, LANE) : up(half[i] + 2));
  for (const [i, h] of half.entries())
    at.push(
      !i
        ? edge(0)
        : at[i - 1] +
            (widths[i] || widths[i - 1]
              ? up(half[i - 1] + h + 10 + ring(i) + ring(i - 1), LANE)
              : Math.max(2 * GRID, up(half[i - 1] + h + 13))),
    );
  const width = at.length ? at.at(-1) + edge(at.length - 1) : GRID;
  return { at, ends: at.map((x, i) => (i + 1 < at.length ? (x + at[i + 1]) / 2 : width)), width };
}
// How far from a card's edge the pointer is at its sockets: over the edge, away from it, and past the first and last socket.
// Once it is, it may go a little further before it isn't, so that the names don't flicker, and across the names themselves.
const COMING = { over: 12, away: 20, past: 8 },
  STAYING = { over: 18, away: 40, past: 24 };
/**
 * Which rows of names have room, when every card shows its own at once: one that would lie on another card, or on a row before
 * it, doesn't. rows: [{ x, y, w, h, of }], of: the box of the card it's on. Answers a true or false for each.
 */
export function withRoom(rows, boxes) {
  const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
    there = [];
  return rows.map((r) => {
    const free = !boxes.some((b) => b !== r.of && meet(r, b)) && !there.some((q) => meet(r, q));
    if (free) there.push(r);
    return free;
  });
}
/**
 * Whose sockets the pointer is at: 'in' along the top of a card, 'out' along its bottom, or null. rooms: how far the sockets
 * reach from the card's left on each side, 0 without any. was: what it was at a moment ago.
 */
export function socketsAt({ x, y, w, h }, rooms, at, was = null) {
  const off = (side) => {
    const m = side === was ? STAYING : COMING,
      away = side === 'in' ? y - at.y : at.y - (y + h);
    return rooms[side] &&
      away <= m.away &&
      away >= -m.over &&
      at.x >= x - m.past &&
      at.x <= x + Math.min(rooms[side], w) + m.past
      ? Math.abs(away)
      : Infinity;
  };
  const a = off('in'),
    b = off('out');
  return a === Infinity && b === Infinity ? null : a <= b ? 'in' : 'out';
}

/**
 * The order cords are laid and drawn in, by where they lie: the highest outlet first, then the leftmost, then the same for their inlets.
 * So a board looks the same whichever cord was plugged in first.
 */
export const byPlace = (c, d) => c.a.y - d.a.y || c.a.x - d.a.x || c.b.y - d.b.y || c.b.x - d.b.x;
/** Where a cord is just before its inlet: above it, or left of one on a card's side. */
const before = (b) => (b.side ? { x: b.x - LANE, y: b.y } : { x: b.x, y: b.y - LANE });
const after = (a) => (a.side ? { x: a.x + LANE, y: a.y } : { x: a.x, y: a.y + LANE });
const sorted = (list) => [...new Set(list)].sort((a, b) => a - b);

/** A smallest-first queue. */
function heap() {
  const h = [];
  return {
    get size() {
      return h.length;
    },
    push(cost, v) {
      let i = h.length;
      h.push([cost, v]);
      while (i) {
        const up = (i - 1) >> 1;
        if (h[up][0] <= cost) break;
        h[i] = h[up];
        i = up;
      }
      h[i] = [cost, v];
    },
    pop() {
      const top = h[0],
        last = h.pop();
      if (h.length) {
        let i = 0;
        for (;;) {
          let k = 2 * i + 1;
          if (k >= h.length) break;
          if (k + 1 < h.length && h[k + 1][0] < h[k][0]) k++;
          if (h[k][0] >= last[0]) break;
          h[i] = h[k];
          i = k;
        }
        h[i] = last;
      }
      return top[1];
    },
  };
}

/**
 * Routes for all cords at once. cards: [{ x, y, w, h }]. cords: [{ from, to, a, b, live }], where a is the outlet's point on
 * its card's bottom edge and b the inlet's on its card's top edge, or with side the outer end of a socket on its card's right (a) or left (b). Answers each cord's corner points, ends included.
 * Cords that share an end may run side by side, a little apart; others keep to their own lanes where there's room. Cards are never a
 * wall, only very long to cross, so there is always a way, even between cards lying on each other.
 * Which cord comes first in the list makes no difference (byPlace).
 * joined: for a map so small that cords side by side would run into one. Those that share an end then lie on each other as far as they
 * go the same way, one line that branches.
 */
export function routes(cards, cords, joined = false) {
  const order = cords.map((_, i) => i).sort((i, j) => byPlace(cords[i], cords[j])),
    ways = lay(
      cards,
      order.map((i) => cords[i]),
      joined,
    ),
    found = [];
  order.forEach((i, n) => {
    found[i] = ways[n];
  });
  return found;
}
/** The routes of cords that are in their order: the first ones choose their lanes first. */
function lay(cards, cords, joined) {
  const xs = sorted([
    ...cards.flatMap((c) => [c.x - GRID, c.x - LANE, c.x + c.w + LANE, c.x + c.w + GRID]),
    ...cords.flatMap((c) => [after(c.a).x, before(c.b).x]),
  ]);
  const ys = sorted([
    ...cards.flatMap((c) => [c.y - GRID, c.y - LANE, c.y + c.h + LANE, c.y + c.h + GRID]),
    ...cords.flatMap((c) => [after(c.a).y, before(c.b).y]),
  ]);
  const W = xs.length,
    H = ys.length,
    weights = new Map(),
    used = [];
  const xi = new Map(xs.map((v, i) => [v, i])),
    yi = new Map(ys.map((v, i) => [v, i]));

  /** How long a stretch counts for each unit: from (i, j) to the next lane right (side 1) or down (side 0). */
  function weight(i, j, side) {
    const key = (j * W + i) * 2 + side;
    let w = weights.get(key);
    if (w !== undefined) return w;
    const x0 = xs[i],
      y0 = ys[j],
      x1 = side ? xs[i + 1] : x0,
      y1 = side ? y0 : ys[j + 1];
    w = (side ? y0 : x0) % GRID ? HALF_LANE : 1;
    for (const c of cards) {
      const over = (m) => x1 > c.x - m && x0 < c.x + c.w + m && y1 > c.y - m && y0 < c.y + c.h + m;
      if (over(0)) {
        w = THROUGH;
        break;
      }
      if (over(LANE - 1)) w = HUG;
    }
    weights.set(key, w);
    return w;
  }

  function route(cord) {
    const { a, b } = cord,
      off = after(a),
      si = xi.get(off.x),
      sj = yi.get(off.y),
      to = before(b),
      ti = xi.get(to.x),
      tj = yi.get(to.y);
    const taken = new Set(),
      ours = new Set();
    for (const u of used) {
      const set = u.from !== cord.from && u.to !== cord.to ? taken : joined ? ours : null;
      if (set) for (const k of u.keys) set.add(k);
    }
    const best = new Map(),
      back = new Map(),
      next = heap();
    const start = (sj * W + si) * 2 + (a.side ? 1 : 0),
      goal = (tj * W + ti) * 2 + (b.side ? 1 : 0); // an end at the top or bottom of a card runs up and down (side 0)
    best.set(start, 0);
    next.push(0, start);
    const done = new Set();
    while (next.size) {
      const at = next.pop();
      if (at === goal) break;
      if (done.has(at)) continue;
      done.add(at);
      const side = at & 1,
        cell = at >> 1,
        i = cell % W,
        j = (cell - i) / W,
        cost = best.get(at);
      const go = (on, c) => {
        if (c >= (best.get(on) ?? Infinity)) return;
        best.set(on, c);
        back.set(on, at);
        const cc = on >> 1,
          ci = cc % W;
        next.push(c + Math.abs(xs[ci] - to.x) + Math.abs(ys[(cc - ci) / W] - ys[tj]), on);
      };
      go(at ^ 1, cost + TURN);
      for (const d of [-1, 1]) {
        const ni = side ? i + d : i,
          nj = side ? j : j + d;
        if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const li = Math.min(i, ni),
          lj = Math.min(j, nj),
          len = side ? Math.abs(xs[ni] - xs[i]) : Math.abs(ys[nj] - ys[j]);
        let w = weight(li, lj, side);
        const key = (lj * W + li) * 2 + side;
        if (taken.has(key)) w *= SHARED;
        else if (ours.has(key)) w *= JOINED;
        // Between equal ways, cross over close to the inlet: cords going to one card then join just above it.
        go((nj * W + ni) * 2 + side, cost + len * w + (side ? len * Math.abs(ys[j] - ys[tj]) * 1e-5 : 0));
      }
    }
    const cells = [];
    for (let at = goal; at !== undefined; at = back.get(at)) cells.unshift(at);
    const keys = [],
      points = [a]; // every lane crossing on the way, not only the corners
    cells.forEach((at, n) => {
      const cell = at >> 1,
        i = cell % W,
        j = (cell - i) / W;
      points.push({ x: xs[i], y: ys[j] });
      if (n && cells[n - 1] >> 1 !== cell) keys.push(Math.min(cells[n - 1] >> 1, cell) * 2 + (at & 1));
    });
    used.push({ from: cord.from, to: cord.to, keys });
    return [...points, b].filter((p, n, all) => !n || p.x !== all[n - 1].x || p.y !== all[n - 1].y);
  }
  const found = cords.map(route);
  if (joined) return found.map(plain);
  const wides = cords.map((c) => c.wide ?? THIN),
    halves = cords.map((c) => (c.wide ? (c.wide + ROOM) / 2 : half(c.live))),
    laid = straighten(homeward(spread(found, cards, halves, wides), cords), cards, halves);
  // Each other way of sharing out the room is only taken when no room is lost by it, as may happen in a great crowd.
  const sum = (near) => near.reduce((n, v, m) => n + Math.min(v, 1) * 2 * halves[m], 0);
  const shared = evenly(laid, cards, halves, wides),
    a = nearest(laid, halves),
    b = nearest(shared, halves),
    won = sum(b) >= sum(a) - 0.1,
    ways = won ? shared : laid,
    near = won ? b : a;
  // Then they close up. Where a gap between cards brings cords closer together, they stay that close all the way. Else a bundle would come apart after it.
  const close = halves.map((h, m) => Math.max((wides[m] + SQUEEZE.at(-1)[1]) / 2, h * snug(near[m], 1, 0.02)));
  const akin = (m, k) => cords[m].from === cords[k].from || cords[m].to === cords[k].to;
  const bundled = evenly(plugged(ways, cords, close), cards, close, wides, (m, k) =>
    Math.max(halves[m] + halves[k], akin(m, k) ? LANE : 0),
  );
  return sum(nearest(bundled, halves)) >= sum(near) * 0.95 ? bundled : ways;
}

const boxOf = (w) => ({
  x0: Math.min(...w.map((p) => p.x)),
  x1: Math.max(...w.map((p) => p.x)),
  y0: Math.min(...w.map((p) => p.y)),
  y1: Math.max(...w.map((p) => p.y)),
});
/** A way's straight runs: along which line, from where to where, and whether it's the first or the last. */
const runsOf = (w) =>
  w.slice(1).map((q, i) => {
    const p = w[i],
      up = Math.abs(p.x - q.x) < 0.01,
      a = up ? p.y : p.x,
      b = up ? q.y : q.x;
    return { up, line: up ? p.x : p.y, lo: Math.min(a, b), hi: Math.max(a, b), end: !i || i + 2 === w.length };
  });
/** How close each way comes to any other that runs beside it, or Infinity: as a part of the room both want (halves), 1 for all of it. Two that lie on each other (closer than least), as may happen while a card moves, don't count. */
function nearest(ways, halves, least = 1.5) {
  const boxes = ways.map(boxOf),
    near = ways.map(() => Infinity),
    off = (a, b) => a.x0 > b.x1 + 8 || b.x0 > a.x1 + 8 || a.y0 > b.y1 + 8 || b.y0 > a.y1 + 8;
  const runs = ways.map(runsOf);
  for (let k = 0; k < ways.length; k++)
    for (let n = k + 1; n < ways.length; n++) {
      if (off(boxes[k], boxes[n])) continue;
      for (const r of runs[k])
        for (const q of runs[n]) {
          if (r.up !== q.up) continue;
          const by = Math.abs(r.line - q.line),
            d = by / (halves[k] + halves[n]);
          if (by < least || (d >= near[k] && d >= near[n]) || Math.min(r.hi, q.hi) - Math.max(r.lo, q.lo) <= 2)
            continue;
          if (d < near[k]) near[k] = d;
          if (d < near[n]) near[n] = d;
        }
    }
  return near;
}

/**
 * Take the small sideways steps out of the ways, so a cord keeps one line along a straight run. The two runs the step joins move
 * onto one line, wherever that leaves the cord best clear of the others. A step stays where there's no such line: where the
 * cord would come too close to a card or the others, or cross them more than a step is worth.
 */
function straighten(all, cards, halves) {
  const ways = all.map(plain);
  const lies = (p, q) => (Math.abs(p.x - q.x) < 0.01 ? 'x' : 'y'),
    runs = ways.map(runsOf);
  const on = (p, q) => (lies(p, q) === 'x' ? q.y - p.y : q.x - p.x); // how far down it goes, or to the right
  /** How much way m, if it ran like this, is in the way: of cards, of the other cords, and with steps of its own. It stops counting at most. */
  function cost(m, w, most = Infinity) {
    let n = 2 * slips(w).length + (on(w[0], w[1]) < PLUG || on(w.at(-2), w.at(-1)) < PLUG ? 1000 : 0); // down out of a port and down into one, or to the right at one on a card's side
    for (const { up, line, lo, hi, end } of runsOf(w)) {
      for (const c of cards) {
        const near = up ? c.x : c.y,
          far = up ? c.x + c.w : c.y + c.h,
          off = Math.max(near - line, line - far);
        if (off >= 8) continue;
        const both = Math.min(hi, up ? c.y + c.h : c.x + c.w) - Math.max(lo, up ? c.y : c.x);
        if (both > 0.01) n += off < (end ? 0 : 3) ? 1e5 + 10 * both : ((8 - off) * both) / 300;
      }
      if (n >= most) return n;
      for (let k = 0; k < ways.length; k++) {
        if (k === m) continue;
        const gap = halves[m] + halves[k];
        for (const r of runs[k]) {
          if (r.up !== up) {
            if (line > r.lo && line < r.hi && r.line > lo && r.line < hi) n += 1;
            continue;
          }
          const off = Math.abs(line - r.line);
          if (off >= gap) continue;
          const both = Math.min(hi, r.hi) - Math.max(lo, r.lo);
          if (both > 1) n += ((gap - off) * both) / 300 + (off < 2.5 ? 200 : 0);
        }
      }
    }
    return n;
  }
  for (let round = 0; round < 2; round++)
    ways.forEach((_, m) => {
      // twice: one that moved may have made room for another
      for (let go = 0; go < 8; go++) {
        const w = ways[m],
          now = slips(w).length ? cost(m, w) : 0;
        let best = null,
          least = now - 0.01;
        // Or the step goes along with the run before it or after it, when what lies between those two is left out instead.
        const steps = now
          ? new Set(slips(w).flatMap((i) => [i, i - 1, i + 1].filter((k) => k === i || zigzag(w, k))))
          : [];
        for (const i of steps) {
          const v = lies(w[i], w[i + 1]) === 'x' ? 'y' : 'x',
            a = w[i][v],
            b = w[i + 1][v],
            first = i === 1,
            last = i + 3 === w.length;
          if (first && last) continue; // from port to port: it has to step
          const lines = first
            ? [a]
            : last
              ? [b]
              : [a, b, ...Array.from({ length: 17 }, (_, k) => (a + b) / 2 + (k - 8) * 3)];
          for (const at of lines) {
            const next = plain(
                w
                  .map((p, k) => (k >= i - 1 && k <= i + 2 ? { ...p, [v]: at } : p))
                  .filter((_, k) => k !== i && k !== i + 1),
              ),
              n = cost(m, next, least);
            if (n < least) {
              least = n;
              best = next;
            }
          }
        }
        if (!best) break;
        ways[m] = best;
        runs[m] = runsOf(best);
      }
    });
  return ways;
}
/**
 * Share out the room once more between the ways as they are now: one that lost a step may have ended up in a crowd.
 * reach(m, k): how far apart two cords may be to still close up first, in the order they're in.
 */
function evenly(ways, cards, halves, wides, reach = null) {
  const runs = ways.map((w, m) => {
    const list = runsOf(w).map((r) => ({ ...r, m, shift: 0, wish: 0 }));
    list.forEach((r, i) => {
      r.before = list[i - 1];
      r.after = list[i + 1];
    });
    return list;
  });
  if (reach)
    for (const up of [false, true])
      closeUp(
        runs.flat().filter((r) => r.up === up),
        halves,
        reach,
      );
  for (const up of [false, true, false, true])
    makeRoom(
      runs.flat().filter((r) => r.up === up),
      cards,
      ways,
      halves,
      wides,
    );
  const on = (r) => r.line + r.shift;
  return ways.map((w, m) =>
    w.map((p, i) => {
      const o = runs[m][i - 1],
        r = runs[m][i],
        v = [o, r].find((x) => x?.up),
        h = [o, r].find((x) => x && !x.up);
      return { x: v ? on(v) : p.x, y: h ? on(h) : p.y };
    }),
  );
}
/** As far apart as they are, but no more than they need. makeRoom leaves them a hair closer at times: that counts as all of it. */
const snug = (have, need, hair = 0.1) => (have > need - hair ? need : have);
/** The ways with the cords of each port as close there as halves says, so a bundle runs right into its port. One that goes straight from port to port stays, and the others come to it. */
function plugged(ways, cords, halves) {
  const out = ways.map((w) => w.map((p) => ({ ...p })));
  for (const end of ['a', 'b'])
    for (const group of portsOf(cords, end)) {
      if (group.length < 2) continue;
      const v = cords[group[0]][end].side ? 'y' : 'x',
        tip = (m) => (end === 'a' ? ways[m][0] : ways[m].at(-1))[v];
      group.sort((m, o) => tip(m) - tip(o));
      let at = 0;
      const to = group.map(
          (m, i) => (at += i ? snug(tip(m) - tip(group[i - 1]), halves[m] + halves[group[i - 1]]) : 0),
        ),
        still = group.flatMap((m, i) => (ways[m].length < 3 ? [i] : []));
      const middle = (tip(group[0]) + tip(group.at(-1)) - at) / 2;
      group.forEach((m, i) => {
        const by = still.length ? still.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a)) : -1,
          x = by < 0 ? middle + to[i] : tip(group[by]) + to[i] - to[by];
        if (ways[m].length > 2) for (const p of end === 'a' ? out[m].slice(0, 2) : out[m].slice(-2)) p[v] = x;
      });
    }
  return out;
}
/** Which cords plug in at the same port, at this end of theirs. */
function portsOf(cords, end) {
  const ports = new Map();
  cords.forEach((c, m) => {
    const k = `${c[end].x},${c[end].y}`;
    if (!ports.has(k)) ports.set(k, []);
    ports.get(k).push(m);
  });
  return [...ports.values()];
}
/** Bring runs side by side as close as halves says, around their middle. One at a port stays, and the others come to it. */
function closeUp(list, halves, reach) {
  list.sort((r, q) => r.line - q.line || r.m - q.m);
  const left = new Set(list);
  while (left.size) {
    const [first] = left,
      side = [first];
    left.delete(first);
    for (let i = 0; i < side.length; i++)
      for (const q of left) {
        const r = side[i];
        if (q.m !== r.m && r.lo < q.hi && q.lo < r.hi && Math.abs(q.line - r.line) <= reach(r.m, q.m) + 0.5) {
          side.push(q);
          left.delete(q);
        }
      }
    const set = side.filter((r) => !r.before || !r.after);
    if (side.length < 2 || set.length > 1) continue;
    side.sort((r, q) => r.line - q.line || r.m - q.m);
    let at = 0;
    const to = side.map((r, i) => (at += i ? snug(r.line - side[i - 1].line, halves[r.m] + halves[side[i - 1].m]) : 0));
    const by = set.length ? set[0].line - to[side.indexOf(set[0])] : (side[0].line + side.at(-1).line - at) / 2;
    side.forEach((r, i) => {
      r.wish = to[i] + by - r.line;
    });
  }
}
/** A way without the corners where it doesn't turn. */
function plain(w) {
  const same = (a, b) => Math.abs(a - b) < 0.01,
    out = [];
  for (const p of w) {
    if (out.length && same(out.at(-1).x, p.x) && same(out.at(-1).y, p.y)) continue;
    const [o, q] = out.slice(-2);
    if (q && ((same(o.x, q.x) && same(q.x, p.x)) || (same(o.y, q.y) && same(q.y, p.y)))) out.pop();
    out.push(p);
  }
  return out.length > 1 ? out : [w[0], w.at(-1)]; // an outlet right on an inlet
}
/** Whether a way goes on in the same direction after its run from corner i to the next as before it. */
function zigzag(w, i) {
  if (i < 1 || i + 2 >= w.length) return false;
  const [o, p, q, z] = [w[i - 1], w[i], w[i + 1], w[i + 2]],
    v = Math.abs(p.x - q.x) < 0.01 ? 'y' : 'x',
    u = v === 'x' ? 'y' : 'x';
  return Math.sign(p[u] - o[u]) === Math.sign(z[u] - q[u]);
}
/** The small sideways steps in a way: where each starts, in its corners. */
const slips = (w) =>
  w.flatMap((p, i) => (zigzag(w, i) && Math.abs(p.x - w[i + 1].x) + Math.abs(p.y - w[i + 1].y) < STEP ? [i] : []));

/**
 * Each cord plugs in at its own place in the port, with the others of that port beside it. The port can move aside a little
 * with them (ASIDE), as far as portSlots leaves room for, so it stays on its card. Cords pushed further than that, by a
 * crowded port right across from theirs, step back over to their own place just before it.
 */
function homeward(ways, cords) {
  for (const end of ['a', 'b']) {
    for (const group of portsOf(cords, end)) {
      const tip = (m) => (end === 'a' ? ways[m][0] : ways[m].at(-1)),
        next = (m) => (end === 'a' ? ways[m][1] : ways[m].at(-2));
      const side = cords[group[0]][end].side,
        [v, u] = side ? ['y', 'x'] : ['x', 'y']; // the port's own edge runs along v
      const n = group.length,
        live = group.some((m) => cords[m].live),
        half = portWidth(n, live) / 2,
        gap = n > 1 ? Math.min(portGap(live), PORT_SPREAD / (n - 1)) : 0,
        mid = cords[group[0]][end][v];
      const aside = side ? 4 : Math.min(ASIDE, Math.max(1, Math.ceil((half + 2) / GRID)) * GRID - half - 2.5);
      group.sort((m, o) => tip(m)[v] - tip(o)[v]);
      const xs = group.map((m) => tip(m)[v]),
        off = (xs[0] + xs.at(-1)) / 2 - mid,
        reach = ((n - 1) / 2) * gap + aside + 2.5;
      if (xs[0] >= mid - reach && xs.at(-1) <= mid + reach) continue; // no step as small as that: the port moves the little bit further
      const by = Math.max(-aside, Math.min(aside, off)),
        moves = group
          .map((m, i) => ({ m, to: mid + by + (i - (n - 1) / 2) * gap, x: tip(m)[v] }))
          .filter((c) => Math.abs(c.to - c.x) >= 2.5);
      // Of those that go to one side, the furthest along turns first, so they don't cross each other.
      const right = moves.filter((c) => c.to > c.x).reverse(),
        left = moves.filter((c) => c.to < c.x);
      for (const list of [right, left])
        list.forEach(({ m, to }, i) => {
          const p = tip(m),
            q = next(m),
            far = p[u] + (q[u] - p[u]) * Math.min((8 + 5 * i) / Math.abs(q[u] - p[u]), (i + 1) / (list.length + 1)),
            step = [
              { [v]: to, [u]: p[u] },
              { [v]: to, [u]: far },
              { [v]: p[v], [u]: far },
            ];
          if (end === 'a') ways[m].splice(0, 1, ...step);
          else ways[m].splice(-1, 1, ...step.reverse());
        });
    }
  }
  return ways;
}

/**
 * Move cords that took the same lane apart, so each can be told from the next. Their order in the bundle is the
 * order in which they leave it, so they don't cross on the way.
 */
function spread(ways, cards, halves, wides) {
  const at = ways.map((w) => new Map(w.map((p, i) => [`${p.x},${p.y}`, i])));
  const turn = (o, p, q) => (o && q ? Math.sign((p.x - o.x) * (q.y - p.y) - (p.y - o.y) * (q.x - p.x)) : 0); // 1: to the right
  /** Which side of way n way m runs on, going along m from step i to i + 1, which they share: 1 is the right. */
  function side(m, n, i) {
    const A = ways[m],
      B = ways[n],
      index = (p) => at[n].get(`${p.x},${p.y}`);
    const s = index(A[i + 1]) - index(A[i]);
    for (const d of [1, -1]) {
      let k = d > 0 ? i + 1 : i,
        j = index(A[k]);
      while (A[k + d] && B[j + d * s] && A[k + d].x === B[j + d * s].x && A[k + d].y === B[j + d * s].y) {
        k += d;
        j += d * s;
      }
      const diff = turn(A[k - d], A[k], A[k + d]) - turn(A[k - d], A[k], B[j + d * s]);
      if (diff) return Math.sign(diff) * d;
    }
    return m < n ? -1 : 1;
  }
  // The straight runs of every way, and which of them lie on each other.
  const runs = ways.map((w, m) => {
    const list = [];
    for (let i = 0; i + 1 < w.length; i++) {
      const up = w[i].x === w[i + 1].x,
        last = list.at(-1);
      if (last?.up === up) last.end = i + 1;
      else list.push({ m, up, start: i, end: i + 1, shift: 0 });
    }
    for (const r of list) {
      const p = w[r.start],
        q = w[r.end];
      r.line = r.up ? p.x : p.y;
      const v = r.up ? [p.y, q.y] : [p.x, q.x];
      r.lo = Math.min(...v);
      r.hi = Math.max(...v);
      r.ahead = v[1] > v[0] ? 1 : -1;
    }
    list.forEach((r, i) => {
      r.before = list[i - 1];
      r.after = list[i + 1];
    });
    return list;
  });
  const lanes = new Map();
  for (const r of runs.flat()) {
    const k = `${r.up}${r.line}`;
    if (!lanes.has(k)) lanes.set(k, []);
    lanes.get(k).push(r);
  }
  const meet = (r, q) => r.lo < q.hi && q.lo < r.hi;
  // Runs across first. Moving those makes some runs up and down a little longer, so these are measured again.
  for (const lane of [...lanes.values()].sort((a, b) => a[0].up - b[0].up)) {
    if (lane[0].up)
      for (const r of lane) {
        const w = ways[r.m],
          ends = [
            r.before ? r.before.line + r.before.shift : w[0].y,
            r.after ? r.after.line + r.after.shift : w.at(-1).y,
          ];
        r.lo = Math.min(...ends);
        r.hi = Math.max(...ends);
      }
    const left = new Set(lane);
    while (left.size) {
      const bundle = [left.values().next().value];
      left.delete(bundle[0]);
      for (let i = 0; i < bundle.length; i++)
        for (const r of left)
          if (meet(bundle[i], r)) {
            bundle.push(r);
            left.delete(r);
          }
      if (bundle.length < 2) continue;
      // Each run's place: how many of the others it has on its lower side (left of it, or above it).
      for (const r of bundle) {
        r.place = 0;
        for (const q of bundle) {
          if (q === r || q.m === r.m || !meet(r, q)) continue;
          for (let i = r.start; i < r.end; i++) {
            const p = at[q.m].get(`${ways[r.m][i].x},${ways[r.m][i].y}`),
              n = at[q.m].get(`${ways[r.m][i + 1].x},${ways[r.m][i + 1].y}`);
            if (p === undefined || n === undefined || Math.abs(p - n) !== 1) continue;
            // Right of travel is a smaller x going down, and a larger y going right.
            r.place += side(r.m, q.m, i) * r.ahead * (r.up ? -1 : 1);
            break;
          }
        }
      }
      bundle.sort((r, q) => r.place - q.place || r.m - q.m);
      const atPort = bundle.some((r) => !r.before || !r.after);
      let wide = 0;
      const off = bundle.map((r, i) => (wide += i ? halves[bundle[i - 1].m] + halves[r.m] : 0));
      const less = Math.min(1, (atPort ? PORT_SPREAD : LANE) / wide); // makeRoom gives those away from a port the rest
      bundle.forEach((r, i) => {
        r.shift = (off[i] - wide / 2) * less;
      });
    }
  }
  for (const r of runs.flat()) r.wish = r.shift;
  // Where a run goes depends on how long those across it are, and the other way round, so twice.
  for (const up of [false, true, false, true])
    makeRoom(
      runs.flat().filter((r) => r.up === up),
      cards,
      ways,
      halves,
      wides,
    );
  return ways.map((w, m) => {
    const list = runs[m],
      on = (r) => r.line + r.shift,
      out = [];
    const first = list[0],
      last = list.at(-1);
    out.push(first.up ? { x: on(first), y: w[0].y } : { x: w[0].x, y: on(first) });
    for (let i = 1; i < list.length; i++) {
      const v = list[i].up ? list[i] : list[i - 1],
        h = list[i].up ? list[i - 1] : list[i];
      out.push({ x: on(v), y: on(h) });
    }
    out.push(last.up ? { x: on(last), y: w.at(-1).y } : { x: w.at(-1).x, y: on(last) });
    return out;
  });
}

/**
 * Move runs side by side, all across or all up and down, until each has its room: from the cards beside it and from the
 * others, also those of other lanes. They keep their order. Runs at a port stay where the port has them.
 */
function makeRoom(list, cards, ways, halves, wides) {
  for (const r of list) {
    const w = ways[r.m],
      along = r.up ? 'y' : 'x';
    const ends = [
      r.before ? r.before.line + r.before.shift : w[0][along],
      r.after ? r.after.line + r.after.shift : w.at(-1)[along],
    ];
    r.lo = Math.min(...ends);
    r.hi = Math.max(...ends);
    r.fixed = !r.before || !r.after;
    r.at = r.line + r.wish;
    r.tight = 0;
    r.min = -Infinity;
    r.max = Infinity;
    r.out = r.in = false;
    for (const c of cards) {
      const [near, far, from, to] = r.up ? [c.x, c.x + c.w, c.y, c.y + c.h] : [c.y, c.y + c.h, c.x, c.x + c.w];
      if (r.lo >= to || r.hi <= from) continue;
      if (far <= r.line) r.min = Math.max(r.min, far);
      else if (near >= r.line) r.max = Math.min(r.max, near);
    }
    // Whether the card before it, or after it, is one it has a port on.
    const across = r.up ? 'x' : 'y';
    for (const port of [r.before && !r.before.before && w[0][across], r.after && !r.after.after && w.at(-1)[across]]) {
      if (port === r.min) r.out = true;
      if (port === r.max) r.in = true;
    }
  }
  list.sort((r, q) => r.line - q.line || r.wish - q.wish || r.m - q.m);
  const pairs = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length && list[j].line - list[i].line < 160; j++) {
      const r = list[i],
        q = list[j];
      if (r.m !== q.m && !(r.fixed && q.fixed) && r.lo < q.hi + 2 && q.lo < r.hi + 2) pairs.push([r, q]);
    }
  // The loop in here runs very often, so what stays the same during one go is worked out before it.
  const inside = (r) => {
    if (!r.fixed) r.at = r.from > r.till ? r.middle : Math.max(r.from, Math.min(r.till, r.at));
  };
  const room = pairs.map(([r, q]) => ({
    r,
    q,
    full: halves[r.m] + halves[q.m],
    thick: (wides[r.m] + wides[q.m]) / 2,
    want: 0,
  }));
  for (let go = 0; go < SQUEEZE.length; go++) {
    for (const r of list) {
      const [m, , port] = SQUEEZE[r.tight];
      r.from = r.min + (r.out ? port : m);
      r.till = r.max - (r.in ? port : m);
      r.middle = (r.min + r.max) / 2;
      r.at = r.line + r.wish;
      inside(r);
    }
    for (const p of room) p.want = Math.min(p.thick + SQUEEZE[p.r.tight][1], p.thick + SQUEEZE[p.q.tight][1], p.full);
    for (let turn = 0; turn < 150; turn++) {
      let most = 0;
      for (let i = 0; i < room.length; i++) {
        const { r, q, want } = room[i],
          by = want - (q.at - r.at);
        if (by <= 0.01) continue;
        if (by > most) most = by;
        if (r.fixed) q.at += by;
        else if (q.fixed) r.at -= by;
        else {
          r.at -= by / 2;
          q.at += by / 2;
        }
        inside(r);
        inside(q);
      }
      if (most < 0.05) break;
    }
    const crowded = new Set(room.filter((p) => p.want - (p.q.at - p.r.at) > 0.2).flatMap((p) => [p.r, p.q]));
    if (!crowded.size) break;
    for (const r of crowded) r.tight = Math.min(r.tight + 1, SQUEEZE.length - 1);
  }
  for (const r of list) r.shift = r.at - r.line;
}

/**
 * How round each corner of these ways is, drawn together: for each way, { rx, ry } for each of its corners. Cords that turn
 * side by side turn around the same middle, so the distance between them stays the same through the bend: the innermost
 * takes RADIUS, and each one further out that much more. Where a run is too short for that, the whole bundle gets
 * tighter together, and only then do the outer ones give up some of their extra. A lone cord bends once it's out of its
 * port, but the outer ones of a bundle may begin to under it (the port lies on top): else the lines spread apart in the bend.
 */
export function bends(ways) {
  const all = [],
    turns = ways.map((w) =>
      w.slice(1, -1).map((at, i) => {
        const o = w[i],
          q = w[i + 2],
          into = { x: Math.sign(at.x - o.x), y: Math.sign(at.y - o.y) },
          on = { x: Math.sign(q.x - at.x), y: Math.sign(q.y - at.y) };
        const sx = on.x - into.x,
          sy = on.y - into.y; // from the corner to the middle it turns around
        const c = { at, sx, sy, square: Math.abs(sx) === 1 && Math.abs(sy) === 1, x: 0, y: 0, k: 1, r: RADIUS };
        if (c.square) all.push(c);
        return c;
      }),
    );
  // Corners that nest: the same turn, and one further out than the other both ways, by no more than cords side by side are.
  all.sort((a, b) => a.at.x - b.at.x);
  all.forEach((a) => {
    a.group = { r: a.r, f: 1, of: [a] };
  });
  all.forEach((a, i) => {
    for (let j = i + 1; j < all.length && all[j].at.x - a.at.x <= NEST; j++) {
      const b = all[j],
        dx = (b.at.x - a.at.x) * a.sx,
        dy = (b.at.y - a.at.y) * a.sy;
      if (a.sx !== b.sx || a.sy !== b.sy || dx * dy <= 0.25 || Math.abs(dy) > NEST || a.group === b.group) continue;
      const gone = b.group;
      a.group.r = Math.min(a.group.r, gone.r);
      for (const c of gone.of) {
        c.group = a.group;
        a.group.of.push(c);
      }
    }
  });
  for (const g of new Set(all.map((c) => c.group)))
    for (const v of ['x', 'y']) {
      const inner = Math.max(...g.of.map((c) => c.at[v] * c[`s${v}`]));
      for (const c of g.of) c[v] = inner - c.at[v] * c[`s${v}`];
    }
  const size = (c, v) => (c.square ? c.group.r + c.group.f * c[v] : 0);
  // Every run has to hold the corners at its ends. Only ever tighter, so this settles.
  const runs = ways.flatMap((w, m) =>
    w.length < 3
      ? []
      : w.slice(1).map((q, i) => {
          const p = w[i],
            v = p.y === q.y ? 'x' : 'y',
            len = Math.abs(q[v] - p[v]),
            last = i === w.length - 2;
          return {
            v,
            room: !i || last ? Math.max(len / 2, len - PLUG) : len,
            most: !i || last ? Math.max(len / 2, len - 2) : len,
            at: [turns[m][i - 1], turns[m][i]].filter((c) => c?.square),
          };
        }),
  );
  const over = (run, room = run.most) => run.at.reduce((n, c) => n + size(c, run.v), 0) - room;
  for (let go = 0; go < 30; go++) {
    let settled = true;
    for (const run of runs) {
      let by = over(run, run.room);
      if (by <= 0.01) continue;
      const slack = run.at.reduce((n, c) => n + c.group.r - LEAST, 0);
      if (slack > 0.001) {
        const part = Math.min(1, by / slack);
        for (const c of run.at) c.group.r -= (c.group.r - LEAST) * part;
        settled = false;
      }
      by = over(run);
      const extra = run.at.reduce((n, c) => n + c.group.f * c[run.v], 0);
      if (by > 0.01 && extra > 0.01) {
        const keep = Math.max(0, 1 - by / extra);
        for (const c of run.at) if (c[run.v]) c.group.f *= keep;
        settled = false;
      }
    }
    if (settled) break;
  }
  // A run too short even for that, such as a small step: just its own corners.
  for (const run of runs) {
    const by = over(run);
    if (by > 0.01) for (const c of run.at) c.k = Math.min(c.k, run.most / (run.most + by));
  }
  return turns.map((list) => list.map((c) => ({ rx: size(c, 'x') * c.k, ry: size(c, 'y') * c.k })));
}

/** Where a way turns: its corners, each a quarter of a circle (or nearly one) around mid, from one point to another. */
export function corners(points, round = bends([points])[0]) {
  return round.map(({ rx, ry }, i) => {
    const o = points[i],
      at = points[i + 1],
      q = points[i + 2];
    const from = { x: at.x + Math.sign(o.x - at.x) * rx, y: at.y + Math.sign(o.y - at.y) * ry },
      to = { x: at.x + Math.sign(q.x - at.x) * rx, y: at.y + Math.sign(q.y - at.y) * ry };
    return { from, at, to, rx, ry, mid: { x: from.x + to.x - at.x, y: from.y + to.y - at.y } };
  });
}
/** An SVG path along the points, its corners rounded; round is its part of bends() when it runs with others. */
export function roundPath(points, round) {
  const n = (v) => +v.toFixed(2);
  let d = `M${n(points[0].x)} ${n(points[0].y)}`;
  for (const { from, at, to, rx, ry } of corners(points, round)) {
    d += `L${n(from.x)} ${n(from.y)}`;
    if (rx > 0.01 && ry > 0.01)
      d += `A${n(rx)} ${n(ry)} 0 0 ${(at.x - from.x) * (to.y - at.y) > (at.y - from.y) * (to.x - at.x) ? 1 : 0} ${n(to.x)} ${n(to.y)}`;
  }
  return `${d}L${n(points.at(-1).x)} ${n(points.at(-1).y)}`;
}
/** The paths of cords drawn together. */
export const roundPaths = (ways) => {
  const round = bends(ways);
  return ways.map((w, i) => roundPath(w, round[i]));
};
