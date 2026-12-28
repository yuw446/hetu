// Where everyone goes in the drawing of an Invite tree card (invites.js), without the page. The root is at the top. People who brought
// someone in stand next to each other, and those who didn't hang under each other in short columns, so a big tree stays narrow.
export const DOT = 16,
  ROW = 28;
const LEVEL = 60,
  COL = 132,
  STEM = 18,
  EDGE = 14,
  MOST = 5,
  ROUND = 8;

/** Everyone's own people: Map email → [person], with '' for the root. */
export function kidsOf(people) {
  const kids = new Map([['', []], ...people.map((p) => [p.email, []])]);
  for (const p of people) kids.get(p.by).push(p);
  return kids;
}
/** The way from the root to someone, both included: ['', …, email]. */
export function lineOf(people, email) {
  const at = new Map(people.map((p) => [p.email, p])),
    way = [];
  for (let p = at.get(email); p; p = at.get(p.by)) way.unshift(p.email);
  return ['', ...way];
}
/** How many people came in below someone, however far down. */
export const belowOf = (kids, email) => (kids.get(email) || []).reduce((n, k) => n + 1 + belowOf(kids, k.email), 0);
/** Short names: what's before the @, or the whole address for two who share that. */
export function namesOf(people) {
  const short = (e) => e.slice(0, e.lastIndexOf('@')) || e,
    seen = new Map();
  for (const p of people) seen.set(short(p.email), (seen.get(short(p.email)) || 0) + 1);
  return new Map([
    ['', 'You'],
    ...people.map((p) => [p.email, seen.get(short(p.email)) > 1 ? p.email : short(p.email)]),
  ]);
}

/** A line through these corners, each one rounded. */
function through(points) {
  const at = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  let d = `M${at[0]}`;
  for (let i = 1; i < at.length - 1; i++) {
    const [a, b, c] = [at[i - 1], at[i], at[i + 1]],
      far = (p) => Math.hypot(p[0] - b[0], p[1] - b[1]);
    const near = (p) => {
      const r = Math.min(ROUND, far(a) / 2, far(c) / 2) / far(p);
      return [b[0] + (p[0] - b[0]) * r, b[1] + (p[1] - b[1]) * r];
    };
    d += `L${near(a)}Q${b} ${near(c)}`;
  }
  return `${d}L${at.at(-1)}`;
}

/** The drawing: { width, height, spots: Map email → { x, y, level }, lines: [{ to, d }] }, x and y in the middle of a dot. */
export function drawingOf(people) {
  const kids = kidsOf(people),
    spots = new Map(),
    lines = [];
  /** What hangs from one person: how wide it is, where their own dot goes, and put(x, y, level), which places it all. */
  function block(email) {
    const mine = kids.get(email),
      has = (k) => kids.get(k.email).length > 0,
      leaves = mine.filter((k) => !has(k)),
      many = Math.ceil(leaves.length / MOST),
      items = mine.filter(has).map((k) => {
        const b = block(k.email);
        return {
          w: b.w,
          at: b.at,
          put: (x, y, level, from) => {
            b.put(x, y + LEVEL, level);
            lines.push({
              to: k.email,
              d: through([from, [from[0], y + LEVEL / 2], [x + b.at, y + LEVEL / 2], [x + b.at, y + LEVEL]]),
            });
          },
        };
      });
    for (let c = 0, next = 0; c < many; c++) {
      const some = leaves.slice(next, (next += Math.ceil((leaves.length - next) / (many - c)))),
        in_ = some.length > 1 ? STEM : 0;
      items.push({
        w: COL + in_,
        at: EDGE,
        put: (x, y, level, from) =>
          some.forEach((k, i) => {
            const to = [x + EDGE + in_, y + LEVEL + i * ROW];
            spots.set(k.email, { x: to[0], y: to[1], level });
            lines.push({
              to: k.email,
              d: through([from, [from[0], y + LEVEL / 2], [x + EDGE, y + LEVEL / 2], [x + EDGE, to[1]], to]),
            });
          }),
      });
    }
    let w = 0;
    const starts = items.map((i) => {
      const x = w;
      w += i.w;
      return x;
    });
    const at = items.length ? (starts[0] + items[0].at + starts.at(-1) + items.at(-1).at) / 2 : EDGE;
    return {
      w: Math.max(w, at + COL - EDGE),
      at,
      put: (x, y, level) => {
        spots.set(email, { x: x + at, y, level });
        items.forEach((i, n) => i.put(x + starts[n], y, level + 1, [x + at, y]));
      },
    };
  }
  const all = block('');
  all.put(0, ROW / 2 + 2, 0);
  return { width: all.w, height: Math.max(...[...spots.values()].map((s) => s.y)) + ROW / 2 + 2, spots, lines };
}

/** Where an arrow key goes from someone: up to who invited them, down to the first they brought in, left and right among those invited by the same person. */
export function stepFrom(people, email, key) {
  const kids = kidsOf(people),
    me = people.find((p) => p.email === email);
  if (key === 'ArrowDown') return kids.get(email)?.[0]?.email ?? email;
  if (key === 'Home') return '';
  if (!me) return email;
  if (key === 'ArrowUp') return me.by;
  const row = kids.get(me.by),
    to = row[row.indexOf(me) + (key === 'ArrowLeft' ? -1 : 1)];
  return to ? to.email : email;
}
