// The bar of a pressed card or cord and the one of chosen cards: they put them where they like on the board (shared/floats.js). They have one place between them, kept on this device,
// since only one shows at a time. Until they move them, and once they put them back, they stand where standBars has them (bars.js).
import { fill } from '../shared/el.js';
import { icon } from '../shared/icons.js';
import { makeFloat } from '../shared/floats.js';

const PLACE = 'hetu-desk:picked-place';
// The board's buttons, what tells of something, and what runs on the board where that has its own place: once it was moved, it makes way for these.
const AVOID =
    '.picked.undo, .starts-bar, .zoom, .add, .hold-keys, .board-set, .goes, .trail, .who, .halt-pill, .wrong-pill:not(.over-card), .doing-bar:not(.moved, .fading)',
  BESIDE = '.load-chip, .doing-bar.moved';

const grips = new WeakMap();
/** What such a bar shows now, after the grip it's carried by. */
export const fillBar = (bar, ...kids) => fill(bar, grips.get(bar), ...kids);
/** The first of its own buttons that can be pressed. */
export const firstOf = (bar) => bar.querySelector('button:enabled:not(.picked-grip)');

/** bars: on the page already. stages: as makeFloat takes them. */
export function makeMovable(el, bars, stages) {
  for (const root of bars) {
    const says = 'Drag to move this bar',
      grip = el(
        'button',
        { type: 'button', class: 'picked-grip', title: says, 'aria-label': `${says}. The arrow keys move it` },
        icon('grip'),
      );
    grips.set(root, grip);
    makeFloat({ root, stages, key: PLACE, keys: grip, centred: true, avoid: AVOID, beside: BESIDE });
  }
}
