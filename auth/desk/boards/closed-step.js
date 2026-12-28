// Closed cards coming back (closed.js, settings/hetu-menu.js), as a step that undo knows (undo.js).
import { sameCord } from '../cords/patch.js';

/** Closed cards as what a step took off the board, for takeBack. */
export function differenceOf(rows) {
  const cords = [],
    controls = new Map();
  for (const x of rows) {
    for (const c of x.cords) if (!cords.some((y) => sameCord(y, c))) cords.push(c);
    for (const [id, some] of Object.entries(x.controls)) controls.set(id, [...(controls.get(id) || []), ...some]);
  }
  return {
    added: [],
    gone: rows.map((x) => x.pane),
    set: [...controls].map(([id, some]) => ({ id, f: [['controls', some, undefined]] })),
    plugged: [],
    pulled: cords,
    hidden: [],
    look: [],
  };
}
