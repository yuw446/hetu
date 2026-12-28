// The cards while the board is far away and drawn as shapes (far.js): no key reaches them and they aren't read aloud. `inert` says so, but all that's in the
// cards takes it over, so setting it makes the browser work out the styles of the whole board. So it's set once the board has stayed far away, and never while zooming on through.

/** world(): the board's layer. Answers what to call with whether it's far away. */
export function makeHush(world, { wait = 800, later = setTimeout, never = clearTimeout } = {}) {
  let due = 0;
  return (far) => {
    never(due);
    if (far) due = later(() => (world().inert = true), wait);
    else if (world().inert) world().inert = false;
  };
}
