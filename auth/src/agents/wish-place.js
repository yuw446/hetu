// Where a wish was left (wishes.js): in words for an agent, and in the board's units for a card that's put there.
import { coverOf } from '../../desk/boards/folder.js';
import { roomOf } from '../../desk/boards/space.js';

export const CORD = ['from', 'out', 'to', 'in'];

export const NO_CORD = 'That cord isn’t on the board any more.';
/** Whether a cord ends at a card that's closed to AIs. An agent hears the same of it as of a cord that isn't there. shut: closedTo in xray.js. */
export const closedCord = (layout, cord, shut) =>
  [cord.from, cord.to].some((end) =>
    end.split('.').some((id) => {
      const p = layout.panes.find((x) => x.id === id);
      return !p || shut(p);
    }),
  );

/** Where it is, in ids that board_get explains. No names: a card's name can be a stranger's words, and this is said to be Fran's. */
export function where(w) {
  const { cord, card, x, y } = w.place,
    l = w.on.layout,
    has = (id) => l.panes.some((p) => p.id === id);
  if (cord)
    return {
      cord,
      ...(l.cables.some((c) => CORD.every((k) => c[k] === cord[k])) ? {} : { gone: 'This cord isn’t there any more.' }),
    };
  if (card) return { card, ...(has(card) ? {} : { gone: 'This card isn’t there any more.' }) };
  return { empty_place: { x, y } };
}

/** The middle of where a wish was left. The cards may have moved since: on a cord it's between the two that it joins, unless one is in a stack. */
export function middle(layout, { x, y, cord }) {
  const ends = cord && [cord.from, cord.to].map((id) => layout.panes.find((p) => p.id === id));
  if (!ends?.every(Boolean) || ends.some((p) => coverOf(layout, p))) return { x, y };
  const [a, b] = ends.map(roomOf);
  return { x: (a.x + a.w / 2 + b.x + b.w / 2) / 2, y: (a.y + a.h + b.y) / 2 };
}
