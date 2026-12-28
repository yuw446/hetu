// How cords are drawn once route.js has said where they run: what a tube looks like, and where one breaks off because
// another crosses over it. No page in here, so tests can run it.
import { bends, corners } from './route.js';

const HOLLOW = 0.36; // a cord that streams is a tube, two lines with the board between them: this part of it is empty
const BREAK = 2; // this much board on either side of a cord that crosses over another

const boxOf = (points) => ({
  x0: Math.min(...points.map((p) => p.x)),
  x1: Math.max(...points.map((p) => p.x)),
  y0: Math.min(...points.map((p) => p.y)),
  y1: Math.max(...points.map((p) => p.y)),
});
const apart = (a, b, m) => a.x0 > b.x1 + m || b.x0 > a.x1 + m || a.y0 > b.y1 + m || b.y0 > a.y1 + m;

const STEP = 480,
  EDGE = 24; // the drawing grows by this much at a time, so it isn't laid out anew on every frame of a drag; EDGE is for a cord's thickness
/**
 * The room the drawing of these cords takes, { x, y, w, h }, on the board. Lines outside an svg's own box do show, but
 * a browser may then not know that it has to paint them: on an iPad they stayed away until something changed.
 */
export function cordsBox(ways) {
  const all = ways.filter((w) => w.length).map(boxOf);
  if (!all.length) return { x: 0, y: 0, w: 1, h: 1 };
  const down = (v) => Math.floor((v - EDGE) / STEP) * STEP,
    up = (v) => Math.ceil((v + EDGE) / STEP) * STEP;
  const x = down(Math.min(...all.map((b) => b.x0))),
    y = down(Math.min(...all.map((b) => b.y0)));
  return { x, y, w: up(Math.max(...all.map((b) => b.x1))) - x, h: up(Math.max(...all.map((b) => b.y1))) - y };
}

/** How a cord looks: how thick it is, and how much of that is a tube's empty middle. */
export const tubeOf = ({ live, wide }) => ({ width: wide, core: live ? +(wide * HOLLOW).toFixed(2) : 0 });

/** The path as short straight pieces, each with how far along it starts. */
function pieces(points, round) {
  const flat = [points[0]];
  for (const { from, to, mid } of corners(points, round)) {
    for (let t = 0; t <= 8; t++) {
      const c = Math.cos((t * Math.PI) / 16),
        z = Math.sin((t * Math.PI) / 16);
      flat.push({
        x: mid.x + (from.x - mid.x) * c + (to.x - mid.x) * z,
        y: mid.y + (from.y - mid.y) * c + (to.y - mid.y) * z,
      });
    }
  }
  flat.push(points.at(-1));
  const list = [];
  let along = 0;
  for (let i = 1; i < flat.length; i++) {
    const p = flat[i - 1],
      q = flat[i],
      len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len > 1e-6) list.push({ p, q, len, along, box: boxOf([p, q]) });
    along += len;
  }
  return { list, length: along };
}

/**
 * A way in straight pieces and bends, each { d, from, to, start, end }: its path, its two ends, and how far along the whole way
 * those are (0 to 1). A colour that changes along a cord is drawn a piece at a time, since a gradient itself only runs straight.
 */
export function alongWay(points, round = bends([points])[0]) {
  const n = (v) => +v.toFixed(2),
    list = [];
  let at = points[0],
    gone = 0;
  const add = (to, len, d) => {
    if (len > 0.01) list.push({ d, from: at, to, start: gone, end: (gone += len) });
    at = to;
  };
  const straight = (to) => {
    const len = Math.hypot(to.x - at.x, to.y - at.y),
      back = list.length && len ? 0.5 / len : 0; // a little over the piece before it, or a hairline shows between them
    add(to, len, `M${n(at.x - (to.x - at.x) * back)} ${n(at.y - (to.y - at.y) * back)}L${n(to.x)} ${n(to.y)}`);
  };
  corners(points, round).forEach((c, i) => {
    straight(c.from);
    const ahead = points[i + 2],
      more = { x: c.to.x + Math.sign(ahead.x - c.at.x) * 0.5, y: c.to.y + Math.sign(ahead.y - c.at.y) * 0.5 };
    add(
      c.to,
      (Math.PI / 4) * (c.rx + c.ry),
      `M${n(c.from.x)} ${n(c.from.y)}A${n(c.rx)} ${n(c.ry)} 0 0 ${(c.at.x - c.from.x) * (c.to.y - c.at.y) > (c.at.y - c.from.y) * (c.to.x - c.at.x) ? 1 : 0} ${n(c.to.x)} ${n(c.to.y)}L${n(more.x)} ${n(more.y)}`,
    );
  });
  straight(points.at(-1));
  return list.map((p) => ({ ...p, start: p.start / gone, end: p.end / gone }));
}

/** Which of these ways runs closest to a point, by its number, or -1 without any. Cords side by side are closer than a finger or a mouse is exact. */
export function closestTo(at, ways, round = bends(ways)) {
  let best = -1,
    least = Infinity;
  ways.forEach((w, k) => {
    for (const { p, q, len } of pieces(w, round[k]).list) {
      const t = Math.max(0, Math.min(1, ((at.x - p.x) * (q.x - p.x) + (at.y - p.y) * (q.y - p.y)) / (len * len))),
        d = Math.hypot(p.x + (q.x - p.x) * t - at.x, p.y + (q.y - p.y) * t - at.y);
      if (d < least) {
        least = d;
        best = k;
      }
    }
  });
  return best;
}

/** Where a way is, this far along and this far to its right. Past its ends it goes straight on. */
function spot({ list }, along, aside) {
  let lo = 0,
    hi = list.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (list[m].along <= along) lo = m;
    else hi = m - 1;
  }
  const { p, q, len, along: from } = list[lo],
    x = (q.x - p.x) / len,
    y = (q.y - p.y) / len,
    t = along - from;
  return { x: p.x + x * t - y * aside, y: p.y + y * t + x * aside, dx: x, dy: y };
}

const ACROSS = [-1, -0.5, 0, 0.5, 1]; // the lines along a cord that a gap is measured on, from its left edge to its right one
const FAR = 40,
  SLIVER = 3; // a gap goes no further than this from where the two cross, and less than this of a cord isn't worth drawing
/**
 * The gap in one cord where another lies over it: where it starts and where it ends, for each of ACROSS. Every part of the cord
 * stops as soon as it's BREAK from the one above, so the gap's edge follows that one's curve.
 * Where the two go on side by side after they crossed, closer than that, the gap is as narrow as the board between them there.
 */
function gapOf(under, wide, above, room, at, on) {
  const near = above.list
    .filter((b) => b.along < on + FAR && b.along + b.len > on - FAR)
    .map(({ p, q, len }) => ({ p, x: (q.x - p.x) / len, y: (q.y - p.y) / len, len }));
  /** How far a spot on the cord is from the middle of the one above, and how much the two turn from each other there. */
  const measure = (along, aside) => {
    const c = spot(under, along, aside);
    let least = Infinity,
      turn = 1;
    for (const { p, x, y, len } of near) {
      const px = c.x - p.x,
        py = c.y - p.y,
        t = Math.max(0, Math.min(len, px * x + py * y)),
        dx = px - x * t,
        dy = py - y * t,
        d = dx * dx + dy * dy;
      if (d < least) {
        least = d;
        turn = Math.abs(c.dx * y - c.dy * x);
      }
    }
    return { far: Math.sqrt(least), turn };
  };
  /** From where they cross, along the cord until done(): it can't be there sooner than the distance still missing. */
  const go = (way, aside, need, done) => {
    const most = Math.min(FAR, way < 0 ? at : under.length - at);
    let out = 0;
    for (;;) {
      const m = measure(at + way * out, aside);
      if (out >= most || m.far >= need || done?.(m)) return { out, ...m };
      out = Math.min(most, out + Math.max(0.2, (need - m.far) * 0.8));
    }
  };
  const side = (way) => {
    const touch = room + wide / 2,
      { far, turn } = go(way, 0, touch + BREAK, (m) => m.turn < 0.02 && m.far > touch + 0.3);
    const board = turn < 0.02 && far > touch + 0.3 ? Math.min(BREAK, far - touch - 0.05) : BREAK;
    return ACROSS.map((v) => at + way * go(way, (v * wide) / 2, room + board).out);
  };
  return { from: side(-1), to: side(1) };
}

/** What's left of a cord between its gaps, as a shape to clip it with. A little wider than the cord, which is drawn thicker when it's pressed.
 * more: how much further each piece goes on. A tube's empty middle does, or the line under it shines through at its end. */
function leftOf(path, wide, gaps, more = 0) {
  const extra = 1.5,
    side = wide / 2 + extra,
    n = (v) => Math.round(v * 100) / 100,
    point = (along, aside) => {
      const c = spot(path, along, aside);
      return `${n(c.x)} ${n(c.y)}`;
    };
  const on = (a, b) => a + Math.max(-6, Math.min(6, ((a - b) * extra * 4) / wide)); // the edge goes on as it was heading
  const edge = (at) => [
    point(on(at[0], at[1]), -side),
    ...ACROSS.map((v, i) => point(at[i], (v * wide) / 2)),
    point(on(at[4], at[3]), side),
  ];
  const ends = [-2, path.length + 2].map((v) => ACROSS.map(() => v));
  return [...gaps, { from: ends[1] }]
    .map((next, i) => {
      // Where two gaps run into each other on one side of the cord only, nothing is left there: both end in the middle.
      const before = i ? gaps[i - 1].to : ends[0],
        meet = (v, k) => (next.from[k] < before[k] ? (next.from[k] + before[k]) / 2 : v),
        from = next.from.map(meet).map((v) => v + more),
        to = before.map(meet).map((v) => v - more),
        along = (k) => path.list.filter((c) => c.along > to[k] + 0.01 && c.along < from[k] - 0.01).map((c) => c.along);
      if (Math.max(...from.map((v, k) => v - to[k])) <= 2 * more) return '';
      return `M${[
        ...edge(to),
        ...along(4).map((v) => point(v, side)),
        ...edge(from).reverse(),
        ...along(0)
          .reverse()
          .map((v) => point(v, -side)),
      ].join('L')}Z`;
    })
    .join('');
}

/**
 * ways: each cord's points; cords: for each, whether it streams (live) and how thick it is (wide), the same all the way. Answers for each { width, core, gaps, clip, coreClip }: how
 * thick it is, how much of that is the tube's empty middle, where along it others cross over it, and the shape of what's left between those ('' for all of it), for the cord and for a tube's middle.
 * over: which of them lie on top, whatever their order: those being looked at, which faint ones mustn't cut.
 * round: bends() of the ways, when it's known already.
 * Where two cross, the one that runs up and down lies on top, so a cord is whole where it comes out of a socket and goes into one,
 * and cords side by side are crossed alike. Only where both slant the same, as in two bends, the later one in the list does.
 * Only the cord underneath is cut. Nothing is painted over it, so nothing beside it is painted over either.
 * kept: a list of the caller's, the same one each time, where the last answers stay. While a card is dragged most cords are as they were, and so is what crosses them.
 */
export function strands(ways, cords, over = [], round = bends(ways), kept = null) {
  const boxes = ways.map(boxOf),
    paths = ways.map((w, k) => pieces(w, round[k])),
    each = kept && ways.map((w, k) => JSON.stringify([w, round[k], cords[k].live, cords[k].wide, !!over[k]]));
  if (kept) kept.length = Math.min(kept.length, ways.length);
  return ways.map((_, k) => {
    if (!kept) return strandOf(k);
    const key = ways.map((_, n) => (n === k || !apart(boxes[k], boxes[n], 0) ? `${n} ${each[n]}` : '')).join();
    if (kept[k]?.key !== key) kept[k] = { key, look: strandOf(k) };
    return kept[k].look;
  });
  function strandOf(k) {
    const cuts = [];
    for (let n = 0; n < ways.length; n++) {
      const alike = !over[n] === !over[k];
      if (n === k || (!alike && over[k])) continue;
      if (apart(boxes[k], boxes[n], 0)) continue;
      const close = paths[n].list.filter((b) => !apart(b.box, boxes[k], 0));
      if (close.length)
        for (const a of paths[k].list)
          if (!apart(a.box, boxes[n], 0))
            for (const b of close) {
              if (apart(a.box, b.box, 0)) continue;
              const ax = a.q.x - a.p.x,
                ay = a.q.y - a.p.y,
                bx = b.q.x - b.p.x,
                by = b.q.y - b.p.y,
                turn = ax * by - ay * bx,
                sin = Math.abs(turn) / (a.len * b.len);
              if (sin < 0.05) continue;
              const steeper = Math.abs(ay) / a.len - Math.abs(by) / b.len;
              if (alike && (Math.abs(steeper) < 0.01 ? n < k : steeper > 0)) continue;
              const cx = b.p.x - a.p.x,
                cy = b.p.y - a.p.y,
                s = (cx * by - cy * bx) / turn,
                t = (cx * ay - cy * ax) / turn;
              if (s < 0 || s > 1 || t < 0 || t > 1) continue;
              const at = a.along + s * a.len,
                room = cords[n].wide / 2,
                half = room + BREAK,
                inside = (c, v, m) => v * c.len >= m && (1 - v) * c.len >= m;
              // Most are straight across each other, which needs no measuring.
              const square = sin > 0.999 && inside(a, s, half) && inside(b, t, cords[k].wide / 2);
              cuts.push(
                square
                  ? { from: ACROSS.map(() => at - half), to: ACROSS.map(() => at + half) }
                  : gapOf(paths[k], cords[k].wide, paths[n], room, at, b.along + t * b.len),
              );
            }
    }
    cuts.sort((a, b) => a.from[2] - b.from[2]);
    const gaps = [];
    for (const cut of cuts) {
      const last = gaps.at(-1);
      if (last && Math.max(...cut.from.map((v, i) => v - last.to[i])) < SLIVER) {
        last.from = last.from.map((v, i) => Math.min(v, cut.from[i]));
        last.to = last.to.map((v, i) => Math.max(v, cut.to[i]));
      } else gaps.push(cut);
    }
    const look = tubeOf(cords[k]),
      left = (more) => (gaps.length ? leftOf(paths[k], cords[k].wide, gaps, more) : '');
    return {
      ...look,
      gaps: gaps.map(({ from, to }) => [from[2], to[2]]),
      clip: left(0),
      coreClip: look.core ? left(0.75) : '',
    };
  }
}
/** Give the drawing of the cords a box that holds them all (cordsBox says why). What's in it is still placed by the board's own numbers. */
export function makeCordsFit(node) {
  let was = '';
  return (paths) => {
    const { x, y, w, h } = cordsBox(paths.flatMap((c) => (c.old ? [c.points, c.old.points] : [c.points]))),
      room = `${x} ${y} ${w} ${h}`;
    if (room === was) return;
    was = room;
    node().setAttribute('viewBox', room);
    Object.assign(node().style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  };
}
