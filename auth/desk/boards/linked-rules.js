// Linked copies of a stack: a copy follows the stack it was made from, except where it was changed itself. No page in here, only the rules, for the
// server (src/boards/linked.js), which carries what changed in an original over to its copies.
//
// Everything goes by what changed, never by what's there: a change to the original goes to a copy unless the copy has its own there. So a copy
// is an ordinary stack that holds all it shows, and stays as it is when its original goes.
import { KEEPS } from './copy.js';
import { insideOf, isFolder } from './folder.js';
import { POINTS, repointed } from './front-rules.js';
import { takesOf } from '../cords/takes.js';
import { portsOf } from '../cords/patch.js';

/** The kinds of card a copy can follow: all they hold is on the board, or saved by a custom card's code. The others keep a prompt, rows or a file of their own. */
export const FOLLOWS = ['made', 'slider', 'wave', 'range', 'scope', 'osc', 'env', 'tone', 'volume', 'folder'];
export const canFollow = (p) => FOLLOWS.includes(p.app) && !p.board;
/** The cards in a stack that keep it from being copied as linked. */
export const inTheWay = (layout, stack) => insideOf(layout, stack).filter((p) => !canFollow(p));

/** Under this name a custom card's save has its values for one shape of screen: { upright: { focus: 0.4 } }. Each counts as a value by itself. */
export const BY_SHAPE = 'hetu:shapes';
const group = (x) => !!x && typeof x === 'object' && !Array.isArray(x),
  same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** What a card saved, value by value: a Map of names. '' is the whole of it, when it isn't kept by name. */
function valuesOf(state) {
  if (!group(state)) return new Map(state === null || state === undefined ? [] : [['', state]]);
  const out = new Map();
  for (const [name, v] of Object.entries(state)) {
    if (name !== BY_SHAPE || !group(v)) out.set(name, v);
    else
      for (const [shape, its] of Object.entries(v))
        for (const [n, x] of Object.entries(group(its) ? its : {})) out.set(`${BY_SHAPE}/${shape}/${n}`, x);
  }
  return out;
}
/** The names of the values that differ between two saves. */
export function changedNames(was, is) {
  const a = valuesOf(was),
    b = valuesOf(is);
  return [...new Set([...a.keys(), ...b.keys()])].filter((n) => !same(a.get(n), b.get(n)));
}
/** One value of a save by its name, or undefined. */
export const valueAt = (state, name) => valuesOf(state).get(name);
/** A save with these values taken over from another. What the other hasn't goes. */
export function withValues(state, from, names) {
  if (names.includes('') || (from !== null && !group(from))) return structuredClone(from);
  const theirs = valuesOf(from),
    out = group(state) ? structuredClone(state) : {};
  for (const name of names) {
    if (name === '__proto__') continue;
    const [first, shape, ...more] = name.startsWith(`${BY_SHAPE}/`) ? name.split('/') : [name],
      n = more.join('/');
    if (shape === undefined) {
      if (theirs.has(name)) out[name] = structuredClone(theirs.get(name));
      else delete out[name];
      continue;
    }
    if (shape === '__proto__' || n === '__proto__') continue;
    const all = group(out[first]) ? out[first] : {},
      its = Object.hasOwn(all, shape) && group(all[shape]) ? all[shape] : {};
    if (theirs.has(name)) its[n] = structuredClone(theirs.get(name));
    else delete its[n];
    if (Object.keys(its).length) all[shape] = its;
    else delete all[shape];
    if (Object.keys(all).length) out[first] = all;
    else delete out[first];
  }
  return out;
}

const LOOKS = ['icon', 'colour', 'edge', 'edgeColour', 'name', 'controls', 'sockets'],
  CODE = ['made', 'title', 'ports', 'api']; // go together, when the card runs another artifact. A new version of the same one reaches every card by itself
/** What of a card on the board a copy follows. Not where it stands, how large it is, or whether it's open, off or frozen. */
export const fieldsOf = (p) => [
  ...LOOKS,
  ...(p.app === 'made' ? ['made'] : (KEEPS[p.app] || []).filter((k) => !['open', 'board'].includes(k))),
];
/** Which of those differ between two states of a card. */
export const changedFields = (was, is) => fieldsOf(is).filter((k) => !same(was[k], is[k]));

const cordKey = (c) => JSON.stringify([c.from, c.out, c.to, c.in]);
/** A stack with what's in it and the cords inside, as it's compared: { panes, cables }, or null when it isn't there. */
export function snapOf(layout, stack) {
  const top = layout?.panes.find((p) => p.id === stack);
  if (!isFolder(top)) return null;
  const panes = [top, ...insideOf(layout, stack)],
    ids = new Set(panes.map((p) => p.id));
  return structuredClone({ panes, cables: layout.cables.filter((c) => ids.has(c.from) && ids.has(c.to)) });
}
/** What changed in a stack between two snapshots, or null when nothing did that a copy follows. */
export function changesOf(was, is) {
  const had = new Map(was.panes.map((p) => [p.id, p])),
    has = new Map(is.panes.map((p) => [p.id, p])),
    top = is.panes[0].id;
  const [old, now] = [was, is].map((s) => new Map(s.cables.map((c) => [cordKey(c), c])));
  const d = {
    came: is.panes.filter((p) => !had.has(p.id) && canFollow(p)),
    left: was.panes.filter((p) => !has.has(p.id)).map((p) => p.id),
    set: is.panes
      .filter((p) => had.has(p.id))
      .map((p) => ({
        id: p.id,
        fields: changedFields(had.get(p.id), p),
        moved: p.id !== top && had.get(p.id).folder !== p.folder,
      }))
      .filter((x) => x.fields.length || x.moved),
    pulled: [...old].filter(([k, c]) => !same(now.get(k), c)).map(([, c]) => c),
    plugged: [...now].filter(([k, c]) => !same(old.get(k), c)).map(([, c]) => c),
  };
  return Object.values(d).some((x) => x.length) ? d : null;
}

/** Take a card's fields over from the original's. ids: the copy's id of each card of the original. */
function take(p, from, fields, ids) {
  const points = repointed(from, (id) => ids.get(id) || null);
  for (const k of fields.includes('made') ? [...fields, ...CODE] : fields) {
    const v = POINTS.includes(k) ? points[k] : from[k];
    if (v === undefined) delete p[k];
    else p[k] = structuredClone(v);
  }
}
/**
 * Do to a copy what was done to its original. layout: the copy's board, which is changed. is: the original now. ids: Map(the original's card → the copy's),
 * with those that come. own(id): the fields a card of the copy has of its own. fresh(p, id): a new card like p.
 */
export function carryOver(layout, d, is, ids, { own, fresh }) {
  const at = (id) => layout.panes.find((p) => p.id === ids.get(id)),
    theirs = new Map(is.panes.map((p) => [p.id, p])),
    top = is.panes[0].id,
    gone = new Set(d.left.map((id) => ids.get(id)).filter(Boolean)),
    mine = (c) => ({ ...c, from: ids.get(c.from), to: ids.get(c.to) });
  layout.panes = layout.panes.filter((p) => !gone.has(p.id));
  layout.deck = layout.deck.filter((id) => !gone.has(id));
  const pulled = new Set(d.pulled.map((c) => cordKey(mine(c))));
  layout.cables = layout.cables.filter((c) => !gone.has(c.from) && !gone.has(c.to) && !pulled.has(cordKey(c)));
  // New cards stand as far from a card that's in both as they do in the original.
  const near = is.panes.find((p) => p.id !== top && at(p.id)) || is.panes[0],
    [dx, dy] = ['x', 'y'].map((k) => (at(near.id)?.[k] || 0) - near[k]);
  for (const p of d.came) {
    if (at(p.id)) continue;
    const n = fresh(p, ids.get(p.id));
    layout.panes.push(Object.assign(n, { x: p.x + dx, y: p.y + dy }));
    layout.deck.push(n.id);
  }
  // In the nearest stack that the copy has too.
  const put = (id) => {
    const p = at(id);
    if (p) p.folder = ids.get(theirs.get(id).folder) || ids.get(top);
  };
  for (const p of d.came) {
    put(p.id);
    if (at(p.id)) take(at(p.id), p, fieldsOf(p), ids);
  }
  for (const { id, fields, moved } of d.set) {
    const p = at(id),
      kept = p ? own(p.id) : [];
    if (!p) continue;
    if (moved) put(id);
    take(
      p,
      theirs.get(id),
      fields.filter((k) => !kept.includes(k)),
      ids,
    );
  }
  for (const c of d.plugged.map(mine)) {
    const to = layout.panes.find((p) => p.id === c.to);
    if (!c.from || !to || !layout.panes.some((p) => p.id === c.from)) continue;
    const port = portsOf(to).in.find((x) => x.name === c.in),
      taken = layout.cables.some((x) => x.to === c.to && x.in === c.in);
    if (taken && !(port && takesOf(port, to) === 'many')) continue; // the copy has something else plugged in there
    if (!layout.cables.some((x) => cordKey(x) === cordKey(c))) layout.cables.push(c);
  }
}
