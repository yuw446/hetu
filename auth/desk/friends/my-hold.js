// The shared card that's in their hands on the page friends see (leading.js sends it): the one they press, or else the one with the keyboard. Only the card is said.
const LINGERS = 1500, // ms after a press, so that it doesn't blink from press to press
  KEYS =
    'input:not([type="checkbox"], [type="radio"], [type="button"]), textarea, select, iframe, [contenteditable]:not([contenteditable="false"])';

export function makeMyHold({ now }) {
  let pressed = '',
    at = -Infinity;
  const shown = (id) => (now.cards.includes(id) ? id : null);
  return {
    /** hand: where they point (pointing.js). The card's id, or null. */
    of(hand) {
      if (hand?.down) [pressed, at] = [hand.card, performance.now()];
      if (performance.now() - at < LINGERS) return shown(pressed);
      const el = document.hasFocus() && document.activeElement;
      return el && el.matches(KEYS) ? shown(el.closest('.pane')?.dataset.id) : null;
    },
    about(x) {
      now = x;
    },
  };
}
