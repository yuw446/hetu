// Making room: a card got bigger, smaller, was added or closed, and those round it give way or close the gap. Only what's in the way
// moves, straight down or straight to the right (or back), in the order it had, and everything else stays. Tidying a whole board up is
// arrange.js's. No page in here, only the places, so tests can run it.
import { GRID, roomOf } from './space.js';
import { isFolder, parentOf, insideOf, frameOf, OUT } from './folder.js';
import { wayOf } from './nest.js';

const GAP = 2 * GRID,
  NEAR = 5 * GRID; // kept between two cards that didn't have less; and how far below another a card still goes with it
const up = (v) => Math.ceil(v / GRID) * GRID;
const DOWN = { at: 'y', size: 'h', across: 'x', wide: 'w' },
  RIGHT = { at: 'x', size: 'w', across: 'y', wide: 'h' };
const end = (b, d) => b[d.at] + b[d.size];
const facing = (a, b, d) => a[d.across] < b[d.across] + b[d.wide] && b[d.across] < a[d.across] + a[d.wide];
const clash = (a, b) => facing(a, b, DOWN) && facing(a, b, RIGHT);

/** A card reaches further than it did: what's past it, and in the way now, goes on. was: how it was. boxes change in place. gap: the least between them, whatever it was. */
function push(boxes, was, now, d, gap = null, meets = () => true) {
  const gone = [{ was, now, first: true }];
  for (const b of boxes.toSorted((p, q) => p[d.at] - q[d.at])) {
    const old = { ...b };
    let to = b[d.at];
    for (const m of gone) {
      const from = old[d.at] - end(m.was, d);
      if (from < 0 || !facing(m.now, b, d) || (m.first && !meets(b))) continue;
      to = Math.max(to, end(m.now, d) + (m.first && gap !== null ? gap : Math.min(GAP, from)));
    }
    if (to > b[d.at]) {
      b[d.at] = up(to);
      gone.push({ was: old, now: b });
    }
  }
}
/** A card reaches less far, or is gone (now: null): what stood close past it comes back by as much, as far as the others let it. Answers whether anything did. */
function pull(boxes, was, now, d) {
  const by = now ? end(was, d) - end(now, d) : null,
    gone = [{ was, by }],
    all = boxes.map((b) => ({ b, old: { ...b } })),
    before = new Map(all.map((x) => [x.b, x.old]));
  let any = false;
  for (const { b, old } of all.toSorted((p, q) => p.old[d.at] - q.old[d.at])) {
    const near = gone.filter((m) => {
      const from = old[d.at] - end(m.was, d);
      return from >= 0 && from <= NEAR && facing(m.was, old, d);
    });
    if (!near.length) continue;
    let to = old[d.at] - Math.max(...near.map((m) => m.by ?? old[d.at] - was[d.at])); // into the place of one that's gone
    if (now && facing(now, old, d) && old[d.at] >= end(was, d))
      to = Math.max(to, end(now, d) + Math.min(GAP, old[d.at] - end(was, d)));
    for (const o of boxes) {
      const had = before.get(o),
        from = old[d.at] - end(had, d);
      if (o !== b && from >= 0 && facing(had, old, d)) to = Math.max(to, end(o, d) + Math.min(GAP, from));
    }
    to = up(to);
    if (to >= old[d.at]) continue;
    b[d.at] = to;
    any = true;
    gone.push({ was: old, by: old[d.at] - to });
  }
  return any;
}
/** A new card lands on others. Those that begin before it stay, and it goes past them; the rest make room for it, whichever way is shorter. first: it stays where it is, and all of them make room. */
function land(boxes, card, first) {
  const { y } = card,
    close = { ...card };
  for (let i = 0; i < 12 && !first; i++) {
    const on = boxes.find((b) => clash(b, card) && (b.y < card.y || (b.y === y && b.x <= card.x)));
    if (!on) break;
    if (on.x < card.x && end(on, RIGHT) - card.x < end(on, DOWN) - card.y) card.x = up(end(on, RIGHT) + GAP);
    else card.y = up(end(on, DOWN) + GAP);
  }
  Object.assign(close, { x: card.x, y: card.y, w: card.w + GRID });
  const aside = (b) => b.x > card.x && end(card, RIGHT) - b.x < end(card, DOWN) - b.y;
  push(boxes, { ...card, w: 0 }, card, RIGHT, GAP, (b) => clash(b, close) && aside(b));
  push(boxes, { ...card, h: 0 }, card, DOWN, GAP);
}

/**
 * Where the cards round one go after it changed: pane id → { x, y }, for those that move. id: the card; was: the room it had, or null for a
 * new one; home: the open stack it was in, for one that's gone. avoid: boxes that stay put whatever comes, such as the River Chart.
 * tall: only its height counts, for one that's collapsed or opened: its bar being narrower is no reason to shift the next column.
 * first: a new one that stays right where it was put, before all it lands on.
 * In an open stack its frame grows or shrinks with them, and what's round the stack follows in the same way.
 */
export function madeRoom(layout, { id, was, home = null, avoid = [], tall = false, first = false }) {
  const l = { ...layout, panes: layout.panes.map((p) => ({ ...p })) },
    one = (x) => l.panes.find((p) => p.id === x);
  const box = (p) => {
    const { x, y, w, h } = isFolder(p) && p.open ? frameOf(l, p.id) : roomOf(p);
    return { id: p.id, x, y, w, h };
  };
  const from = new Map(layout.panes.map((p) => [p.id, p]));
  let card = one(id),
    level = card ? (parentOf(l, card)?.id ?? null) : home,
    had = was;
  for (;;) {
    const boxes = l.panes.filter((p) => p.id !== OUT && p.id !== id && (parentOf(l, p)?.id ?? null) === level).map(box),
      old = new Map(boxes.map((b) => [b.id, { ...b }]));
    const now = card && box(card);
    if (tall && now && had) now.w = had.w;
    const at = now && { ...now },
      frame = level && one(level),
      framed =
        frame &&
        (() => {
          const o = { ...l, panes: l.panes.filter((p) => p.id !== id) };
          if (had) o.panes.push({ id, app: 'gone', folder: level, ...had });
          return frameOf(o, level);
        })();
    if (!had) land(boxes, now, first);
    else if (!now) {
      if (!pull(boxes, had, null, DOWN)) pull(boxes, had, null, RIGHT);
    } else
      for (const [d, a, b] of [
        [RIGHT, had, { ...now, h: had.h }],
        [DOWN, { ...had, w: now.w }, now],
      ]) {
        if (end(b, d) > end(a, d)) push(boxes, a, b, d);
        else if (end(b, d) < end(a, d)) pull(boxes, { ...a, [d.wide]: Math.max(had[d.wide], now[d.wide]) }, b, d);
      }
    // Nothing goes under what can't move.
    for (const b of boxes) {
      const o = old.get(b.id);
      for (const wall of level ? [] : avoid)
        if ((b.x !== o.x || b.y !== o.y) && clash(b, wall) && !clash(o, wall)) Object.assign(b, o);
    }
    for (const [b, o] of [...boxes.map((x) => [x, old.get(x.id)]), ...(now ? [[now, at]] : [])]) {
      const dx = b.x - o.x,
        dy = b.y - o.y,
        p = one(b.id);
      if (dx || dy)
        for (const q of [p, ...(isFolder(p) ? insideOf(l, p.id).filter((x) => wayOf(x.id) === wayOf(p.id)) : [])]) {
          q.x += dx;
          q.y += dy;
        }
    }
    if (!frame) break;
    ({ id } = frame);
    card = frame;
    had = framed;
    level = parentOf(l, frame)?.id ?? null;
  }
  return new Map(
    l.panes.filter((p) => p.x !== from.get(p.id).x || p.y !== from.get(p.id).y).map((p) => [p.id, { x: p.x, y: p.y }]),
  );
}

/**
 * How far a card can grow towards a size while everything else stays where it is: { w, h }, never less than it has. Down comes first, then to
 * the right. avoid: as above. In an open stack its frame grows with it, and that has to stay clear of what's round the stack too.
 */
export function freeRoom(layout, id, size, avoid = []) {
  const p = layout.panes.find((x) => x.id === id),
    l = { ...layout, panes: layout.panes.map((x) => (x.id === id ? { ...x } : x)) },
    me = l.panes.find((x) => x.id === id);
  const box = (q) => (isFolder(q) && q.open ? frameOf(l, q.id) : roomOf(q)),
    level = parentOf(l, me)?.id ?? null;
  const others = [
    ...l.panes.filter((q) => q.id !== OUT && q.id !== id && (parentOf(l, q)?.id ?? null) === level).map(box),
    ...(level ? [] : avoid),
  ].map(({ x, y, w, h }) => ({ x, y, w, h }));
  for (const d of [DOWN, RIGHT]) {
    if (size[d.size] <= p[d.size]) continue;
    const next = others
      .filter((b) => facing(b, me, d) && b[d.at] >= end(p, d))
      .map((b) => Math.floor((b[d.at] - GRID - p[d.at]) / GRID) * GRID);
    me[d.size] = Math.max(p[d.size], Math.min(size[d.size], ...next));
  }
  for (let f = parentOf(l, me); f; f = parentOf(l, f)) {
    const now = frameOf(l, f.id),
      had = frameOf(layout, f.id),
      up = parentOf(l, f)?.id ?? null;
    const round = [
      ...l.panes.filter((q) => q.id !== OUT && q.id !== f.id && (parentOf(l, q)?.id ?? null) === up).map(box),
      ...(up ? [] : avoid),
    ];
    if (round.some((b) => clash(b, now) && !clash(b, had))) return { w: p.w, h: p.h };
  }
  return { w: me.w, h: me.h };
}
