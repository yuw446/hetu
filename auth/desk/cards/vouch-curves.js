// Where the arrows of who vouches for whom go on an Invite tree card (invites-vouches.js), without the page.
import { lineOf } from './invites-rules.js';

const BENDS = [30, 50, 80, 110, 140, 190, -30, -50, -80], // how far a curve goes out from the straight line
  ABOVE = 40, // closer than this, one stands about above the other, and the curve goes round on the left
  LETTER = 7, // about how wide a letter of a name is
  STARTS = 9,
  ENDS = 13; // how far from the middle of a dot a curve starts, and its point ends

/** How much a curve from a to b by c lies over dots and names. */
function covers(a, c, b, spots, names) {
  let n = 0;
  for (let t = 0.04; t < 0.97; t += 0.02) {
    const x = (1 - t) ** 2 * a.x + 2 * t * (1 - t) * c[0] + t * t * b.x,
      y = (1 - t) ** 2 * a.y + 2 * t * (1 - t) * c[1] + t * t * b.y;
    for (const [email, o] of spots) {
      if (o !== a && o !== b && Math.hypot(x - o.x, y - o.y) < 13) n += 1;
      else if (
        Math.abs(y - o.y) < 9 &&
        x > o.x + 8 &&
        x < o.x + 24 + Math.min((names.get(email) || '').length, 12) * LETTER
      )
        n += 0.3;
    }
  }
  return n;
}

/**
 * The vouches between people on the tree: [{ from, to, both, across, d }]. Two who vouch for each other share one, with a point at each end (both).
 * across: they came in by different people whom the owner invited. spots: where everyone is (drawingOf); names: what's written there (namesOf).
 */
export function curvesOf(people, vouches, spots, names) {
  const branch = (email) => lineOf(people, email)[1],
    pairs = new Set(vouches.map((v) => `${v.from} ${v.to}`));
  return vouches.flatMap(({ from, to }) => {
    const both = pairs.has(`${to} ${from}`),
      a = spots.get(from),
      b = spots.get(to);
    if (!a || !b || from === to || (both && from > to)) return [];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      far = Math.hypot(dx, dy) || 1,
      mid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const ways =
      Math.abs(dx) < ABOVE
        ? [[Math.min(a.x, b.x) - 26, mid[1]]]
        : BENDS.map((n) => [mid[0] - (dy / far) * n * Math.sign(dx), mid[1] + (Math.abs(dx) / far) * n]);
    let c = ways[0],
      least = Infinity;
    for (const [i, way] of ways.entries()) {
      const n = covers(a, way, b, spots, names) + Math.abs(BENDS[i]) / 400;
      if (n < least) [c, least] = [way, n];
    }
    const off = (p, r) => {
      const l = Math.hypot(c[0] - p.x, c[1] - p.y) || 1;
      return [p.x + ((c[0] - p.x) / l) * r, p.y + ((c[1] - p.y) / l) * r].map((n) => Math.round(n * 10) / 10);
    };
    return [
      {
        from,
        to,
        both,
        across: branch(from) !== branch(to),
        d: `M${off(a, both ? ENDS : STARTS)}Q${c} ${off(b, ENDS)}`,
      },
    ];
  });
}
/** How many of the vouches are drawn, and how many of those are between branches. One line for two counts twice. */
export const countOf = (curves) => {
  const n = (all) => all.reduce((sum, c) => sum + (c.both ? 2 : 1), 0);
  return { all: n(curves), across: n(curves.filter((c) => c.across)) };
};
