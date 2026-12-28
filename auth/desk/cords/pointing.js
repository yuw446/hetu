// What a line in a list of changes is about, lit on the board while it's pointed at: its cards and its cord. The rest fades back, as when one cord is
// looked at (tracing.js). Nothing is chosen by it, and it ends with the pointing.
import { coverOf } from '../boards/folder.js';

/** What stays lit, in the shape of joinedTo (folder.js): these panes, and the cords with the cards at their ends. */
export function litOf(l, panes, cords) {
  const at = (id) => l.panes.find((p) => p.id === id),
    stands = (p) => (coverOf(l, p) || p).id,
    cards = new Map(
      [...panes, ...cords.flatMap((c) => [at(c.from), at(c.to)])].filter(Boolean).map((p) => [stands(p), 'told']),
    ),
    frames = new Set();
  for (const id of cards.keys())
    for (let f = at(at(id)?.folder); f; f = at(f.folder)) if (!cards.has(f.id)) frames.add(f.id);
  return { cards, cords: new Map(cords.map((c) => [c, 'self'])), frames };
}

let now = null; // { cards: [id], cord }
let redraw = () => {};
/** draw(): draws the open board's cords anew, with what's lit. */
export const drawnBy = (draw) => {
  redraw = draw;
};
export const point = (x) => {
  if (!x && !now) return;
  now = x;
  redraw();
};
/** What's pointed at on this board, or null. A card that isn't here, or a cord that's gone, is left out. */
export function pointed(l) {
  if (!now || !l) return null;
  const { cord } = now,
    panes = l.panes.filter((p) => now.cards.includes(p.id)),
    cords = cord
      ? l.cables.filter((c) => c.from === cord.from && c.to === cord.to && c.out === cord.out && c.in === cord.in)
      : [];
  return panes.length ? litOf(l, panes, cords) : null;
}
