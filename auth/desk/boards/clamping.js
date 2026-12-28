// Locked controls: a board that's only looked at. Play mode (playing.js) keeps how a board is made and lets its cards be used; here what's on the cards holds
// still too, so a slider doesn't move under a finger that meant to scroll. Cords, timers and agents go on working the controls, since this is only about slips by hand.
//
// It's a switch of its own beside play mode, for one person and one board, kept as that is. A board whose controls are locked is in play mode as well (isFixed),
// and unlocking them leaves it as it was before: open for editing, or in play mode.
import { FREE_STILL, PRESSED } from './fixed.js';

/** desk: ui, here(), homeOf(id), and clamps, the boards it's on for (makeFixed). held(id): says that it's locked. */
export function makeClamping(desk) {
  const { ui, here, homeOf } = desk;
  /** Whether the controls of this card are locked: by the open board, or by its own when it's shown on another. */
  const clamped = (id = null) => desk.clamps.has(here().id) || (!!id && desk.clamps.has(homeOf(id)));
  /** What's pressed in a card, if that's locked: null where a press is only for looking, or answers a question. */
  function lockedAt(target) {
    const pane = target.closest?.('.pane[data-id]');
    return pane && clamped(pane.dataset.id) && !target.closest(FREE_STILL) ? pane : null;
  }
  const under = (pane, { clientX: x, clientY: y }) =>
    [...pane.querySelectorAll(PRESSED)].some((n) => {
      const r = n.getBoundingClientRect();
      return r.width > 0 && !n.closest(FREE_STILL) && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  /** The controls take no press (clamped.css), so what holds or moves them never hears of one, while scrolling, two fingers and menus work through them. Here is
   *  what a style can't keep: keys, a card shown from a locked board on another one, and saying why nothing happened. */
  function guard(held) {
    const box = ui.stage.parentNode,
      on = (type, hear, more) =>
        box.addEventListener(
          type,
          (e) => {
            const pane = lockedAt(e.target);
            if (pane) hear(e, pane);
          },
          { capture: true, ...more },
        ),
      no = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
    for (const type of ['pointerdown', 'mousedown'])
      on(type, (e) => {
        if (!e.button && e.target.closest(PRESSED)) no(e);
      });
    on(
      'touchstart',
      (e) => {
        if (e.touches.length === 1 && e.target.closest(PRESSED)) e.preventDefault();
      },
      { passive: false },
    );
    // Told at the end of a press, so a finger that scrolls past a slider hears nothing.
    on('click', (e, pane) => {
      no(e);
      if (under(pane, e)) held(pane.dataset.id);
    });
    on('dblclick', no);
    on('keydown', (e, pane) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Escape', 'Shift'].includes(e.key)) return;
      if (e.target.closest(PRESSED)) {
        no(e);
        held(pane.dataset.id);
      } else e.stopPropagation(); // arrows still scroll what has the focus
    });
    for (const type of ['beforeinput', 'paste', 'cut', 'drop', 'dragstart']) on(type, no);
  }
  let tell = () => {};
  /** What to call when it's turned on or off. */
  const hear = (fn) => void (tell = fn);
  /** Show it on the cards. */
  function show() {
    const on = clamped();
    for (const node of [ui.stage, ui.deck]) node.classList.toggle('clamped', on);
    const at = document.activeElement;
    if (at?.matches?.('input, textarea, select, [contenteditable]') && lockedAt(at)) at.blur(); // a keyboard that's up goes away
    tell(); // pages in cards hold their own (custom/clamp.js)
  }
  return { clamped, guard, hear, show };
}
