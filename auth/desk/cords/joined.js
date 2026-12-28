// The pictures that go into a card, and what their cords say of them. No page in here, only the rules. patch.js gives all of this on.
import { behindOf, shapeOf } from '../cards/places-rules.js';

/** How many pictures a Picture card joins at most, and the most characters of what each is called. */
export const MAX_JOIN = 6,
  MAX_AS = 40;
/** What a cord may say beside its two ends. */
export const NOTES = ['wireless', 'nth', 'as', 'style'];
/** Those of a cord that hold: wireless; and into a Picture card, its picture's place among several (nth, from 1), what that picture is (as), and that only its style counts (style). */
export function cordNotes(c) {
  const as =
    typeof c?.as === 'string'
      ? [
          ...c.as
            .replace(/[\p{C}\p{Zl}\p{Zp}“”"]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
        ]
          .slice(0, MAX_AS)
          .join('')
          .trim()
      : '';
  return {
    ...(c?.wireless === true ? { wireless: true } : {}),
    ...(c?.in === 'image'
      ? {
          ...(Number.isInteger(c.nth) && c.nth >= 1 && c.nth <= MAX_JOIN ? { nth: c.nth } : {}),
          ...(as ? { as } : {}),
          ...(c.style === true ? { style: true } : {}),
        }
      : {}),
  };
}
/** Whether two cords say the same beside their ends. */
export const sameNotes = (a, b) => NOTES.every((k) => (a?.[k] || '') === (b?.[k] || ''));
/** The cords that bring pictures into this card, in the order they're used: by their place, and those without one after them, as they were plugged in. */
export const picturesInto = (layout, id) =>
  layout.cables
    .filter((c) => c.to === id && c.in === 'image')
    .map((c, i) => [c, i])
    .sort(([a, i], [b, j]) => (a.nth || MAX_JOIN + 1) - (b.nth || MAX_JOIN + 1) || i - j)
    .map(([c]) => c);

/** A Picture boxes card (cards/places.js). The pictures plugged into it go on through it, with its boxes, to the Picture card it's plugged into. */
export const isPlaces = (p) => p?.app === 'places';
/** The cords that bring a card its pictures, in their order, those that come through a Picture boxes card in that one's place: each from the card that has the picture. */
export function picturesThrough(layout, id) {
  const by = new Map(layout.panes.map((p) => [p.id, p])),
    all = picturesInto(layout, id).flatMap((c) => (isPlaces(by.get(c.from)) ? picturesInto(layout, c.from) : [c]));
  return all.filter((c, i) => all.findIndex((x) => x.from === c.from) === i);
}
/** The Picture boxes card plugged into this card, or null. */
export const boxesInto = (layout, id) =>
  layout.cables
    .filter((c) => c.to === id && c.in === 'image')
    .map((c) => layout.panes.find((p) => p.id === c.from))
    .find(isPlaces) || null;
/** The shape of the picture that's made from a card's boxes: 'square', 'wide' or 'tall'. */
export const boxedShape = (layout, p) => {
  const back = behindOf(
    p,
    picturesInto(layout, p.id).map((c) => c.from),
  );
  return shapeOf(
    p,
    layout.panes.find((x) => x.id === back),
  );
};
/** The names given to the pictures plugged into a card, for who shares the board to look over first. */
export const namesOf = (layout, id) =>
  picturesInto(layout, id)
    .filter((c) => c.as)
    .map((c) => ['A picture’s name', c.as]);
