// A button that does more when it's pressed and held, by the mouse, a finger or a pen: the arrow that collapses a card (frames.js).
const LONG = 450, // ms: just before a finger that rests opens a card's menu (menu.js), which leaves these buttons alone
  STILL = 8; // px it may move meanwhile
const holds = new WeakMap();

/** more(): what holding it does now, { label, go }, or null when it does nothing more than a press. */
export function onHold(button, more) {
  holds.set(button, more);
  button.dataset.holds = '';
  let timer = 0,
    from = null,
    done = false;
  const stop = () => {
    clearTimeout(timer);
    from = null;
  };
  button.addEventListener('pointerdown', (e) => {
    stop();
    done = false;
    if (!e.isPrimary || e.button !== 0) return;
    from = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      stop();
      const now = button.isConnected && more();
      if (!now) return;
      done = true;
      swallow(e.pointerId);
      navigator.vibrate?.(10);
      now.go();
    }, LONG);
  });
  button.addEventListener('pointermove', (e) => {
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > STILL) stop();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, stop);
  // Android asks for a menu when a finger rests. With the mouse, the right button still opens the card's.
  button.addEventListener('contextmenu', (e) => {
    if (!from && !done) return;
    e.preventDefault();
    e.stopPropagation();
  });
  return button;
}

/** What holding this button does now, for a list that has a line for it instead (bar-room.js). */
export const holdOf = (button) => holds.get(button)?.() || null;

/** Letting go isn't a press as well, on whatever is under the pointer by then. */
function swallow(id) {
  const eat = (e) => {
    if (!e.detail) return; // a key's
    e.preventDefault();
    e.stopPropagation();
    end();
  };
  const end = () => {
    removeEventListener('click', eat, true);
    removeEventListener('pointerdown', end, true);
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', up, true);
  };
  const up = (e) => {
    if (e.pointerId === id) setTimeout(end, 400);
  };
  addEventListener('click', eat, true);
  addEventListener('pointerdown', end, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);
}
