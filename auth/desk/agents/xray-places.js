// Where the cards of X-ray's map (xray-map.js) go, by what feeds what, and the way of the cords between them. Only sums: nothing is drawn here.
import { inOrder } from '../boards/arrange.js';

export const CARD = { w: 240, h: 88, x: 272, y: 108 }; // a card with little to say, and from one to the next. A row is as high as the card in it that says most
export const GAP = CARD.y - CARD.h,
  EDGE = 24,
  HEAD = 40;
const PASSES = 12;
const mean = (list) => list.reduce((n, x) => n + x, 0) / list.length;

/** Rows for a column's cards, nearest to what each wants, one to a row, in the order of what they want. */
function rowsFor(ids, wish) {
  const runs = [];
  ids.forEach((id, i) => {
    runs.push({ sum: wish.get(id) - i, n: 1 });
    while (runs.length > 1 && runs.at(-2).sum / runs.at(-2).n > runs.at(-1).sum / runs.at(-1).n) {
      const r = runs.pop();
      runs.at(-1).sum += r.sum;
      runs.at(-1).n += r.n;
    }
  });
  return runs.flatMap((r) => Array(r.n).fill(Math.round(r.sum / r.n))).map((off, i) => off + i);
}
/** One group of cards that cords join: id → { col, row }. What feeds is left of what it feeds, but for the cords that close a circle. */
function group(ids, links) {
  const turn = new Map(
      inOrder(
        ids.map((id) => ({ id })),
        links.map((l) => ({ ...l, weight: 1 })),
      ).map((id, i) => [id, i]),
    ),
    order = [...turn.keys()];
  const on = links.map((l) => (turn.get(l.from) < turn.get(l.to) ? l : { from: l.to, to: l.from })),
    col = new Map();
  for (const id of order) col.set(id, Math.max(0, ...on.filter((l) => l.to === id).map((l) => col.get(l.from) + 1)));
  // What nothing feeds stands right before what it feeds.
  for (const id of order)
    if (!on.some((l) => l.to === id))
      col.set(id, Math.min(...on.filter((l) => l.from === id).map((l) => col.get(l.to))) - 1);
  const cols = Array.from({ length: Math.max(...col.values()) + 1 }, () => []);
  for (const id of ids) cols[col.get(id)].push(id);
  let row = new Map(cols.flatMap((c) => c.map((id, i) => [id, i]))),
    best = null,
    least = Infinity;
  const near = new Map(
    ids.map((id) => [id, on.flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : []))]),
  );
  const cost = () => {
    let n = 0;
    on.forEach((a, i) => {
      n += Math.abs(row.get(a.from) - row.get(a.to));
      for (const b of on.slice(0, i))
        if (
          col.get(a.from) === col.get(b.from) &&
          col.get(a.to) === col.get(b.to) &&
          (row.get(a.from) - row.get(b.from)) * (row.get(a.to) - row.get(b.to)) < 0
        )
          n += 3;
    });
    return n;
  };
  for (let pass = 0; pass <= PASSES; pass++) {
    const now = cost();
    if (now < least) {
      least = now;
      best = new Map(row);
    }
    for (const c of pass % 2 ? cols.toReversed() : cols) {
      const wish = new Map(
        c.map((id) => [id, near.get(id).length ? mean(near.get(id).map((x) => row.get(x))) : row.get(id)]),
      );
      c.sort((a, b) => wish.get(a) - wish.get(b) || row.get(a) - row.get(b));
      rowsFor(c, wish).forEach((r, i) => row.set(c[i], r));
    }
  }
  const top = Math.min(...best.values());
  return new Map(ids.map((id) => [id, { col: col.get(id), row: best.get(id) - top }]));
}
/** Where every card goes: { at: id → { col, row }, loose: the row where the ones without a cord begin, or -1, cols, rows }. ids: in the order they're shown. links: [{ from, to }]. The same board always gets the same places. */
export function placed(ids, links) {
  const there = new Set(ids),
    had = new Set(),
    on = links.filter((l) => {
      const k = `${l.from} ${l.to}`;
      if (l.from === l.to || !there.has(l.from) || !there.has(l.to) || had.has(k)) return false;
      had.add(k);
      return true;
    });
  const of = new Map(ids.map((id) => [id, id])),
    root = (id) => {
      while (of.get(id) !== id) id = of.get(id);
      return id;
    };
  for (const l of on) of.set(root(l.to), root(l.from));
  const groups = new Map();
  for (const id of ids) groups.set(root(id), [...(groups.get(root(id)) || []), id]);
  const at = new Map();
  let rows = 0,
    cols = 1;
  for (const g of [...groups.values()].filter((x) => x.length > 1).sort((a, b) => b.length - a.length)) {
    const mine = group(
      g,
      on.filter((l) => g.includes(l.from)),
    );
    let deep = 0;
    for (const [id, p] of mine) {
      at.set(id, { col: p.col, row: p.row + rows });
      deep = Math.max(deep, p.row + 1);
      cols = Math.max(cols, p.col + 1);
    }
    rows += deep;
  }
  const alone = ids.filter((id) => !at.has(id)),
    wide = Math.max(cols, 4),
    loose = alone.length ? rows : -1;
  alone.forEach((id, i) => at.set(id, { col: i % wide, row: rows + Math.floor(i / wide) }));
  return {
    at,
    loose,
    cols: alone.length ? Math.max(cols, Math.min(wide, alone.length)) : cols,
    rows: rows + Math.ceil(alone.length / wide),
  };
}
/** Where rows of these heights lie: { top, h } for each. loose: the row that has a heading over it, or -1. */
export function rowsOf(heights, loose = -1) {
  let y = HEAD;
  return heights.map((h, i) => {
    if (loose > 0 && i === loose) y += HEAD;
    const top = y;
    y += h + GAP;
    return { top, h };
  });
}
/** Where columns of these widths lie: { left, w } for each. */
export function colsOf(widths) {
  let x = EDGE;
  return widths.map((w) => {
    const left = x;
    x += w + CARD.x - CARD.w;
    return { left, w };
  });
}
const plain = (n, size) => Array(n).fill(size);
/**
 * The way of a cord between two places, as an SVG path. A long one goes between two rows, so it never runs over a card. rows, cols: as rowsOf and colsOf give them. a.inset: how far that card's side is
 * from its column's, when the column is wider than the card. */
export function wayBetween(
  a,
  b,
  rows = rowsOf(plain(Math.max(a.row, b.row) + 1, CARD.h)),
  cols = colsOf(plain(Math.max(a.col, b.col) + 1, CARD.w)),
) {
  const mid = (p) => rows[p.row].top + rows[p.row].h / 2,
    under = (row) => rows[row].top + rows[row].h + GAP / 2,
    on = b.col > a.col,
    side = on ? 0 : 16; // one that goes back is a little lower
  const x1 = cols[a.col].left + (on ? cols[a.col].w : 0),
    x2 = cols[b.col].left + (on ? 0 : cols[b.col].w),
    y1 = mid(a) + side,
    y2 = mid(b) + side,
    from = a.inset ? `M${x1 - (on ? 1 : -1) * a.inset} ${y1}L${x1} ${y1}` : `M${x1} ${y1}`,
    into = b.inset ? `L${x2 + (on ? 1 : -1) * b.inset} ${y2}` : '',
    bend = ((CARD.x - CARD.w) / 2) * (on ? 1 : -1);
  if (Math.abs(b.col - a.col) === 1)
    return `${from}C${x1 + 1.4 * bend} ${y1} ${x2 - 1.4 * bend} ${y2} ${x2} ${y2}${into}`;
  const lane = under(a.row < b.row ? b.row - 1 : a.row > b.row ? b.row : a.row) + (on ? 0 : 4),
    in1 = x1 + 2 * bend,
    in2 = x2 - 2 * bend;
  return `${from}C${in1} ${y1} ${x1} ${lane} ${in1} ${lane}L${in2} ${lane}C${x2} ${lane} ${in2} ${y2} ${x2} ${y2}${into}`;
}
