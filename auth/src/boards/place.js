// Where the cards of a map go: in rows, wide rather than tall, on the board's grid. What asks stands above what it asks, as far
// as that goes: things that ask each other in a circle can't all stand above one another. Nothing here knows what the parts
// are, and the same map always lands the same way.

const GRID = 24;
export const CARD = { w: 312, h: 240 };
const GAP = { x: 48, y: 96 }; // room for the cords between cards
const FRAME = { pad: GRID, top: 3 * GRID }; // an open folder's frame (desk/boards/folder.js)
const APART = 96; // between groups
const WIDE = 1.7; // a window's shape
export const STEP = { x: CARD.w + GAP.x, y: CARD.h + GAP.y };

/** An order with as few links as possible pointing back up (Eades, Lin and Smyth's), so a circle is cut where it costs least. */
function inOrder(ids, links) {
  const left = new Set(ids),
    top = [],
    bottom = [];
  const sum = (id, here, there) =>
    links.reduce((n, l) => n + (l[here] === id && left.has(l[there]) && l.from !== l.to ? l.weight : 0), 0);
  while (left.size) {
    for (let more = true; more;) {
      more = false;
      for (const id of [...left].reverse())
        if (left.has(id) && !sum(id, 'from', 'to') && sum(id, 'to', 'from')) {
          bottom.unshift(id);
          left.delete(id);
          more = true;
        }
      for (const id of [...left])
        if (!sum(id, 'to', 'from') && sum(id, 'from', 'to')) {
          top.push(id);
          left.delete(id);
          more = true;
        }
    }
    // Joined to nothing that's left: after the rest.
    const rest = [...left].filter((id) => sum(id, 'from', 'to') || sum(id, 'to', 'from'));
    if (!rest.length) {
      top.push(...left);
      break;
    }
    const score = (id) => sum(id, 'from', 'to') - sum(id, 'to', 'from');
    const next = rest.reduce((a, b) => (score(b) > score(a) ? b : a));
    top.push(next);
    left.delete(next);
  }
  return [...top, ...bottom];
}

/** Rows of ids, at most cols in each: everything under what asks it. With too many rows, the weakest links stop counting. */
function rowsOf(ids, links, cols) {
  const order = inOrder(ids, links),
    at = new Map(order.map((id, i) => [id, i])),
    most = Math.ceil(ids.length / cols);
  let down = links.filter((l) => at.get(l.from) < at.get(l.to)).sort((a, b) => b.weight - a.weight);
  for (;;) {
    const row = new Map(),
      rows = [];
    for (const id of order) {
      let r = 0;
      for (const l of down) if (l.to === id && row.has(l.from)) r = Math.max(r, row.get(l.from) + 1);
      while ((rows[r] ||= []).length >= cols) r++;
      rows[r].push(id);
      row.set(id, r);
    }
    if (rows.length <= most || !down.length) return rows;
    down = down.slice(0, Math.floor(down.length * 0.8));
  }
}

/** A column for each card of a row: near what it's joined to in the rows already placed, and no two in one. */
function columns(rows, links, cols) {
  const col = new Map();
  for (const row of rows) {
    const wish = new Map(
      row.map((id, i) => {
        let sum = 0,
          n = 0;
        for (const l of links) {
          const other = l.to === id ? l.from : l.from === id ? l.to : null;
          if (col.has(other)) {
            sum += col.get(other) * l.weight;
            n += l.weight;
          }
        }
        return [id, n ? sum / n : ((i + 0.5) * cols) / row.length - 0.5];
      }),
    );
    const sorted = [...row].sort((a, b) => wish.get(a) - wish.get(b) || row.indexOf(a) - row.indexOf(b));
    // The places that together lie nearest to what each wants, kept in that order.
    const best = Array.from({ length: sorted.length + 1 }, () => new Array(cols + 1).fill(Infinity));
    best[0].fill(0);
    for (let i = 1; i <= sorted.length; i++)
      for (let c = 1; c <= cols; c++)
        best[i][c] = Math.min(best[i][c - 1], best[i - 1][c - 1] + (c - 1 - wish.get(sorted[i - 1])) ** 2);
    for (let i = sorted.length, c = cols; i > 0; c--) if (best[i][c] !== best[i][c - 1]) col.set(sorted[--i], c - 1);
  }
  return col;
}

/** One group's cards, from 0, 0: { at: id → { x, y }, w, h }. */
function block(ids, links, cols) {
  const mine = links.filter((l) => ids.includes(l.from) && ids.includes(l.to)),
    rows = rowsOf(ids, mine, cols),
    col = columns(rows, mine, cols);
  const least = Math.min(...col.values()),
    at = new Map();
  rows.forEach((row, r) => {
    for (const id of row) at.set(id, { x: (col.get(id) - least) * STEP.x, y: r * STEP.y });
  });
  return { at, w: (Math.max(...col.values()) - least) * STEP.x + CARD.w, h: (rows.length - 1) * STEP.y + CARD.h };
}
const across = (n) => Math.min(n, Math.max(1, Math.round(Math.sqrt((n * STEP.y * WIDE) / STEP.x))));

/**
 * parts: [{ key, group? }]; links: [{ from, to, weight? }]; groups: [{ key }], each an open folder with a frame.
 * Answers { cards: key → { x, y }, frames: group key → { x, y, w, h } }.
 */
export function place({ parts, links, groups = [] }) {
  const strong = links.map((l) => ({ from: l.from, to: l.to, weight: l.weight || 1 }));
  const inside = (g) => parts.filter((p) => p.group === g.key).map((p) => p.key),
    framed = groups.filter((g) => inside(g).length);
  const home = new Map(framed.flatMap((g) => inside(g).map((k) => [k, `g ${g.key}`])));
  const loose = parts.map((p) => p.key).filter((k) => !home.has(k));
  if (!framed.length)
    return { cards: loose.length ? block(loose, strong, across(loose.length)).at : new Map(), frames: new Map() };

  // The frames first, beside each other in rows as tall as each other, then the cards that are in none.
  const outer = strong
    .map((l) => ({ from: home.get(l.from), to: home.get(l.to), weight: l.weight }))
    .filter((l) => l.from && l.to && l.from !== l.to);
  const order = inOrder(
    framed.map((g) => `g ${g.key}`),
    outer,
  ).map((id) => framed.find((g) => `g ${g.key}` === id));
  let best = null;
  for (let perRow = 1; perRow <= order.length; perRow++)
    for (const spread of [0.7, 1, 1.4]) {
      const cards = new Map(),
        frames = new Map();
      let y = 0,
        w = 0;
      for (let i = 0; i < order.length; i += perRow) {
        let x = 0,
          tall = 0;
        for (const g of order.slice(i, i + perRow)) {
          const ids = inside(g),
            b = block(ids, strong, Math.max(1, Math.min(ids.length, Math.round(across(ids.length) * spread)))),
            f = { x, y, w: b.w + 2 * FRAME.pad, h: b.h + FRAME.top + FRAME.pad };
          frames.set(g.key, f);
          for (const [id, at] of b.at) cards.set(id, { x: x + FRAME.pad + at.x, y: y + FRAME.top + at.y });
          x += f.w + APART;
          tall = Math.max(tall, f.h);
        }
        w = Math.max(w, x - APART);
        y += tall + APART;
      }
      if (loose.length) {
        // Each under what it's joined to most, on one line of columns across the whole width.
        const cols = Math.max(1, Math.floor((w + GAP.x) / STEP.x)),
          step = cols > 1 ? Math.floor((w - CARD.w) / (cols - 1) / GRID) * GRID : STEP.x;
        const middle = (k) => {
          let sum = 0,
            n = 0;
          for (const l of strong) {
            const o = l.to === k ? l.from : l.from === k ? l.to : null;
            if (cards.has(o) && home.has(o)) {
              sum += cards.get(o).x * l.weight;
              n += l.weight;
            }
          }
          return n ? sum / n : 0;
        };
        const sorted = [...loose].sort((a, b) => middle(a) - middle(b) || loose.indexOf(a) - loose.indexOf(b));
        for (let i = 0; i < sorted.length; i += cols) {
          const row = sorted.slice(i, i + cols),
            gap = row.length > 1 ? Math.min(step * Math.floor((cols - 1) / (row.length - 1)), 3 * STEP.x) : 0;
          row.forEach((k, j) => cards.set(k, { x: j * gap, y }));
          y += STEP.y;
        }
      }
      const h = y - APART,
        scale = Math.max(w / WIDE, h); // how small it has to be drawn to fit a window
      if (!best || scale < best.scale) best = { cards, frames, scale };
    }
  return best;
}
