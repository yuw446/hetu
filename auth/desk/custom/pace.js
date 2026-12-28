// How custom cards start while a board loads, so that Hetu itself goes on answering. In Firefox and Safari a card's code runs on the same thread as Hetu's page: cards that all
// start at once keep every press waiting until the last one is in. So only a few start at a time, none right after someone pressed something, and those that draw with the graphics
// card, which can stop the whole page for a second or more, not while they have a menu or a window open.
import { canHere } from './apart.js';

const ALIKE = 4000, // ms a card may take to come up before it's no longer counted as starting
  SOON = 150, // ms after a press in which no card starts
  HEAVY_SOON = 1000,
  MOST = 3000, // ms a card waits for the person at most
  HEAVY_MOST = 20_000,
  LOOK = 20; // ms between looks
const OPEN_NOW = 'dialog[open], .ctx, .menu:not([hidden])';

/**
 * alone(): whether cards run apart from Hetu's page. busy(): whether the person has a menu or a window open. pressed(): when they last pressed something. rest(ms): a pause.
 */
export function makePace({ alone, busy, pressed, now = () => performance.now(), rest }) {
  const starting = new Map(); // card → { since, still }
  const most = () => (alone() ? 4 : 1);
  return {
    /** Comes when this card may start. still(): whether it's still wanted. asked: the person pressed for it, so it doesn't wait for them. Answers whether it's still wanted. */
    async turn(v, { still, asked = false }) {
      const from = now();
      for (;;) {
        if (!still()) return false;
        const t = now();
        for (const [x, one] of starting) if (t - one.since > ALIKE || !one.still()) starting.delete(x);
        const hold =
          !asked &&
          t - from < (v.heavy ? HEAVY_MOST : MOST) &&
          (t - pressed() < (v.heavy ? HEAVY_SOON : SOON) || (v.heavy && busy()));
        if (!hold && [...starting.keys()].filter((x) => x !== v).length < most()) break;
        await rest(LOOK);
      }
      starting.set(v, { since: now(), still });
      return true;
    },
    /** It's in, or it won't come. */
    up: (v) => starting.delete(v),
  };
}

let last = -Infinity;
if (globalThis.window?.document)
  for (const type of ['pointerdown', 'keydown', 'wheel'])
    globalThis.addEventListener?.(
      type,
      () => {
        last = performance.now();
      },
      { capture: true, passive: true },
    );
const paces = new WeakMap();
/** The one for these cards: all the custom cards on the page. */
export function paceOf(views) {
  if (!paces.has(views))
    paces.set(
      views,
      makePace({
        alone: () => !globalThis.window || canHere(),
        busy: () => !!document.querySelector?.(OPEN_NOW),
        pressed: () => last,
        rest: (ms) =>
          new Promise((go) => {
            setTimeout(go, ms);
          }),
      }),
    );
  return paces.get(views);
}
