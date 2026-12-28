// Where cards and their sockets lie, in the board's units: now, or where they're going.
//
// While a card glides, the page says where it is at this moment, and its own style already says where it's going. Cords follow the first, and
// their ways are found for the second (steady.js).

/** A card's box now, read from the page. */
export const boxOf = (node) => ({ x: node.offsetLeft, y: node.offsetTop, w: node.offsetWidth, h: node.offsetHeight });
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
