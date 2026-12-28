// The cards inside a stack: brought together when it's made, kept clear of the others when it's taken apart, and drawn for the question before
// tidying. Where they go is arrange.js's to know. No page in here, so the server (board_stack) and tests can run it.
import { clearSpot, tidied, BESIDE } from './arrange.js';
import { childrenOf, coverOf, frameOf, insideOf, isFolder, parentOf, OUT } from './folder.js';
import { wayOf } from './nest.js';
import { roomOf } from './space.js';

const FAR = 2; // cards that take this many times the room they need lie far apart
const box = (layout, p) => (isFolder(p) && p.open ? frameOf(layout, p.id) : roomOf(p));
const clash = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** The room that boxes take together. */
function round(boxes) {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
const inside = (layout, id) => childrenOf(layout, id).map((p) => box(layout, p));

/** Bring the cards of a new stack together, if they lie on each other or far apart. Laid close by hand, they stay as they are. Changes the layout, and answers whether it did. */
export function gatherIn(layout, id) {
  const now = inside(layout, id),
    at = tidied(layout, { within: [id] });
  const then = { ...layout, panes: layout.panes.map((p) => ({ ...p, ...at.get(p.id) })) };
  const size = ({ w, h }) => w * h;
  const messy = now.some((a, i) => now.some((b, k) => k < i && clash(a, b)));
  if (!at.size || (!messy && size(round(now)) <= FAR * size(round(inside(then, id))))) return false;
  for (const p of layout.panes) Object.assign(p, at.get(p.id));
  return true;
}

/** A closed stack is about to be taken apart: its cards go together to the nearest place where they lie on nothing. Changes the layout, and answers whether they had to move. */
export function clearOut(layout, id, avoid = []) {
  const stack = layout.panes.find((p) => p.id === id);
  if (stack.open) return false; // they see where they are
  const home = parentOf(layout, stack)?.id ?? null,
    mine = inside(layout, id);
  const others = layout.panes
    .filter((p) => p.id !== OUT && p.id !== id && (parentOf(layout, p)?.id ?? null) === home)
    .map((p) => box(layout, p));
  const taken = [...others, ...(home ? [] : avoid)];
  if (!mine.some((a) => taken.some((b) => clash(a, b)))) return false;
  const { x, y, w, h } = round(mine),
    to = clearSpot(taken, x, y, w, h, BESIDE);
  for (const p of insideOf(layout, id))
    if (wayOf(p.id) === wayOf(id)) {
      p.x += to.x - x;
      p.y += to.y - y;
    }
  return true;
}

/** The stacks whose cards change places among themselves out of sight, for moves as tidied() gives them. */
export function shuffled(layout, at) {
  const by = (p) => {
    const to = at.get(p.id) || p;
    return `${to.x - p.x} ${to.y - p.y}`;
  };
  return layout.panes
    .filter((f) => isFolder(f) && f.id !== OUT && !f.board && (!f.open || coverOf(layout, f)))
    .filter((f) => new Set(childrenOf(layout, f.id).map(by)).size > 1)
    .map((f) => f.id);
}
