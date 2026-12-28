// In which card someone types just now, so that no agent is given a picture of it (looking.js). Nothing of what's typed is kept, only where and when.
const AFTER = 10_000, // ms that a card counts after the last key
  FIELD =
    'textarea, input:not([type="range"], [type="checkbox"], [type="radio"], [type="color"], [type="button"], [type="submit"]), [contenteditable]:not([contenteditable="false"])';

export function makeTyping({ page = document, now = () => performance.now() } = {}) {
  const at = new WeakMap(), // card's element → when it was last typed in
    typed = new WeakSet(), // the fields that were typed in since the page was opened
    cardOf = (x) => x?.closest?.('.pane');
  let was = null;
  /** The card that has the keyboard. Of a frame it's unknown what goes on in it, so one that has the keyboard counts as typed in. */
  const here = () => {
    const a = page.activeElement;
    return page.hasFocus() && a?.matches(`${FIELD}, iframe`) ? cardOf(a) : null;
  };
  const stamp = (card) => card && at.set(card, now());
  /** The keyboard went somewhere: the card it was in counts from now on. */
  function moved() {
    const is = here();
    if (was !== is) stamp(was);
    was = is;
  }
  const later = () => setTimeout(moved); // the page knows where it went a moment after it's told
  for (const type of ['focusin', 'focusout']) page.addEventListener(type, later, true);
  for (const type of ['focus', 'blur']) page.defaultView.addEventListener(type, later);
  page.addEventListener(
    'input',
    (e) => {
      if (!e.target.matches?.(FIELD)) return;
      typed.add(e.target);
      stamp(cardOf(e.target));
    },
    true,
  );
  return {
    /** Whether the keyboard is in this card, or something was typed there just before. */
    in: (card) => here() === card || now() - (at.get(card) ?? -Infinity) < AFTER,
    /** Whether this part of one of Hetu's own cards shows what was typed there and may not be saved. A card that saves it all itself says so (data-saves), and the
     *  words over a prompt's field (prompt.js) go with it. */
    left: (x) =>
      !x.closest('[data-saves]') &&
      (typed.has(x) || (x.matches('.ask-ink') && [...x.parentElement.children].some((y) => y !== x && typed.has(y)))),
  };
}
