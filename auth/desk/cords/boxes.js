// Where cards and their sockets lie, in the board's units: now, or where they're going.
//
// While a card glides, it already stands where it's going, and slides.js says how far from there it's seen. Its size is the page's, which may still be
// growing to what its own style says. Cords follow what's seen, and their ways are found for the goal (steady.js).
import { slidOff } from '../boards/slides.js';

/** A card's box now, as it's seen. */
export function boxOf(node) {
  const { x, y } = slidOff(node);
  return { x: node.offsetLeft + x, y: node.offsetTop + y, w: node.offsetWidth, h: node.offsetHeight };
}
/** The box of something in a card, from where it is in there. */
export function inCard(node, { x, y, w, h }) {
  const at = boxOf(node);
  return { x: at.x + node.clientLeft + x, y: at.y + node.clientTop + y, w, h };
}
/** The box it will have once it has arrived. */
export function goalOf(node) {
  const { left, top, width, height } = node.style,
    [x, y, w, h] = [left, top, width, height].map(parseFloat);
  return [x, y, w, h].every(Number.isFinite) ? { x, y, w, h } : boxOf(node);
}
/** The box of a socket on a card's side, which stands in the column of them (.side-sockets). */
export function sideBox(node, x, box = boxOf) {
  const at = box(node);
  return {
    x: at.x + node.clientLeft + x.parentNode.offsetLeft + x.offsetLeft,
    y: at.y + node.clientTop + x.offsetTop,
    w: x.offsetWidth,
    h: x.offsetHeight,
  };
}
/** What cords go round: the cards that stand on the board, with their sockets, and not what's folded away, nor an open folder's frame. */
export const standingOf = (nodes, box = boxOf) =>
  [...nodes]
    .filter((n) => !n.matches('.tucked, .viewed, .opened'))
    .flatMap((n) => [
      box(n),
      ...[...n.querySelectorAll(':scope > .side-sockets > :not(.slim:not(.plugged))')].map((x) => sideBox(n, x, box)),
    ]);
