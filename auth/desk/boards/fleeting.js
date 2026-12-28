// A message over the board that goes away by itself. It waits while the pointer or the keyboard is on it, and while the page
// is out of sight, so it never goes while it's being read or before it was seen. One that asks something, or holds the only
// way to take something back, doesn't belong here.
const AGAIN = 1500; // ms between looks while something holds it
const timers = new WeakMap();

const held = (node) => document.hidden || node.matches(':hover') || node.contains(document.activeElement);

/** Call go() after ms, once nothing holds the node. Called again for the same node, it starts over. */
export function fleeting(node, ms, go) {
  clearTimeout(timers.get(node));
  const look = () => {
    if (held(node)) timers.set(node, setTimeout(look, AGAIN));
    else {
      timers.delete(node);
      go();
    }
  };
  timers.set(node, setTimeout(look, ms));
}
