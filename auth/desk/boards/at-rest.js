// Work that can wait until the board rests: once nothing has asked for it for a while, and the browser has a moment.

const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 0));

/** Answers what to call whenever something changed: fn runs once, when that has stopped for as long as wait. */
export function whenAtRest(fn, { wait = 1000, later = setTimeout, never = clearTimeout, soon = idle } = {}) {
  let due = 0;
  return () => {
    never(due);
    due = later(() => soon(fn), wait);
  };
}
