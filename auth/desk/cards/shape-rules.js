// Values for a screen's shape: how a page looks on a phone held upright, or at a ratio of their own, beside how it looks on a wide screen. No page in here, only the
// rules, for the desk, for the server and for the page a Website card puts online (src/site/page.js has the few lines it needs of its own).
//
// Wide is the shared value: every shape uses it until it has its own. A card's own values are kept in what the card saved, under one name:
//   { focus: 0.83, blur: 0.35, 'hetu:shapes': { upright: { focus: 0.42 } } }
// so undo, older saves, copies and board files have them too. They go by the names the card saves under, whether that's a slider, a list or a place on the picture.
// The card's code never sees that name: it starts with the shape's values laid over the shared ones (seenIn), and what it saves is put back in its place (savedIn).
export const KEY = 'hetu:shapes';
export const WIDE = { id: '', name: 'Wide', ratio: 16 / 9 },
  UPRIGHT = { id: 'upright', name: 'Upright', ratio: 9 / 19.5 };
/** What the + beside the shapes offers besides one of their own. */
export const KNOWN = [
  { id: '3:4', name: 'iPad' },
  { id: '1:1', name: 'Square' },
  { id: '2.39:1', name: 'Film' },
  { id: '9:16', name: 'Story' },
];
export const MOST = 6; // shapes a page has besides Wide and Upright
const RATIO = /^(\d{1,4}(?:\.\d{1,2})?):(\d{1,4}(?:\.\d{1,2})?)$/,
  FARTHEST = 10; // times as long as wide, or as wide as long

const isGroup = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (x, k) => isGroup(x) && Object.hasOwn(x, k);
const put = (x, k, value) =>
  Object.defineProperty(x, k, { value, writable: true, enumerable: true, configurable: true });

/** Across, divided by down, or 0 when it's no shape. */
export function ratioOf(id) {
  if (id === UPRIGHT.id) return UPRIGHT.ratio;
  if (id === WIDE.id) return WIDE.ratio;
  const [, w, h] = RATIO.exec(id) || [],
    r = Number(w) / Number(h);
  return r >= 1 / FARTHEST && r <= FARTHEST ? r : 0;
}
/** The id for a ratio of their own, or '' when it can't be one. */
export function idFrom(w, h) {
  const id = [w, h].map((n) => String(Math.round(Number(n) * 100) / 100)).join(':');
  return ratioOf(id) ? id : '';
}
export const nameOf = (id) =>
  [WIDE, UPRIGHT].find((s) => s.id === id)?.name ??
  (KNOWN.find((s) => s.id === id) ? `${KNOWN.find((s) => s.id === id).name} ${id}` : id);
/** The shapes a Website card has besides Wide and Upright, as they're kept in the board. */
export const safeShapes = (all) =>
  [...new Set((Array.isArray(all) ? all : []).map(String))]
    .filter((id) => RATIO.test(id) && ratioOf(id))
    .slice(0, MOST);
/** A page from before version 77 doesn't know these: what it sends keeps those that are stored. */
export function keepShapes(sent, stored) {
  if (!stored || !sent || sent.v >= 77) return sent;
  const had = new Map((stored.panes || []).filter((p) => p.shapes && p.app === 'site').map((p) => [p.id, p.shapes]));
  return had.size && Array.isArray(sent.panes)
    ? { ...sent, panes: sent.panes.map((p) => (had.has(p?.id) ? { ...p, shapes: had.get(p.id) } : p)) }
    : sent;
}
/** All of a Website card's shapes, in the order of its buttons. */
export const shapesOf = (p) => [WIDE.id, UPRIGHT.id, ...safeShapes(p?.shapes)];
/** The one of these shapes that a screen gets: the closest, among those that are upright as it is or not. */
export function closest(ids, ratio) {
  const side = ids.filter((id) => ratioOf(id) < 1 === ratio < 1),
    far = (id) => Math.abs(Math.log(ratioOf(id) / ratio));
  return side.reduce((a, b) => (far(b) < far(a) ? b : a), side[0] ?? WIDE.id);
}

/** What a card saved, in its two parts: { shared, shapes: { id: its own values } }. */
export function partsOf(state) {
  if (!has(state, KEY)) return { shared: state ?? null, shapes: {} };
  const { [KEY]: all, ...rest } = state;
  const shapes = Object.fromEntries(
    Object.entries(isGroup(all) ? all : {}).filter(
      ([id, own]) => id && ratioOf(id) && isGroup(own) && Object.keys(own).length,
    ),
  );
  return { shared: Object.keys(rest).length ? rest : null, shapes };
}
/** The two parts as one again. */
export const joined = (shared, shapes) => {
  const kept = Object.fromEntries(Object.entries(shapes).filter(([, own]) => Object.keys(own).length));
  return Object.keys(kept).length ? { ...shared, [KEY]: kept } : shared;
};
/** What the card's code gets of it in this shape. */
export function seenIn(state, id = '') {
  const { shared, shapes } = partsOf(state);
  return shapes[id] ? { ...shared, ...structuredClone(shapes[id]) } : shared;
}
/**
 * What's kept once the card saved `next` while it showed `seen` in this shape. Only what differs from `seen` was changed: it becomes the shape's own, or the shared value again when
 * it's just that. theirs: someone changed it. What a card saves by itself, such as where a list has got to, stays shared, unless the shape has its own.
 * untouched: settings nobody touched. The first time a card saves, all it has is new, and those stay shared.
 * A card that doesn't save by name has one value for all shapes.
 */
export function savedIn(state, id, seen, next, hers = true, untouched = []) {
  const { shared, shapes } = partsOf(state),
    now = partsOf(next).shared;
  if (!id || !ratioOf(id) || !(isGroup(now) || now === null) || !(isGroup(shared) || shared === null))
    return joined(now, shapes);
  if (now === null) return joined(shared, { ...shapes, [id]: {} });
  const own = { ...shapes[id] },
    all = { ...shared };
  for (const k of Object.keys(now)) {
    if (has(seen, k) && same(seen[k], now[k])) continue;
    const first = !has(seen, k) && !has(shared, k) && untouched.includes(k);
    if ((!hers || first) && !has(own, k)) put(all, k, now[k]);
    else if (has(shared, k) && same(shared[k], now[k])) delete own[k];
    else put(own, k, now[k]);
  }
  return joined(Object.keys(all).length ? all : null, { ...shapes, [id]: own });
}
