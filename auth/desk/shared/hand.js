// Whether what happens on the desk was done by hand, by whoever sits at this page.
export const FRESH = 1000; // ms after a press or a turn of the wheel in which what happens counts as theirs

/**
 * What the person did last, as this page itself saw it. What a custom card's page says of the wheel or a button isn't proof of a hand, so it
 * never gets here, and turned() has it doubted instead.
 */
export function makeHand({ page = window, now = () => performance.now() } = {}) {
  let at = -Infinity,
    card = -Infinity;
  const saw = (e) => {
    if (e.isTrusted) at = now();
  };
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'wheel', 'touchend', 'gesturechange'])
    page.addEventListener(type, saw, { capture: true, passive: true });
  return {
    fresh: () => now() - at < FRESH,
    turned: () => {
      card = now();
    },
    doubted: () => now() - card < FRESH,
  };
}
