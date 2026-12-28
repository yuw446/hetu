// The values a card has for one shape of screen (desk/cards/shape-rules.js), as the page of a Website card gets them. The page picks the shape (site/page.js).
import { partsOf, ratioOf } from '../../desk/cards/shape-rules.js';

/** What one card saved, for the page: { shared, shapes }, shapes being undefined when it has none of its own for these. */
export function ownOf(saved, ids) {
  const { shared, shapes } = partsOf(saved),
    its = Object.entries(shapes).filter(([id]) => ids.includes(id));
  return { shared, shapes: its.length ? Object.fromEntries(its) : undefined };
}
/** The shapes a page can be in: [[id, across divided by down]]. */
export const shapesFor = (ids) => ids.map((id) => [id, Math.round(ratioOf(id) * 1e4) / 1e4]);
