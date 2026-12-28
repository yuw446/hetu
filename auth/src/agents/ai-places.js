// The boxes that go to whoever makes a picture: from a Picture boxes card (desk/cards/places.js), plugged into the Picture card.
import { boxedShape, boxesInto, picturesThrough } from '../../desk/cords/patch.js';
import { forMaker, inWords } from '../../desk/cards/places-rules.js';
import { calledIn } from '../../desk/cards/dress.js';

const NAME = 'Picture boxes';
/** The words of a Picture boxes card, for the cards its words go to. */
export const wordsFrom = (layout, p) =>
  inWords(
    p,
    picturesThrough(layout, p.id).map((c) => c.from),
    (id) =>
      picturesThrough(layout, p.id).find((c) => c.from === id)?.as ||
      calledIn(layout.panes.find((x) => x.id === id)) ||
      '',
  );
/** Whether this Picture card gets boxes. */
export const hasBoxes = (layout, id) => !!boxesInto(layout, id)?.boxes?.length;
/**
 * The boxes for a Picture card, as what to note of them with its run: { title, text: in words, boxes: for a maker that takes them, frame }, or null without any.
 * starts: the pictures that go along, in their order, each with from, its card (picturesFor in ai-pictures.js).
 */
export function placedFor(layout, id, starts) {
  const p = boxesInto(layout, id);
  if (!p?.boxes?.length) return null;
  const ids = starts.map((s) => s.from),
    mine = picturesThrough(layout, p.id).map((c) => c.from);
  return {
    title: calledIn(p) || NAME,
    // Which picture they're drawn on goes by those plugged into the card itself, and which one it is for the maker by all that go along.
    text: inWords(p, mine, (from) => starts.find((s) => s.from === from)?.as || wordFor(layout, from)),
    boxes: forMaker(p, ids, mine),
    frame: boxedShape(layout, p),
  };
}
const wordFor = (layout, id) => calledIn(layout.panes.find((x) => x.id === id)) || 'another picture';
/** What to ask for when there's nothing but boxes: a maker wants some words. */
export const ONLY_BOXES = 'Make one picture, with everything where its box is.';
