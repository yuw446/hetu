// The side bar's right edge, which makes it wider or narrower: by hand, or with the arrow keys. Pulled far enough in it's the narrow bar, and
// out of that again. Pressed twice, or with Enter, it has its usual width. The width is this device's own (shared/leaf.js), since
// screens differ; whether it's narrow is kept where the button for it keeps it (tab-folds.js).
// While it's pulled only the bar moves, and what stands beside it. The board lies under it all the while and takes its new size once, at the end.
import { sizeGrip } from '../shared/leaf.js';
import { giveWidth, KIND, keptWidth, USUAL, widthRule } from './bar-width.js';

const LEAST = 208,
  MOST = 480,
  TURNS = 130, // nearer the window's edge than this it's narrow
  SNAP = 160; // how long that takes, in ms

/** The width for where the edge is pulled to, or 0 for the narrow bar. room: how wide the window is. key: by an arrow key, which takes one step past the least. */
export function widthAt(want, room, { key = false, narrow = false } = {}) {
  if (key ? (narrow ? want <= 52 : want < LEAST) : want < TURNS) return 0;
  return Math.round(Math.max(LEAST, Math.min(want, MOST, room / 2)));
}

/** desk: el, ui, STILL, tabs. place(first): do that, and show the bar and the board anew with the cards where they are (placeTabs in tabbing.js). focused(): one card fills the window. fold(): a narrow bar that's open by itself is narrow again (bar-peek.js). */
export function makeBarEdge(desk, { place, focused, fold }) {
  const { el, ui } = desk,
    on = document.body.classList,
    rule = widthRule();
  let width = keptWidth(),
    pulled = null, // while it's pulled: what moves along
    byKey = true;

  function show(size) {
    if (!pulled) {
      const was = on.contains('narrow');
      place(() => !focused() && on.add('pulling'));
      pulled = { was, narrow: was, parts: [...document.querySelectorAll(rule.selectorText)] };
      on.add('pulls');
    }
    const to = size ? widthAt(size[0], innerWidth, { key: byKey, narrow: pulled.narrow }) : USUAL,
      narrow = !to;
    if (to) width = to;
    if (narrow !== pulled.narrow) {
      pulled.narrow = narrow;
      if (!desk.STILL.matches) {
        clearTimeout(pulled.snap);
        on.add('snaps');
        pulled.snap = setTimeout(() => on.remove('snaps'), SNAP);
      }
      on.toggle('narrow', narrow);
    }
    for (const x of pulled.parts) x.style.setProperty('--bar-wide', `${width}px`);
  }
  function done() {
    if (!pulled) return;
    const { was, narrow, parts, snap } = pulled;
    pulled = null;
    clearTimeout(snap);
    place(() => {
      on.remove('pulling', 'pulls', 'snaps');
      giveWidth(rule, width);
      for (const x of parts) x.style.removeProperty('--bar-wide');
      if (narrow) fold();
      if (narrow !== was) desk.tabs.setNarrow(narrow);
    });
  }
  const grip = sizeGrip({
    el,
    kind: KIND,
    what: 'the side bar',
    class: 'edge-grip bar-edge',
    edge: true,
    now: () => [pulled ? width : ui.bar.offsetWidth, ui.bar.offsetHeight],
    reach: () => [1, 0],
    show,
    done,
  });
  grip.addEventListener('pointerdown', () => (byKey = false), true);
  grip.addEventListener('keydown', () => (byKey = true), true);
  ui.bar.append(grip);
}
