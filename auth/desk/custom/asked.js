// A menu that a custom card asked for (textmenu.js). The card says when and where it opens, so it could put one under a pointer that rests, or before
// someone who is typing, and get a press that wasn't meant: Paste would give it the clipboard. So a press there counts only when it was plainly meant.
// Only the rules are in here, so tests can run them; menu.js asks them.
export const SETTLE = 350,
  STOOD = 600,
  REST_AFTER = 2000,
  FAR = 10; // ms, ms, ms, and px that a hand resting on a mouse doesn't make

/**
 * An item is whatever stands for it, the same thing each time. now: the clock.
 * A mouse press counts on an item that the pointer moved onto, from somewhere else, after the menu opened, and at least SETTLE ms ago. A finger's or a pen's
 * never does: by finger these menus aren't used. Nor does a key: games are played with arrows and Enter, so there every key only closes the menu.
 */
export function makeGuard(now = () => performance.now()) {
  let last = null,
    start = null,
    far = false,
    on = null,
    since = 0,
    down = null;
  return {
    /** The pointer is at x, y, over this item or over none (null). A browser also says so when the menu opened under it and it didn't move. */
    move(item, x, y) {
      if (last && item !== last.item) {
        const moved = x !== last.x || y !== last.y;
        on = moved ? item : null;
        since = now();
      }
      start ||= { x, y };
      far ||= Math.hypot(x - start.x, y - start.y) >= FAR;
      last = { item, x, y };
    },
    /** The items under the pointer are others now. */
    redrawn() {
      last = start = on = down = null;
      far = false;
    },
    left(x, y) {
      last = { item: null, x, y };
      on = null;
    },
    down(item, type) {
      down = type === 'mouse' && item && item === on && far && now() - since >= SETTLE ? item : null;
    },
    /** What a key does there: 'wait' (Shift and the like, held for another one), or 'close'. Never more. */
    key: (key) => (['Shift', 'Control', 'Alt', 'Meta'].includes(key) ? 'wait' : 'close'),
    /** Whether a click on this item counts. keys: a key made it. Each press counts once. */
    click(item, keys) {
      const ok = !keys && !!item && item === down;
      down = null;
      return ok;
    },
  };
}

/**
 * The rules for a menu that a finger uses too, and whose choices can be undone (cords/drives.js): a press counts once the menu has stood for STOOD ms
 * before it began, so one that was on its way when the card opened it doesn't. Keys are as above.
 */
export function makeStood(now = () => performance.now()) {
  let since = now(),
    down = null;
  return {
    fingers: true,
    move() {},
    left() {},
    redrawn() {
      since = now();
      down = null;
    },
    down(item) {
      down = item && now() - since >= STOOD ? item : null;
    },
    key: makeGuard(now).key,
    click(item, keys) {
      const ok = !keys && !!item && item === down;
      down = null;
      return ok;
    },
  };
}

/** After a menu that a card asked for closed without a choice, that card waits before the next. One at a time, too. */
export function makeTurns(now = () => performance.now()) {
  const until = new Map();
  return {
    may: (card) => !(until.get(card) > now()),
    opened(card) {
      until.set(card, Infinity);
    },
    closed(card, chosen) {
      if (chosen) until.delete(card);
      else until.set(card, now() + REST_AFTER);
    },
  };
}
