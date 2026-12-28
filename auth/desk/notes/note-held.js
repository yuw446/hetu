// A note on a board in play mode is only read: a press on its text doesn't open the box to write in, so no keyboard comes up on a tablet.
// Links, files, ticks and scrolling work as ever. The pencil on its bar (note-pen.js) lets their write in that one note, until they're done with it.

import { showPen } from './note-pen.js';

/** The place they pressed last in the note, or the top of what shows, as the editor takes it. Kept in parts of the page, since the board may have moved since. */
function placeIn(root, page, last) {
  const room = root.getBoundingClientRect(),
    r = page.getBoundingClientRect(),
    y = last?.page === page ? r.top + last.y * r.height : NaN;
  return y > room.top && y < room.bottom
    ? { x: r.left + last.x * r.width, y, from: last.from }
    : { x: r.left + 4, y: Math.max(r.top, room.top) + 8 };
}

/**
 * Gives root.showHeld(), which shows the note as it can be used now, and root.pen: { may(), on(), press() }, for writing in it all the same.
 * held: is(), whether its board is held still, and mayPen(), whether that's play mode and nothing more. writes(): whether the writing box is open.
 * start(how): open it. stop(): leave it.
 */
export function heldNote(root, { held, writes, start, stop }) {
  let was = false,
    last = null,
    coming = false; // the writing box is on its way
  const page = () => root.querySelector(':scope > .notes-view');
  root.showHeld = () => {
    if (root.penned && (!held.mayPen() || !(writes() || coming))) root.penned = false;
    const on = held.is() && !root.penned,
      empty = page()?.querySelector(':scope > .empty');
    root.classList.toggle('only-read', on);
    page()?.setAttribute('aria-label', `${page().dataset.title}.${on ? '' : ' Click or press Enter to edit.'}`);
    if (empty) empty.textContent = on ? 'Empty.' : 'Empty. Click to write.';
    if (on && !was) {
      // only as it begins: a text that couldn't be saved stays open, to be sorted out
      if (root.contains(document.activeElement)) document.activeElement.blur();
      if (writes()) stop();
    }
    was = on;
    showPen(root);
  };
  root.pen = {
    may: () => held.mayPen(),
    on: () => !!root.penned || writes(),
    async press() {
      if (!held.mayPen()) return void held.refuse();
      if (root.pen.on()) {
        root.penned = was = false; // so it's held again, as when play mode begins
        return root.showHeld();
      }
      if (!page()) return;
      root.penned = coming = true;
      root.showHeld();
      try {
        await start(placeIn(root, page(), last));
      } finally {
        coming = false;
        root.showHeld();
      }
    },
  };
  root.addEventListener('click', (e) => {
    const p = page(),
      r = p?.contains(e.target) && p.getBoundingClientRect();
    if (!r?.height) return;
    let from = p.querySelector('.note-entry') ? e.target : null; // in a note with entries, the block that was pressed
    if (from === p || from?.matches('.note-entry')) from = from.firstElementChild;
    while (from && from.parentElement !== p && !from.parentElement.matches('.note-entry')) from = from.parentElement;
    last = { page: p, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, from };
  });
}
