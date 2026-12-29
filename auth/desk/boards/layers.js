// Layers: a card, or a stack, that can be passed by. No page in here, only the rules.
//
// A layer goes around something and keeps its sockets: what comes in by one goes out by another of the same type, changed on the way.
// Passed by (off: true on the card), it's as if it weren't there: what comes in goes straight on, unchanged. Its cords stay plugged in
// as they are, on the board and in what's saved, so putting it back is one press and nothing has to be plugged in again.
// Whatever carries things along cords in the browser asks for flowing(layout) and not for the layout itself; whatever asks what is
// plugged in, or what a card may reach, goes on reading the cords there are.
import { controlAt, portsOf } from '../cords/patch.js';
import { isToolCord } from '../agents/uses.js';
import { insideOf, isFolder } from './folder.js';
import { AWAY } from './nest.js';

/** What can go straight through. Not a key, a tool or power, which are more than what's on the cord, nor a picture, which a card takes from a Picture card only. */
const THROUGH = new Set(['video', 'sound', 'number', 'midi', 'touch', 'light', 'text', 'trigger']);
/** Cards that keep what comes in, or do something with it, so passing them by would be more than leaving out a change. */
const KEEPS_IT = new Set([...AWAY, 'records', 'note', 'loop', 'lights', 'file', 'capture']);
/** Cards that make something of their own. What comes in only moves it, so it's no older version of what goes out. And the Volume card, which is where sound comes out. */
const MAKES = new Set(['wave', 'osc', 'sample', 'volume']);

const paneIn = (layout, id) => layout.panes.find((p) => p.id === id);
/** The cards a layer is made of: the card, or all that's in the stack. */
export const unitOf = (layout, p) => new Set(isFolder(p) ? insideOf(layout, p.id).map((x) => x.id) : [p.id]);

/** The sockets of a card or a stack, by side: { id, name, type }. A stack has those of its cards that a cord crosses its edge to. */
function socketsOf(layout, p, parts, side) {
  const typed = (id, name) => portsOf(paneIn(layout, id))[side].find((x) => x.name === name)?.type;
  const all = isFolder(p)
    ? layout.cables
        .filter(
          (c) =>
            !isToolCord(layout, c) &&
            parts.has(side === 'in' ? c.to : c.from) &&
            !parts.has(side === 'in' ? c.from : c.to),
        )
        .map((c) => (side === 'in' ? { id: c.to, name: c.in } : { id: c.from, name: c.out }))
    : portsOf(p)[side].map((x) => ({ id: p.id, name: x.name }));
  const seen = new Set();
  return all
    .filter((x) => !controlAt(x.name) && !seen.has(`${x.id} ${x.name}`) && seen.add(`${x.id} ${x.name}`))
    .map((x) => ({ ...x, type: typed(x.id, x.name) }))
    .filter((x) => THROUGH.has(x.type));
}

/**
 * The cards in a stack that something of this type can get to from this one, by the cords inside it. Only a way that's there already may be made
 * shorter: src/cards/private.js follows the saved cords to say which cards hold Fran's own data, and by those a trigger brings nothing but itself.
 */
function ledTo(layout, parts, id, type) {
  const found = new Set([id]);
  for (const at of found)
    for (const c of layout.cables) {
      if (
        c.from === at &&
        parts.has(c.to) &&
        !isToolCord(layout, c) &&
        (type === 'trigger' || portsOf(paneIn(layout, at)).out.find((x) => x.name === c.out)?.type !== 'trigger')
      )
        found.add(c.to);
    }
  return found;
}

/**
 * Which outlet gives what when this card or stack is passed by: [{ from: an inlet, to: an outlet, type }].
 * An outlet takes an inlet that leads to it, in a stack by the cords inside. That's the one of its own name and type; without one, the only inlet of its type. With several to choose from it gives nothing: a guess could send the wrong thing on.
 */
export function throughOf(layout, id) {
  const p = paneIn(layout, id);
  if (!p || p.board) return [];
  const parts = unitOf(layout, p);
  if (
    layout.panes.some((x) => parts.has(x.id) && (KEEPS_IT.has(x.app) || (MAKES.has(x.app) && !isFolder(p)) || x.board))
  )
    return [];
  const ins = socketsOf(layout, p, parts, 'in').map((x) => ({ ...x, leads: ledTo(layout, parts, x.id, x.type) }));
  return socketsOf(layout, p, parts, 'out').flatMap((to) => {
    const same = ins.filter((x) => x.type === to.type && x.leads.has(to.id)),
      named = same.filter((x) => x.name === to.name),
      from = named.length === 1 ? named[0] : same.length === 1 ? same[0] : null;
    return from ? [{ from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name }, type: to.type }] : [];
  });
}

/** Why this card can't be passed by, or '' when it can. */
export function whyNotBy(layout, id) {
  if (!throughOf(layout, id).length)
    return 'Nothing goes straight through this one: it has no way in and way out for the same thing.';
  // The server runs those from the board as it's saved, along the cords there are.
  const parts = unitOf(layout, paneIn(layout, id)),
    seen = new Set(parts),
    next = [...parts];
  while (next.length) {
    const at = next.pop();
    for (const c of layout.cables) {
      const p = c.from === at && !seen.has(c.to) && paneIn(layout, c.to);
      if (!p) continue;
      seen.add(p.id);
      if (AWAY.has(p.app) || p.app === 'loop' || p.app === 'records')
        return 'What comes after it runs on Hetu’s server or keeps what it gets, and those can’t be passed by yet.';
      if (p.app === 'note') next.push(p.id);
    }
  }
  return '';
}

/** The cards and stacks that are passed by, and can be, the largest first: in a stack that's passed by, one of its own cards that is too makes no difference outside. */
const pastIn = (layout) =>
  layout.panes
    .filter((p) => p.off === true && !whyNotBy(layout, p.id))
    .map((p) => ({ parts: unitOf(layout, p), through: throughOf(layout, p.id) }))
    .sort((a, b) => b.parts.size - a.parts.size);

/** Which of these cards are passed by, alone or in a stack: the ids of what's switched off, for a stamp of what a yes was given for. */
export const offAt = (layout, ids) =>
  layout.panes
    .filter((p) => p.off === true && [...unitOf(layout, p)].some((id) => ids.has(id)))
    .map((p) => p.id)
    .sort();

/** origins(cord): where what comes by that cord really comes from, as [{ from, out }]. More than one past a card with several cords in, none when it gives nothing. */
function originsIn(layout) {
  const past = pastIn(layout),
    into = new Map(),
    known = new Map();
  for (const c of layout.cables) {
    const k = `${c.to} ${c.in}`;
    if (!into.has(k)) into.set(k, []);
    into.get(k).push(c);
  }
  const spot = (c) => {
    const n = past.findIndex((x) => x.parts.has(c.from) && !x.parts.has(c.to));
    return { from: c.from, out: c.out, n, key: `${n} ${c.from} ${c.out}` };
  };
  // Each outlet is looked at once for a cord, however many ways lead to it: side by side cards would double the ways with every row.
  return (cord) => {
    const first = spot(cord);
    if (first.n < 0) return [first];
    if (!known.has(first.key)) {
      const seen = new Set([first.key]),
        next = [first],
        found = [];
      while (next.length) {
        const at = next.pop();
        if (at.n < 0) {
          found.push(at);
          continue;
        }
        const { parts, through } = past[at.n],
          way = through.find((t) => t.to.id === at.from && t.to.name === at.out);
        if (!way) continue;
        for (const c of into.get(`${way.from.id} ${way.from.name}`) || []) {
          const s = spot(c);
          if (!parts.has(c.from) && !seen.has(s.key)) {
            seen.add(s.key);
            next.push(s);
          }
        }
      }
      known.set(first.key, found);
    }
    return known.get(first.key);
  };
}

/** The cords that take the place of those at this card once it's closed: past it, if it's passed by, since what they carry went straight on. */
export function closing(layout, id) {
  const p = paneIn(layout, id);
  if (p?.off !== true || isFolder(p) || whyNotBy(layout, id)) return [];
  return throughOf(layout, id).flatMap((t) =>
    layout.cables
      .filter((a) => a.to === id && a.in === t.from.name)
      .flatMap((a) =>
        layout.cables
          .filter((z) => z.from === id && z.out === t.to.name)
          .map(({ wireless, ...z }) => ({
            ...z,
            from: a.from,
            out: a.out,
            ...(wireless && a.wireless ? { wireless } : {}),
          })),
      ),
  );
}

const NONE = new Set();
let last = null;
/** { cables, idle } of a layout with something passed by. Asked for many times a second, so it's worked out again only once something it's made from is another. */
function worked(layout) {
  const made = [
    layout.cables,
    layout.cables.length,
    ...layout.panes.flatMap((p) => [p.id, p.off, p.frozen, p.folder, p.board, p.ports, p.blanks, p.blocks, p.ways]),
  ];
  if (last && last.made.length === made.length && made.every((x, i) => x === last.made[i])) return last;
  const origins = originsIn(layout),
    cables = [],
    idle = new Set(),
    had = new Set(),
    still = new Set(layout.panes.filter((p) => p.frozen).map((p) => p.id));
  const past = still.size ? new Set(pastIn(layout).flatMap((x) => [...x.parts])) : still; // what's frozen and passed by is still gone around
  for (const c of layout.cables) {
    const from = (isToolCord(layout, c) ? [c] : origins(c)).filter((o) => !still.has(o.from));
    if (!from.length || (still.has(c.to) && !past.has(c.to))) idle.add(c);
    if (still.has(c.to)) continue;
    for (const o of from) {
      const cord = o.from === c.from && o.out === c.out ? c : { ...c, from: o.from, out: o.out },
        k = `${cord.from} ${cord.out} ${cord.to} ${cord.in}`;
      if (cord.from === cord.to || had.has(k)) continue;
      had.add(k);
      cables.push(cord);
    }
  }
  return (last = { made, cables, idle, panes: null, value: null });
}
const changed = (layout) => layout.panes.some((p) => p.off === true || p.frozen);
/** The cords that carry nothing now, because a card before them is passed by and has nothing for them, or because one at an end is frozen (frozen-rules.js). */
export const idleIn = (layout) => (changed(layout) ? worked(layout).idle : NONE);

/** The layout as things flow in it: with the cards that are passed by left out, and cords past them, and without those that are frozen. The same layout when there are none. */
export function flowing(layout) {
  if (!changed(layout)) return layout;
  const w = worked(layout);
  if (w.panes !== layout.panes)
    Object.assign(w, {
      panes: layout.panes,
      value: {
        ...layout,
        panes: layout.panes.some((p) => p.frozen) ? layout.panes.filter((p) => !p.frozen) : layout.panes,
        cables: w.cables,
      },
    });
  return w.value;
}
