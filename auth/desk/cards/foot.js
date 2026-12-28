// The strip at a card's foot, with its buttons and what it says (.card-bar): a press on an empty part of it chooses the card, as one on its title bar does.
// A custom card's page has the same rules in made-frame.js, since its presses stay in there; test/foot.test.js holds the two together.
export const FOOT = '.card-root .card-bar',
  BUSY =
    'button, a, input, select, textarea, label, summary, canvas, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"], [role="link"], [tabindex], [contenteditable], .card-more, .card-tip';

/** Whether this is such a part: the strip itself or words on it, and nothing that has a use of its own. The row with the outlets' names, under some cards, counts too. */
export function onFoot(t, looks = globalThis.getComputedStyle) {
  const bar = t?.closest?.(`${FOOT}, .port-row.out`),
    busy = bar && t.closest(BUSY);
  return !!bar && !(busy && bar.contains(busy)) && looks(t).cursor !== 'pointer';
}
