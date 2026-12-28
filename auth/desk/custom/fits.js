// The shape of a card's data: the names in it and what kind each is, never what's in them. With it Hetu can say what no longer fits, when an older save
// meets other code (card-versions.js) or when something else than before comes in through a cord (made-fits.js). The server uses it too (src/custom/made-saves.js).
//
// A shape is { k: kinds seen, n: { name: shape }, i: the shape of what a list holds, o: not always there, m: a list by name, x: not looked at any further }.
// Names can be someone's own, as in { "Basil": 3 }, so a group that looks like a list by name keeps none of them. No shape goes to an agent, a log or a list.

export const NAMES = 200, // in one shape
  DEEP = 4,
  ITEMS = 50, // of a list looked at
  BY_NAME = 24; // a group with more names than this is a list by name
const KINDS = ['text', 'number', 'yes or no', 'list', 'group', 'nothing'];
const NAME = /^[A-Za-z_$][\w$-]{0,39}$/;

const kindOf = (x) =>
  x === null || x === undefined
    ? 'nothing'
    : Array.isArray(x)
      ? 'list'
      : { string: 'text', number: 'number', boolean: 'yes or no' }[typeof x] || 'group';
/** Names that belong to what's in the data and not to the code: ids, dates, words with spaces, or many of them. */
export const byName = (names) => names.length > BY_NAME || names.some((n) => !NAME.test(n) || /\d.*\d.*\d/.test(n));

/** The shape of some data. most: how many names at most. */
export function shapeOf(data, most = NAMES) {
  let left = most;
  const look = (x, deep) => {
    const k = kindOf(x),
      s = { k: [k] };
    if (k !== 'list' && k !== 'group') return s;
    if (deep >= DEEP) return { ...s, x: true };
    if (k === 'list') {
      const i = together(x.slice(0, ITEMS), deep);
      return i ? { ...s, i } : s;
    }
    const names = Object.keys(x);
    if (byName(names)) {
      const i = together(
        names.slice(0, ITEMS).map((n) => x[n]),
        deep,
      );
      return { ...s, m: true, ...(i ? { i } : {}) };
    }
    if (names.length > left) return { ...s, x: true };
    left -= names.length;
    s.n = named(names.map((n) => [n, look(x[n], deep + 1)]));
    return s;
  };
  // The things in a list are alike, so their names count once: each is looked at with the same room.
  const together = (all, deep) => {
    const room = left;
    let shape = null,
      least = left;
    for (const x of all) {
      left = room;
      const s = look(x, deep + 1);
      least = Math.min(least, left);
      shape = shape ? merged(shape, s) : s;
    }
    left = least;
    return shape;
  };
  // The values for a shape of screen (KEY in cards/shape-rules.js) have the same names. No import for that: this file also runs in a card's page (src/custom/saved-part.js).
  if (data && typeof data === 'object' && Object.hasOwn(data, 'hetu:shapes')) {
    const { 'hetu:shapes': _, ...shared } = data;
    return look(Object.keys(shared).length ? shared : null, 0);
  }
  return look(data, 0);
}
const named = (pairs) => {
  const n = Object.create(null);
  for (const [k, v] of pairs) n[k] = v;
  return n;
};
/** A group as a list by name: what its names hold, together, and no names. */
const unnamed = (s) => {
  if (s.m || !s.n) return s;
  const { n, ...rest } = s,
    i = Object.values(n).reduce((a, b) => (a ? merged(a, b) : b), null);
  if (!i) return { ...rest, m: true };
  const { o: _, ...one } = i;
  return { ...rest, m: true, i: one };
};
/** Two shapes of the same thing as one: every kind seen, and a name that one of them lacks isn't always there. */
export function merged(a, b) {
  const s = { k: KINDS.filter((k) => a.k.includes(k) || b.k.includes(k)) };
  if (a.o || b.o) s.o = true;
  if (a.x || b.x) s.x = true;
  if (a.m || b.m) {
    a = unnamed(a);
    b = unnamed(b);
    s.m = true;
  }
  if (a.i || b.i) s.i = a.i && b.i ? merged(a.i, b.i) : a.i || b.i;
  if (!s.m && (a.n || b.n)) {
    // One of them wasn't a group at all: that says nothing about which names a group has.
    if (!a.n || !b.n) s.n = a.n || b.n;
    else
      s.n = named(
        [...new Set([...Object.keys(a.n), ...Object.keys(b.n)])].map((k) => [
          k,
          a.n[k] && b.n[k] ? merged(a.n[k], b.n[k]) : { ...(a.n[k] || b.n[k]), o: true },
        ]),
      );
    if (byName(Object.keys(s.n))) return unnamed(s);
  }
  return s;
}

/** What's different in one shape from what's known: { kinds: [{ name, was, now }], gone: [name], more: [name] }. was: the kinds known, now: those it has. Only a name that was
 *  always there is gone. Nothing (null) fits everywhere, since that's how code says "not yet". all: known is stated (schema.js), so a name that only some things in a list lack is gone too. */
export function differs(known, now, all = false) {
  const out = { kinds: [], gone: [], more: [] };
  const look = (a, b, at) => {
    const real = (s) => s.k.filter((k) => k !== 'nothing'),
      was = real(a),
      has_ = real(b);
    if (was.length && has_.some((k) => !was.includes(k)))
      return void out.kinds.push({ name: at.join(' › '), was, now: has_ });
    if (a.m || b.m) {
      a = unnamed(a);
      b = unnamed(b);
    }
    if (a.i && b.i) look(a.i, b.i, [...at, 'each']);
    if (!a.n || !b.n) return;
    for (const k of Object.keys(a.n))
      if (b.n[k] && !(all && b.n[k].o && !a.n[k].o)) look(a.n[k], b.n[k], [...at, k]);
      else if (!a.n[k].o && !b.x) out.gone.push([...at, k].join(' › '));
    if (!a.x) for (const k of Object.keys(b.n)) if (!a.n[k]) out.more.push([...at, k].join(' › '));
  };
  look(known, now, []);
  return out;
}

/** A shape that was kept, read again, or null when it isn't one: only what belongs in it. */
export function readShape(x, deep = 0) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.k) || deep > DEEP + 1) return null;
  const s = { k: KINDS.filter((k) => x.k.includes(k)) };
  if (!s.k.length) return null;
  for (const f of ['o', 'x', 'm']) if (x[f] === true) s[f] = true;
  const i = x.i && readShape(x.i, deep + 1);
  if (i) s.i = i;
  if (x.n && typeof x.n === 'object' && !s.m) {
    const names = Object.keys(x.n);
    if (byName(names)) return null;
    s.n = named(names.map((k) => [k, readShape(x.n[k], deep + 1)]).filter(([, v]) => v));
  }
  return s;
}

const A = {
  'text': 'text',
  'number': 'a number',
  'yes or no': 'a yes or no',
  'list': 'a list',
  'group': 'a group',
  'nothing': 'nothing',
};
const kinds = (all) => all.map((k) => A[k]).join(' or '),
  few = (names, most = 3) =>
    `${names
      .slice(0, most)
      .map((n) => `“${n}”`)
      .join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`;
/** What's of another kind, a sentence each, at most three: "“stack” is text, and was a list." is(now, was): the rest of the sentence. */
export const ofAnotherKind = (d, is) => [
  ...d.kinds.slice(0, 3).map((x) => `${x.name ? `“${x.name}”` : 'All of it'} ${is(kinds(x.now), kinds(x.was))}`),
  ...(d.kinds.length > 3 ? [`${d.kinds.length - 3} more are of another kind.`] : []),
];
export { few };
