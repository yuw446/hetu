// The pencil on a note's bar in play mode, to put something right without leaving it (note-held.js has the rest). With a mouse it shows while the
// card is pointed at; after a finger, once the note was tapped. It keeps its place all along, so the name beside it never moves (note-card.css).
import { setIcon } from '../shared/icons.js';

let blind = null; // the card a finger is on whose pencil didn't show as it came down: some browsers count a finger as pointing, and the pencil would come up under it
const penOf = (id) => document.querySelector(`.pane[data-id="${CSS.escape(id)}"] .notes`)?.pen;
const say = (button, on) => {
  setIcon(button, 'pencil', on ? 'Done writing' : 'Write in this note');
  button.setAttribute('aria-pressed', String(on));
};

export const penButton = (iconButton, id) =>
  iconButton('pencil', 'Write in this note', (e) => e.currentTarget.closest('.pane') !== blind && penOf(id)?.press(), {
    'data-act': 'pen',
    'aria-pressed': 'false',
  });
/** The same in the card's menu. */
export function penItem({ id }) {
  const pen = penOf(id);
  if (!pen?.may()) return null;
  return { label: pen.on() ? 'Done writing' : 'Write in this note', icon: 'pencil', onSelect: () => pen.press() };
}
/** Show on the button whether this note is being written in. */
export function showPen(root) {
  const button = root.closest('.pane')?.querySelector(':scope > .pane-bar [data-act="pen"]');
  if (button) say(button, root.pen.on());
}

/** The card that was tapped shows its pencil, until something else is pressed. */
export function hearTaps() {
  addEventListener(
    'pointerdown',
    (e) => {
      const at = e.pointerType === 'mouse' ? null : e.target.closest?.('.pane');
      blind = at && !at.matches('.tapped, :has(.notes.writing)') ? at : null;
      for (const pane of document.querySelectorAll('.pane.tapped'))
        if (!pane.contains(e.target)) pane.classList.remove('tapped');
    },
    true,
  );
  addEventListener('keydown', () => (blind = null), true);
  addEventListener('click', (e) => e.target.closest?.('.pane:has(.notes)')?.classList.add('tapped'), true);
}
