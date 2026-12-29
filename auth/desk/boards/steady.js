// Cords that hold still. route.js finds the best way for a cord, but the best way changes from one moment to the next
// while a card is dragged. So while anything moves, a cord keeps the way it has, stretched to its ends, and takes a new
// one only when that has been clearly better for a while. It then fades from the old way to the new one, or slides over
// when the two are nearly the same. No page in here, so tests can run it.

const CHECK = 120, // ms between looks for a better way while things move
  SLOW = 8, // ms: finding the ways takes longer than this, so cards that glide don't wait for it
  SPARE = 15; // or this many times what the last look took, so that a board with many cords doesn't stutter by it
const PATIENCE = 200; // ms a better way has to stay better
const REST = 500; // ms a cord keeps a new way, at least
const WORSE = 1.3,
  SLACK = 96; // how much longer than the best way still does
const FADE = 260,
  SLIDE = 180,
  NEAR = 48;
const LANE = 12,
  CORNER = 40,
  THROUGH = 4; // as in route.js, but crossing a card for a moment is no emergency

const same = (a, b) =>
  a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) < 0.5 && Math.abs(p.y - b[i].y) < 0.5);
const furthest = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

/** Down and right the other way about: a way that leaves to the right is then one that leaves downwards, so the rules below are said once. */
const turned = ({ x, y, side }) => ({ x: y, y: x, side: !side });
const leaves = ([p, q]) => q && Math.abs(q.y - p.y) < 0.01 && q.x > p.x; // to the right, from a socket on a card's right side
const flat = (way) => way && way.map(({ x, y }) => ({ x: y, y: x }));
/**
 * A way with its ends moved, by da at the outlet and db at the inlet: still straight along the grid, still leaving
 * downwards and arriving from above, or from the left at a socket on a card's side: a way with an odd number of points. One out of a
 * socket on a card's right side leaves to the right. Null when it can't be.
 */
export function stretch(points, da, db) {
  if (leaves(points)) return flat(stretch(flat(points), turned(da), turned(db)));
  const w = points.map((p) => ({ ...p })),
    n = w.length;
  w[0].x += da.x;
  w[0].y += da.y;
  w[n - 1].x += db.x;
  w[n - 1].y += db.y;
  const a = w[0],
    b = w[n - 1];
  if (n % 2) {
    if (n < 3 || w[n - 1].x - db.x <= points[n - 2].x) return null;
    if (n === 3) return b.y - a.y < LANE || b.x - a.x < LANE ? null : [a, { x: a.x, y: b.y }, b];
    w[1].x = a.x;
    w[1].y += da.y;
    w[2].y = w[1].y;
    w[n - 2].x += db.x;
    w[n - 2].y = b.y;
    w[n - 3].x = w[n - 2].x;
    return w;
  }
  if (n <= 4) {
    if (n === 2 && Math.abs(a.x - b.x) < 0.01) return b.y > a.y ? w : null;
    if (b.y - a.y < 2 * LANE) return null;
    // One run across: where it was, while there's room.
    const y = Math.max(a.y + LANE, Math.min(b.y - LANE, n === 4 ? w[1].y : (a.y + b.y) / 2));
    return [a, { x: a.x, y }, { x: b.x, y }, b];
  }
  // The run nearest each card goes with it; what's between stays.
  w[1].x = a.x;
  w[1].y += da.y;
  w[2].y = w[1].y;
  w[n - 2].x = b.x;
  w[n - 2].y += db.y;
  w[n - 3].y = w[n - 2].y;
  return w;
}

/** A way of its own for a cord that no other can be stretched to, while its cards glide: down, across, and into the other from above, or from the left. */
export function plain(a, b) {
  if (a.side) return flat(plain({ ...turned(a), side: false }, turned(b)));
  const low = a.y + LANE;
  if (b.side) return [a, { x: a.x, y: low }, { x: b.x - LANE, y: low }, { x: b.x - LANE, y: b.y }, b];
  const y = (a.y + b.y) / 2,
    x = (a.x + b.x) / 2;
  if (b.y - a.y >= 2 * LANE) return [a, { x: a.x, y }, { x: b.x, y }, b];
  return [a, { x: a.x, y: low }, { x, y: low }, { x, y: b.y - LANE }, { x: b.x, y: b.y - LANE }, b];
}

/** What a way costs: its length, its corners, and any stretch across a card. */
export function cost(points, cards) {
  let sum = CORNER * (points.length - 2);
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1],
      q = points[i],
      x0 = Math.min(p.x, q.x),
      x1 = Math.max(p.x, q.x),
      y0 = Math.min(p.y, q.y),
      y1 = Math.max(p.y, q.y);
    sum += x1 - x0 + y1 - y0;
    for (const c of cards) {
      if (x1 <= c.x + 2 || x0 >= c.x + c.w - 2 || y1 <= c.y + 2 || y0 >= c.y + c.h - 2) continue;
      sum += THROUGH * (Math.min(x1, c.x + c.w) - Math.max(x0, c.x) + Math.min(y1, c.y + c.h) - Math.max(y0, c.y));
    }
  }
  return sum;
}

/**
 * Remembers each cord's way. step({ cords, cards, find, now, moving, goal }): cords are [{ key, a, b }] with their ends now,
 * find() answers the best way for each (route.js), and moving says that something is still on its way. Answers, for
 * each cord, { points, alpha, old }: where to draw it and how solid, and the way it's leaving, { points, alpha } or null.
 * goal: while cards glide by themselves, { cards, cords, find } as they'll be once they've arrived. The ways are found for that, once, and are drawn
 * stretched back to where the ends are now: finding them on the way there would cost most of the frames, for ways nobody has time to see.
 * When finding them takes long (SLOW), the ways they have are stretched instead, and new ones are found once all have arrived.
 * busy() is true while there's more to draw even if nothing else happens.
 */
export function makeSteady() {
  let held = new Map(),
    found = null,
    foundFor = '',
    foundAt = -Infinity,
    took = 0,
    active = false,
    aims = new Map(), // a cord → its way to the goal: { points, a, b }
    aimedFor = '';

  function take(h, points, now) {
    if (same(h.points, points)) {
      h.points = points;
      return;
    }
    const was = drawn(h, now);
    if (!h.lost && h.points.length === points.length && furthest(was, points) <= NEAR) {
      h.slide = { off: was.map((p, i) => ({ x: p.x - points[i].x, y: p.y - points[i].y })), at: now };
    } else {
      h.old = { points: was, at: now };
      h.slide = null;
    }
    h.points = points;
    h.took = now;
  }
  /** Where a cord is drawn now, part of the way through a slide. */
  function drawn(h, now) {
    if (!h.slide) return h.points;
    const t = Math.min(1, (now - h.slide.at) / SLIDE),
      left = (1 - t) ** 3;
    if (t >= 1 || h.slide.off.length !== h.points.length) {
      h.slide = null;
      return h.points;
    }
    return h.points.map((p, i) => ({ x: p.x + h.slide.off[i].x * left, y: p.y + h.slide.off[i].y * left }));
  }

  /** Find the ways for what is so once all have arrived. They're kept as found, so nothing is looked for again when it comes out so. */
  function aim({ cords, cards, find }, asked, now) {
    const for_ = JSON.stringify([cords.map((c) => c.key), cards]);
    if (for_ === aimedFor && asked.every((c) => aims.has(c.key))) return;
    if (aimedFor && now - foundAt < Math.max(CHECK, SPARE * took)) return; // a goal that moves, as under a card that grows
    if (took > SLOW) {
      // On a board that full they'd stand still for it. The ways they have go along, and the new ones are found once all stand still.
      aims = new Map(cords.flatMap(({ key }) => (held.has(key) ? [[key, { ...held.get(key) }]] : [])));
      for (const c of asked) if (!aims.has(c.key)) aims.set(c.key, { points: plain(c.a, c.b), a: c.a, b: c.b });
      aimedFor = for_;
      return;
    }
    const began = performance.now();
    found = find();
    took = performance.now() - began;
    foundFor = JSON.stringify([cords, cards]);
    foundAt = now;
    aimedFor = for_;
    aims = new Map(cords.map(({ key, a, b }, i) => [key, { points: found[i], a, b }]));
  }
  /** Every cord on its way to the goal, by where its ends are now. */
  function follow(cords, now) {
    held = new Map(
      cords.map((c) => {
        const to = aims.get(c.key),
          away = (k) => ({ x: c[k].x - to[k].x, y: c[k].y - to[k].y }),
          points = (to && stretch(to.points, away('a'), away('b'))) || plain(c.a, c.b),
          h = held.get(c.key) || { points, old: null, slide: null, took: -Infinity };
        // What it leaves goes with its ends too: else they'd hang behind their sockets while it slides over.
        const da = h.a && { x: c.a.x - h.a.x, y: c.a.y - h.a.y },
          db = h.a && { x: c.b.x - h.b.x, y: c.b.y - h.b.y },
          along = (way) => (h.a ? stretch(way, da, db) || plain(c.a, c.b) : way);
        if (h.old) h.old.points = along(h.old.points);
        if (h.to === to && h.points.length === points.length) h.points = points;
        else {
          h.points = along(h.points);
          take(h, points, now);
        }
        return [c.key, Object.assign(h, { a: c.a, b: c.b, to, since: null, lost: false })];
      }),
    );
  }
  function step({ cords, cards, find, now, moving, goal = null }) {
    if (goal) {
      aim(goal, cords, now);
      follow(cords, now);
      active = true;
      return cords.map((c) => shown(held.get(c.key), now));
    }
    aimedFor = '';
    const next = new Map(),
      looking = JSON.stringify([cords, cards]);
    let mustLook = !moving;
    for (const c of cords) {
      const h = held.get(c.key);
      if (!h) {
        mustLook = true;
        continue;
      }
      const da = { x: c.a.x - h.a.x, y: c.a.y - h.a.y },
        db = { x: c.b.x - h.b.x, y: c.b.y - h.b.y };
      const other = !!h.b.side !== !!c.b.side || !!h.a.side !== !!c.a.side; // it arrives or leaves another way now: at a side, or at the top or bottom
      h.a = c.a;
      h.b = c.b;
      if (other || da.x || da.y || db.x || db.y) {
        const points = other ? null : stretch(h.points, da, db);
        h.lost = !points; // it can't reach any more: a new way at once
        if (points) h.points = points;
        else mustLook = true;
        if (h.old && !other) h.old.points = stretch(h.old.points, da, db) || h.old.points;
      }
      next.set(c.key, h);
    }
    if (foundFor !== looking && (mustLook || now - foundAt >= Math.max(CHECK, SPARE * took))) {
      const began = performance.now();
      found = find();
      took = performance.now() - began;
      foundFor = looking;
      foundAt = now;
    }
    const current = foundFor === looking;
    cords.forEach((c, i) => {
      let h = next.get(c.key);
      if (!h) {
        h = { a: c.a, b: c.b, points: found[i], old: null, slide: null, took: -Infinity, since: null, lost: false };
        next.set(c.key, h);
        return;
      }
      if (!current) return;
      if (!moving || h.lost) {
        take(h, found[i], now);
        h.lost = false;
        h.since = null;
        return;
      }
      if (cost(h.points, cards) <= cost(found[i], cards) * WORSE + SLACK) {
        h.since = null;
        return;
      }
      h.since ??= now;
      if (now - h.since >= PATIENCE && now - h.took >= REST) {
        take(h, found[i], now);
        h.since = null;
      }
    });
    held = next;
    active = moving;
    return cords.map((c) => shown(held.get(c.key), now));
  }
  /** What step answers for one cord. */
  function shown(h, now) {
    const points = drawn(h, now);
    let alpha = 1,
      old = null;
    if (h.old) {
      const t = (now - h.old.at) / FADE;
      if (t >= 1) h.old = null;
      else {
        alpha = Math.max(0, t);
        old = { points: h.old.points, alpha: 1 - alpha };
      }
    }
    if (h.old || h.slide) active = true;
    return { points, alpha, old };
  }
  return {
    step,
    busy: () => active,
    /** Start again, as when another board opens. */
    forget() {
      held = new Map();
      foundFor = '';
      aimedFor = '';
      active = false;
    },
    /** Draw each cord where it belongs, with no sliding there, as when the board was far away. The ways found hold as long as nothing has moved. */
    settle() {
      held = new Map();
      aimedFor = '';
      active = false;
    },
    /** Take over a cord from another of these: the one just pulled is the one now plugged in. */
    adopt(key, from, otherKey) {
      const h = from.of(otherKey);
      if (h) held.set(key, { ...h, since: null });
    },
    of: (key) => held.get(key),
  };
}
