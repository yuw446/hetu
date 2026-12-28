// Tidying up: where cards go so that a board reads well. What feeds stands above what it feeds, since cords leave a card at
// the bottom and arrive at the top. Cards joined by cords stay together, cords cross as little as they can, and cards with
// no cord go beside the rest. Sizes never change, and which card is left of which stays as it was wherever cords allow it.
// No page in here, only the places, so tests can run it. The same board always gets the same places, and a tidy one stays.
import { portsOf } from '../cords/patch.js';
import { isFolder, parentOf, coverOf, insideOf, frameOf, OUT } from './folder.js';
import { wayOf } from './nest.js';
import { roomOf, GRID, snap } from './space.js';

export const BESIDE = 2 * GRID;
const UNDER = 3 * GRID,
  LANE = GRID,
  APART = 4 * GRID; // between cards, rows, a card and a cord passing it, and groups
const WINDOW = 1.7; // the shape to fill: a window is wider than it's high
const READABLE = 1400; // how high a view may be before its cards get hard to read: about 60%
const up = (v) => Math.ceil(v / GRID) * GRID;
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const byPlace = (a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1);

/** An order in which as few links as can be point back up, so that a circle is cut where it costs least (Eades, Lin and Smyth). */
export function inOrder(boxes, links) {
  const left = new Set(boxes.map((b) => b.id)),
    top = [],
    bottom = [];
  const weigh = (id, here, there) => sum(links, (l) => (l[here] === id && left.has(l[there]) ? l.weight : 0));
  while (left.size) {
    const ids = [...left],
      first = ids.find((id) => !weigh(id, 'to', 'from')),
      last = first ? null : ids.findLast((id) => !weigh(id, 'from', 'to'));
    const id =
      first ??
      last ??
      ids.reduce((a, b) =>
        weigh(b, 'from', 'to') - weigh(b, 'to', 'from') > weigh(a, 'from', 'to') - weigh(a, 'to', 'from') ? b : a,
      );
    if (last) bottom.unshift(id);
    else top.push(id);
    left.delete(id);
  }
  return [...top, ...bottom];
}

/** Which row each box is in: under all that feeds it, and no row much wider than the window's shape asks for. */
function rowsOf(boxes, links) {
  const at = new Map(boxes.map((b) => [b.id, b])),
    order = inOrder(boxes, links),
    turn = new Map(order.map((id, i) => [id, i]));
  const down = links.map((l) =>
    turn.get(l.from) < turn.get(l.to) ? l : { ...l, from: l.to, to: l.from, a: l.b, b: l.a },
  );
  const most = Math.max(
    ...boxes.map((b) => b.w),
    1.5 * Math.sqrt(WINDOW * sum(boxes, (b) => (b.w + BESIDE) * (b.h + UNDER))),
  );
  const row = new Map(),
    wide = [],
    fits = (r, b) => !wide[r] || wide[r] + b.w <= most;
  const put = (b, r) => {
    row.set(b.id, r);
    wide[r] = (wide[r] || 0) + b.w + BESIDE;
  };
  for (const id of order) {
    let r = Math.max(0, ...down.filter((l) => l.to === id).map((l) => row.get(l.from) + 1));
    while (!fits(r, at.get(id))) r++;
    put(at.get(id), r);
  }
  // What nothing feeds stands right over what it feeds, not up at the top.
  for (const id of order.toReversed()) {
    if (down.some((l) => l.to === id)) continue;
    let r = Math.min(...down.filter((l) => l.from === id).map((l) => row.get(l.to))) - 1;
    while (r > row.get(id) && !fits(r, at.get(id))) r--;
    if (r > row.get(id)) {
      wide[row.get(id)] -= at.get(id).w + BESIDE;
      put(at.get(id), r);
    }
  }
  const used = [...new Set(row.values())].sort((a, b) => a - b);
  for (const [id, r] of row) row.set(id, used.indexOf(r));
  return { row, down, count: used.length };
}

/** How many pairs of stretches between two rows cross. */
function crossings(rows, stretches) {
  let n = 0;
  for (let r = 1; r < rows.length; r++) {
    const at = new Map([...rows[r - 1], ...rows[r]].map((b, i) => [b, i])),
      here = stretches[r].map((s) => [at.get(s.from) + s.a / 1e5, at.get(s.to) + s.b / 1e5]);
    for (let i = 0; i < here.length; i++)
      for (let j = 0; j < i; j++) if ((here[i][0] - here[j][0]) * (here[i][1] - here[j][1]) < 0) n++;
  }
  return n;
}
const median = (list) => {
  const s = list.toSorted((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The places nearest to what each of a row wants, with room between them, and the row in its order. */
function spread(row, wish) {
  const from = [];
  let x = 0;
  row.forEach((b, i) => {
    from.push(x);
    const next = row[i + 1];
    x += b.w + (b.pass || next?.pass ? LANE : BESIDE);
  });
  const runs = [];
  row.forEach((b, i) => {
    runs.push({ sum: wish[i] - from[i], n: 1 });
    while (runs.length > 1 && runs.at(-2).sum / runs.at(-2).n > runs.at(-1).sum / runs.at(-1).n) {
      const r = runs.pop();
      runs.at(-1).sum += r.sum;
      runs.at(-1).n += r.n;
    }
  });
  const off = runs.flatMap((r) => Array(r.n).fill(snap(r.sum / r.n)));
  row.forEach((b, i) => {
    b.left = from[i] + off[i];
  });
}

/** One group of boxes joined by links, as rows of { boxes, h, gap, cords }: gap is the room above it, and cords how many cross that. */
function group(boxes, links) {
  const { row, down, count } = rowsOf(boxes, links),
    rows = Array.from({ length: count }, () => []),
    stretches = rows.map(() => []);
  const mine = new Map(boxes.map((b) => [b.id, { ...b, mid: b.x + b.w / 2 }]));
  for (const b of mine.values()) rows[row.get(b.id)].push(b);
  // A link past a row keeps a lane free there, so its cord goes between the cards.
  for (const l of down) {
    const a = mine.get(l.from),
      b = mine.get(l.to),
      r0 = row.get(l.from),
      r1 = row.get(l.to);
    let last = a,
      port = l.a;
    for (let r = r0 + 1; r <= r1; r++) {
      const next =
        r === r1
          ? b
          : {
              id: `${l.from} ${l.to} ${l.a} ${l.b} ${r}`,
              pass: true,
              w: 0,
              h: 0,
              mid: a.x + l.a + (b.x + l.b - a.x - l.a) * ((r - r0) / (r1 - r0)),
            };
      if (r < r1) rows[r].push(next);
      stretches[r].push({ from: last, to: next, a: port, b: r === r1 ? l.b : 0, tags: !!l.tags });
      last = next;
      port = 0;
    }
  }
  for (const r of rows) r.sort((a, b) => a.mid - b.mid || (a.id < b.id ? -1 : 1));

  // Each row by the middle of what it's joined to, down and up again. The order it had stays unless another has fewer crossings.
  let best = rows.map((r) => [...r]),
    least = crossings(best, stretches);
  for (let pass = 0; least && pass < 12; pass++) {
    const down = pass % 2 === 0;
    for (let k = 1; k < count; k++) {
      const r = down ? k : count - 1 - k,
        other = new Map(rows[down ? r - 1 : r + 1].map((b, i) => [b, i]));
      const wish = new Map(
        rows[r].map((b, i) => {
          const near = down
            ? stretches[r].filter((s) => s.to === b).map((s) => other.get(s.from) + s.a / 1e5)
            : stretches[r + 1].filter((s) => s.from === b).map((s) => other.get(s.to) + s.b / 1e5);
          return [b, near.length ? sum(near, (n) => n) / near.length : i];
        }),
      );
      rows[r].sort((a, b) => wish.get(a) - wish.get(b));
    }
    // Then two neighbours at a time, while that helps: only their own cords can cross more or less for it.
    for (let better = true, turns = 0; better && turns < 20; turns++) {
      better = false;
      rows.forEach((r, k) => {
        const near = [
          [rows[k - 1], stretches[k], 'to', 'from', 'a'],
          [rows[k + 1], stretches[k + 1], 'from', 'to', 'b'],
        ]
          .filter(([other]) => other)
          .map(([other, list, here, there, port]) => {
            const at = new Map(other.map((b, i) => [b, i])),
              ends = new Map(r.map((b) => [b, []]));
            for (const s of list) ends.get(s[here]).push(at.get(s[there]) + s[port] / 1e5);
            return ends;
          });
        for (let i = 1; i < r.length; i++) {
          let gain = 0;
          for (const ends of near)
            for (const p of ends.get(r[i - 1])) for (const q of ends.get(r[i])) gain += Math.sign(p - q);
          if (gain > 0) {
            [r[i - 1], r[i]] = [r[i], r[i - 1]];
            better = true;
          }
        }
      });
    }
    const n = crossings(rows, stretches);
    if (n < least) {
      least = n;
      best = rows.map((r) => [...r]);
    }
  }

  // Across: each card where its cords run straight, as far as its neighbours leave room.
  for (const r of best)
    spread(
      r,
      r.map(() => 0),
    );
  for (let pass = 0; pass < 10; pass++)
    for (let k = 0; k < count; k++) {
      const r = pass % 2 ? count - 1 - k : k;
      const above = (b) => stretches[r].filter((s) => s.to === b).map((s) => s.from.left + s.a - s.b),
        below = (b) => (stretches[r + 1] || []).filter((s) => s.from === b).map((s) => s.to.left + s.b - s.a);
      spread(
        best[r],
        best[r].map((b) => {
          const near = pass % 2 ? below(b) : above(b),
            any = near.length ? near : pass % 2 ? above(b) : below(b);
          return any.length ? median(any) : b.left;
        }),
      );
    }
  // Down: a row is as high as its highest card, and cords that go across have room between the rows, as have a wireless cord's two tags.
  return best.map((r, i) => ({
    boxes: r.filter((b) => !b.pass),
    h: Math.max(...r.map((b) => b.h)),
    cords: stretches[i].length,
    gap: i
      ? UNDER +
        (stretches[i].some((s) => s.tags) ? GRID : 0) +
        GRID *
          Math.min(
            4,
            Math.ceil(Math.max(0, stretches[i].filter((s) => s.from.left + s.a !== s.to.left + s.b).length - 3) / 4),
          )
      : 0,
  }));
}

/**
 * A group's places, from 0, 0: { at: id → { x, y }, w, h }. In most columns at most, like a text in a newspaper, as even as
 * can be. A new column begins only where a single cord goes on, which then runs up between the two.
 */
function columns(rows, most) {
  const high = (from, to) => sum(rows.slice(from, to), (r) => r.h + r.gap) - rows[from].gap;
  let best = { h: Infinity };
  const cut = (from, cuts, tallest) => {
    const h = Math.max(tallest, high(from, rows.length));
    if (h < best.h) best = { h, cuts };
    if (cuts.length + 1 < most)
      for (let i = from + 1; i < rows.length; i++)
        if (rows[i].cords === 1 && high(from, i) < best.h) cut(i, [...cuts, i], Math.max(tallest, high(from, i)));
  };
  cut(0, [], 0);
  const at = new Map(),
    starts = [0, ...best.cuts];
  let x = 0;
  starts.forEach((from, k) => {
    const mine = rows.slice(from, starts[k + 1]),
      left = Math.min(...mine.flatMap((r) => r.boxes.map((b) => b.left)));
    let y = 0;
    mine.forEach((r, i) => {
      if (i) y += r.gap;
      for (const b of r.boxes) at.set(b.id, { x: x + b.left - left, y });
      y += r.h;
    });
    x += Math.max(...mine.flatMap((r) => r.boxes.map((b) => b.left + b.w))) - left + APART;
  });
  return { at, w: x - APART, h: best.h };
}

/** Things next to each other from the left, in rows no wider than wide. Answers their places and how much room they take. */
function shelves(things, wide, gap) {
  const at = [];
  let x = 0,
    y = 0,
    high = 0,
    w = 0;
  for (const t of things) {
    if (x && x + t.w > wide) {
      x = 0;
      y += high + gap;
      high = 0;
    }
    at.push({ x, y });
    w = Math.max(w, x + t.w);
    high = Math.max(high, t.h);
    x += t.w + gap;
  }
  return { at, w, h: y + high };
}
/** How small a view has to be to show all of it. */
const small = (r) => Math.max(r.w / WINDOW, r.h);
/** Of all widths these could go in, the one that shows them largest. */
function packed(things, gap, better = small) {
  let best = null;
  for (let i = 0; i < things.length; i++)
    for (let j = i, w = -gap; j < things.length; j++) {
      w += things[j].w + gap;
      const s = shelves(things, w, gap);
      if (!best || better(s) < better(best) - 1) best = s;
    }
  return best || { at: [], w: 0, h: 0 };
}
/** The order things are read in: those that begin about as high are a row, from the left. */
function reading(things) {
  const left = things.toSorted(byPlace),
    out = [];
  while (left.length) {
    const first = left[0],
      row = left.filter((t) => t.y < first.y + first.h / 2);
    out.push(...row.toSorted((a, b) => a.x - b.x || byPlace(a, b)));
    for (const t of row) left.splice(left.indexOf(t), 1);
  }
  return out;
}

/**
 * Places for boxes joined by links. boxes: [{ id, x, y, w, h }]; x and y only say how they lay before. links: [{ from, to,
 * weight?, a?, b?, tags? }], a and b how far from the boxes' left the cord leaves and arrives, tags for one drawn as a tag at each
 * end; circles are fine.
 * Answers { at: id → { x, y }, w, h }, on the grid from 0, 0.
 */
export function arrange(boxes, links) {
  const here = boxes.map((b) => ({ ...b, x: b.x || 0, y: b.y || 0, w: up(b.w), h: up(b.h) })).sort(byPlace),
    ids = new Map(here.map((b) => [b.id, b]));
  const cords = links
    .filter((l) => l.from !== l.to && ids.has(l.from) && ids.has(l.to))
    .map((l) => ({ weight: 1, a: GRID, b: GRID, ...l }))
    .sort(
      (p, q) =>
        byPlace(ids.get(p.from), ids.get(q.from)) || p.a - q.a || byPlace(ids.get(p.to), ids.get(q.to)) || p.b - q.b,
    );
  const seen = new Set(),
    groups = [],
    loose = [];
  for (const b of here) {
    if (seen.has(b.id)) continue;
    const all = new Set([b.id]); // a Set goes on over what's added to it on the way
    for (const id of all)
      for (const l of cords) {
        if (l.from === id) all.add(l.to);
        if (l.to === id) all.add(l.from);
      }
    for (const id of all) seen.add(id);
    const mine = here.filter((x) => all.has(x.id));
    if (mine.length === 1) {
      loose.push(b);
      continue;
    }
    groups.push({
      id: b.id,
      x: Math.min(...mine.map((m) => m.x)),
      y: Math.min(...mine.map((m) => m.y)),
      rows: group(
        mine,
        cords.filter((l) => all.has(l.from)),
      ),
    });
  }
  // Highest first, so that their rows are even.
  loose.sort((a, b) => b.h - a.h || b.w - a.w || byPlace(a, b));
  // A chain runs straight down while that can still be read in a window, and goes on in a next column only when that shows much more.
  let best = null;
  for (let most = 1; most <= 4 && (!best || small(best) > READABLE); most++) {
    const way = together(
      groups.map((g) => ({ ...g, ...columns(g.rows, sum(g.rows, (r) => r.h + r.gap) > READABLE ? most : 1) })),
      loose,
    );
    if (!best || small(way) < small(best) * 0.8) best = way;
  }
  return best;
}
/** All groups and the cards without cords, as one block: { at, w, h }. */
function together(groups, loose) {
  const order = reading(groups),
    main = packed(order, APART),
    at = new Map();
  order.forEach((g, i) => {
    for (const [id, p] of g.at) at.set(id, { x: main.at[i].x + p.x, y: main.at[i].y + p.y });
  });
  if (!loose.length) return { at, w: main.w, h: main.h };
  // The cards without cords go at the right of the rest or under it, whichever shows more.
  const beside = (s) => ({ x: main.w + APART, y: 0, w: main.w + APART + s.w, h: Math.max(main.h, s.h) }),
    under = (s) => ({ x: 0, y: main.h + APART, w: Math.max(main.w, s.w), h: main.h + APART + s.h });
  const ways = groups.length
    ? [beside, under].map((way) => {
        const s = packed(loose, BESIDE, (r) => small(way(r)));
        return { s, ...way(s) };
      })
    : [packed(loose, BESIDE)].map((s) => ({ s, x: 0, y: 0, w: s.w, h: s.h }));
  const way = ways.reduce((a, b) => (small(b) < small(a) - 1 ? b : a));
  loose.forEach((b, i) => at.set(b.id, { x: way.x + way.s.at[i].x, y: way.y + way.s.at[i].y }));
  return { at, w: way.w, h: way.h };
}

/** The spot for a w × h block nearest to x, y that keeps clear of the boxes taken. */
export function clearSpot(taken, x, y, w, h, gap) {
  const clash = (a, b) =>
    taken.some((t) => a < t.x + t.w + gap && a + w + gap > t.x && b < t.y + t.h + gap && b + h + gap > t.y);
  const xs = [x, ...taken.flatMap((t) => [up(t.x + t.w + gap), -up(w + gap - t.x)])],
    ys = [y, ...taken.flatMap((t) => [up(t.y + t.h + gap), -up(h + gap - t.y)])];
  return xs
    .flatMap((a) => ys.map((b) => ({ x: a, y: b })))
    .filter((s) => !clash(s.x, s.y))
    .reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
}

/** How far a port is from the left of its card, before the page has said. */
const usualPort = (layout) => (id, side, name) =>
  GRID +
  2 *
    GRID *
    Math.max(
      0,
      portsOf(layout.panes.find((p) => p.id === id))[side].findIndex((x) => x.name === name),
    );

function once(layout, { only, within, avoid, portAt }) {
  const l = { ...layout, panes: layout.panes.map((p) => ({ ...p })) },
    usual = usualPort(l),
    port = portAt || usual,
    one = (id) => l.panes.find((p) => p.id === id);
  const box = (p) => {
    const { x, y, w, h } = isFolder(p) && p.open ? frameOf(l, p.id) : roomOf(p);
    return { id: p.id, x, y, w, h };
  };
  /** Tidy the cards right on the board (home: null) or right in one folder. What's in the folders among them first. */
  const inside = (home) => {
    const items = l.panes.filter((p) => p.id !== OUT && (parentOf(l, p)?.id ?? null) === home);
    for (const p of items) if (isFolder(p) && !p.board && (p.open || !only)) inside(p.id);
    const mine = only ? items.filter((p) => only.has(p.id)) : items;
    if (!mine.length || (only && mine.length < 2)) return;
    const ids = new Set(mine.map((p) => p.id)),
      boxes = mine.map(box),
      left = new Map(boxes.map((b) => [b.id, b.x]));
    // A cord goes to whatever stands here for its card: the card itself, or the folder it's in. It's plugged in where the card shows it.
    const stands = (id) => {
      for (let p = one(id); p; p = parentOf(l, p)) if (ids.has(p.id)) return p.id;
      return null;
    };
    const plug = (id, side, name) => {
      let shown = one(id);
      for (let f = parentOf(l, shown); f && f.id !== home; f = parentOf(l, f)) if (!f.open) shown = f;
      return shown.x + (coverOf(l, shown) ? usual : port)(id, side, name) - left.get(stands(id)); // the page only knows what's in sight
    };
    const links = l.cables
      .map((c) => ({ c, from: stands(c.from), to: stands(c.to) }))
      .filter((x) => x.from && x.to && x.from !== x.to)
      .map(({ c, from, to }) => ({
        from,
        to,
        a: plug(c.from, 'out', c.out),
        b: plug(c.to, 'in', c.in),
        tags: !!c.wireless,
      }));
    const to = arrange(boxes, links),
      x = snap(Math.min(...boxes.map((b) => b.x))),
      y = snap(Math.min(...boxes.map((b) => b.y)));
    // Clear of what stays where it is: the cards not chosen, and anything else that's in the way.
    const chosen = (p) => {
      for (let q = p; q; q = parentOf(l, q)) if (ids.has(q.id)) return true;
      return false;
    };
    const still = only
      ? l.panes
          .filter(
            (p) =>
              p.id !== OUT &&
              !coverOf(l, p) &&
              !chosen(p) &&
              !(isFolder(p) && p.open && insideOf(l, p.id).some(chosen)),
          )
          .map(box)
      : [];
    // Folded, there's nothing in the way: its cards begin where the folder is, which is where it opens.
    const folder = home && one(home),
      spot =
        folder && !folder.open
          ? { x: snap(folder.x), y: snap(folder.y) }
          : clearSpot([...still, ...avoid], x, y, to.w, to.h, home ? APART : BESIDE);
    for (const b of boxes) {
      const p = one(b.id),
        dx = spot.x + to.at.get(b.id).x - b.x,
        dy = spot.y + to.at.get(b.id).y - b.y;
      // What's in a board card is where that board has it (nest.js).
      for (const q of [p, ...(isFolder(p) ? insideOf(l, p.id).filter((x) => wayOf(x.id) === wayOf(p.id)) : [])]) {
        q.x += dx;
        q.y += dy;
      }
    }
  };
  if (within) for (const id of within) inside(id);
  else inside(null);
  return l;
}
/**
 * A board tidied up: pane id → { x, y }, for the panes that move. only: a Set of pane ids, to tidy just those among the rest.
 * within: the ids of folders, to tidy only what's in those. avoid: boxes to keep clear of. portAt(card, side, port): how far a port is from the left of the card that shows it.
 * The cards in a folder are tidied too, those of a folded one from where the folder is; with only, a folded one moves with what's in it as it lies.
 */
export function tidied(layout, { only = null, within = null, avoid = [], portAt = null } = {}) {
  let now = layout;
  for (let i = 0; i < 6; i++) {
    // until tidying it again changes nothing, so that a tidy board is left alone
    const next = once(now, { only, within, avoid, portAt }),
      same = next.panes.every((p, k) => p.x === now.panes[k].x && p.y === now.panes[k].y);
    now = next;
    if (same) break;
  }
  const was = new Map(layout.panes.map((p) => [p.id, p]));
  return new Map(
    now.panes.filter((p) => p.x !== was.get(p.id).x || p.y !== was.get(p.id).y).map((p) => [p.id, { x: p.x, y: p.y }]),
  );
}
