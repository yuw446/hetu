// A custom card on a board whose controls are locked (boards/clamping.js), in the card's own page (made-frame.js), so nothing here needs another file. No press or
// key of a person reaches the card's code, so a finger that scrolls over a slider moves nothing. What cords bring in, and what the card does by itself, goes on.
//
// It's put on the page's window before any of the card's code, and after the desk's own listeners there: scrolling, zooming the board and menus work as ever.
const TAKES =
  'button, input, select, textarea, label, summary, canvas, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"], [contenteditable]';
const OWN = 'input, select, textarea, [contenteditable]'; // the browser itself moves or opens these, whoever hears of the press
const FREE = 'a[href], [data-look]'; // links, and buttons that only change what's looked at

/** Answers a function that says whether it's locked now. wire: the port to the desk. It says held, true or false, and hears refused when a press was meant for something in here. */
export function makeClamp(wire) {
  let on = false;
  const began = new Map(); // a pointer that went down while it's locked → where, and whether on something to press
  const near = (e, what) => (e.target instanceof Element ? e.target.closest(what) : null),
    mine = (e) => on && e.isTrusted && !near(e, FREE);
  const hear = (types, does) => {
    for (const type of types) addEventListener(type, does, { capture: true, passive: false });
  };
  const quiet = (e, all = false) => {
    e.stopImmediatePropagation();
    if ((all || near(e, OWN)) && e.cancelable) e.preventDefault();
  };
  wire.addEventListener('message', ({ data }) => {
    if (typeof data?.held !== 'boolean' || data.held === on) return;
    on = data.held;
    if (on && document.activeElement?.matches?.(OWN)) document.activeElement.blur();
  });
  hear(['pointerdown'], (e) => {
    if (e.button || !mine(e)) return void began.delete(e.pointerId);
    const takes =
      !!near(e, TAKES) || ['pointer', 'grab', 'ew-resize', 'ns-resize'].includes(getComputedStyle(e.target).cursor);
    began.set(e.pointerId, { x: e.clientX, y: e.clientY, takes });
    quiet(e);
  });
  hear(['pointermove'], (e) => began.has(e.pointerId) && e.stopImmediatePropagation());
  hear(['pointerup', 'pointercancel'], (e) => {
    const at = began.get(e.pointerId);
    if (!at) return;
    began.delete(e.pointerId);
    e.stopImmediatePropagation();
    const still = Math.hypot(e.clientX - at.x, e.clientY - at.y) < 10;
    if (at.takes && e.type === 'pointerup' && (still || e.pointerType === 'mouse')) wire.postMessage({ refused: true });
  });
  // One finger only: two are the board's, to zoom it. A finger that went down before it was locked still ends as it began.
  hear(['mousedown', 'touchstart'], (e) => {
    if (mine(e) && !e.button && !(e.touches?.length > 1)) quiet(e);
  });
  hear(['mousemove', 'mouseup', 'touchmove', 'touchend'], (e) => {
    if (mine(e) && began.size && !(e.touches?.length > 1)) e.stopImmediatePropagation();
  });
  hear(['click', 'dblclick', 'beforeinput', 'paste', 'cut', 'drop', 'dragstart'], (e) => mine(e) && quiet(e, true));
  hear(['keydown'], (e) => {
    if (!mine(e) || e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Escape', 'Shift'].includes(e.key)) return;
    const takes = near(e, TAKES);
    quiet(e, !!takes);
    if (takes) wire.postMessage({ refused: true });
  });
  return () => on;
}
