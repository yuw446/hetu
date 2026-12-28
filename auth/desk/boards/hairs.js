// The width of the cards' thin lines (--hair, hairAt in camera.js) while the board is zoomed. Everything in a card takes it over from the card, so another
// width makes the browser work out the styles of all of it again. For a whole board at once that's a freeze, so a few cards get theirs in each frame, those in view first.

const AT_ONCE = 8;

/** The cards that get the new width now, and those that wait: [{ id, seen }] by what's in view. */
export const nextOf = (waiting, n = AT_ONCE) => {
  const all = [...waiting.filter((x) => x.seen), ...waiting.filter((x) => !x.seen)];
  return [all.slice(0, n), all.slice(n)];
};

/** world: the board's layer. panes(): a Map of the cards' parts by id. drawn(id): a card has its new width, for what draws its own lines. */
export function makeHairs({ world, panes, drawn, frame = requestAnimationFrame }) {
  let waiting = [],
    asked = false;
  const now = (node) => node.style.getPropertyValue('--hair');
  function some() {
    asked = false;
    const hair = now(world()),
      [first, rest] = nextOf(waiting);
    waiting = rest;
    for (const { id } of first) {
      const node = panes().get(id);
      if (!node) continue;
      if (now(node) !== hair) node.style.setProperty('--hair', hair);
      drawn(id);
    }
    if (rest.length) go();
  }
  const go = () => {
    if (asked) return;
    asked = true;
    frame(some);
  };
  /** Another width, from now on. */
  function set(hair) {
    const was = now(world());
    if (was === hair) return;
    const all = [...panes()],
      { innerWidth: w, innerHeight: h } = window;
    // Where each is, asked before anything changes.
    waiting = all.map(([id, node]) => {
      const r = node.getBoundingClientRect();
      return { id, seen: r.right > 0 && r.bottom > 0 && r.left < w && r.top < h };
    });
    // A card keeps the width it has until its turn: without one of its own it would take the board's at once.
    if (was) for (const [, node] of all) if (!now(node)) node.style.setProperty('--hair', was);
    world().style.setProperty('--hair', hair);
    if (was) go();
    else for (const { id } of waiting.splice(0)) drawn(id); // the first, with the board just opened
  }
  return { set };
}
