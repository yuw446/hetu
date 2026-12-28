// The narrow side bar opens by itself while it's wanted, and folds after. It's a choice in Settings, off until then (tab-folds.js keeps it).
// With a mouse: rest on the bar, and leave it. With a finger: hold it, then touch elsewhere or open a board. With the keyboard: go to something in it, and
// out of it again, or Escape. It opens over the board, which keeps its size and place. Whatever began in the bar keeps it open: a menu, a name being typed, a board being dragged.

const REST = 250, // how long a mouse rests on it first, so that passing by does nothing
  LEAVE = 300, // how long after it's left it folds, so that a slip over the edge does nothing
  HOLD = 320, // a finger's hold, as long as the one that picks up a board (carry.js)
  FAR = 8; // moved further than this, a finger scrolls

/** The row for it in Settings. folds: tab-folds.js. */
export const peekRow = (folds) => ({
  id: 'set-peek',
  name: 'Side bar opens on hover',
  about:
    'When the side bar shows only the icons, rest the mouse on it and it opens over the board. It folds when you leave. By touch, press and hold it, then touch anywhere else to fold it.',
  on: folds.peeks(),
  set: async (on) => {
    folds.setPeeks(on);
    return true;
  },
});

/** desk: ui, tabs. folds: tab-folds.js. show(): the bar as it should be now, open or narrow (tabbing.js), which asks on(). */
export function makeBarPeek(desk, { folds, show }) {
  const { ui } = desk,
    { bar } = ui,
    body = document.body.classList;
  let open = false,
    over = false, // the mouse is on the bar
    moved = false, // and has moved there: one that was there as the page came, or that the bar slid under, asks for nothing
    keys = false, // the keyboard is in it
    touched = false, // a finger opened it, and there's no leaving to wait for
    press = null, // a finger that's on the narrow bar
    ate = false, // that finger opened the bar, so it presses nothing
    timer = 0;

  const able = () => !open && folds.peeks() && body.contains('narrow') && !desk.tabs.carrying();
  /** Something that began in the bar goes on, so it stays. */
  const busy = () =>
    body.contains('pulls') ||
    desk.tabs.carrying() ||
    !!bar.querySelector('.tab-input, [aria-haspopup][aria-expanded="true"]') ||
    !!document.querySelector('.ctx, .confirm:not([hidden]), dialog[open]');
  const wanted = () => over || touched || (keys && bar.contains(document.activeElement));

  function turn(on) {
    clearTimeout(timer);
    if (open === on) return;
    open = on;
    touched = false;
    show();
  }
  /** Fold once nothing keeps it open. */
  function leave() {
    clearTimeout(timer);
    if (!open) return;
    timer = setTimeout(() => {
      if (wanted()) return;
      if (busy()) leave();
      else turn(false);
    }, LEAVE);
  }
  function rest() {
    clearTimeout(timer);
    if (!open)
      timer = setTimeout(() => {
        if (over && able()) turn(true);
      }, REST);
  }

  // ---- a mouse ----
  bar.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    over = true;
    moved = false;
  });
  bar.addEventListener('pointermove', (e) => {
    if (moved || !over || e.pointerType !== 'mouse' || e.buttons) return;
    moved = true;
    rest();
  });
  bar.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    over = keys = false;
    leave();
  });

  // ---- a finger, or any press ----
  bar.addEventListener(
    'pointerdown',
    (e) => {
      ate = false;
      if (e.pointerType === 'mouse') return clearTimeout(timer);
      if (!e.isPrimary || !able()) return;
      e.stopPropagation(); // the hold opens the bar, and in the open one it picks a board up
      press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        press = null;
        if (!able()) return;
        ate = true;
        turn(true);
        touched = true;
        navigator.vibrate?.(10);
      }, HOLD);
      e.target.addEventListener(
        'touchend',
        (t) => {
          if (ate && t.cancelable) t.preventDefault();
          setTimeout(() => (ate = false), LEAVE); // a menu for the hold can come after it
        },
        { passive: false, once: true },
      );
    },
    true,
  );
  const lifted = () => {
    if (press) clearTimeout(timer);
    press = null;
  };
  addEventListener('pointermove', (e) => {
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > FAR) lifted();
  });
  addEventListener('pointercancel', lifted, true);
  addEventListener(
    'pointerup',
    (e) => {
      lifted();
      if (e.pointerType === 'mouse' && over) rest();
    },
    true,
  );
  // Some browsers open a menu of their own for a hold.
  bar.addEventListener(
    'contextmenu',
    (e) => {
      if (!press && !ate) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  const elsewhere = () => {
    if (!open || busy()) return;
    touched = keys = false;
    leave();
  };
  addEventListener('pointerdown', (e) => !bar.contains(e.target) && elsewhere(), true);
  // A press in a card's own page is only heard of so.
  addEventListener('blur', () => document.activeElement?.tagName === 'IFRAME' && elsewhere());
  bar.addEventListener('click', (e) => {
    if (touched && e.target.closest('.tab[data-board], .pinned-card') && !bar.querySelector('.tab-picked')) elsewhere();
  });

  // ---- the keyboard ----
  // Only when it goes there by its own keys. A menu that Escape closed gives it back to the bar too, after the mouse has left.
  let went = false;
  addEventListener('keydown', (e) => (went = /^(Tab|Arrow|Home|End)/.test(e.key)), true);
  bar.addEventListener('focusin', (e) => {
    if (!went || !e.target.matches(':focus-visible')) return;
    keys = true;
    if (able()) turn(true);
  });
  bar.addEventListener('focusout', leave);
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || busy()) return;
    keys = over = false;
    turn(false);
  });

  return {
    on: () => open,
    /** It isn't narrow any more, or there's no side bar: nothing to fold. */
    drop() {
      clearTimeout(timer);
      open = touched = false;
    },
  };
}
