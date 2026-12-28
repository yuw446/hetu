// Whether what opens may put the caret in its text field. With a mouse or keys it does, so that they can type at once. After a finger or a
// pencil it doesn't: that would bring up a tablet's own keyboard, over half of what just opened. A press on the field brings it.

let last = null; // what was used last: 'keys', 'mouse', 'touch' or 'pen'. null: not known, as after a press inside a card's own page
// The server reads some of the desk's files too, and has no page.
if (typeof window !== 'undefined') {
  addEventListener('pointerdown', (e) => (last = e.pointerType || null), true);
  addEventListener('keydown', () => (last = 'keys'), true);
  addEventListener('blur', (e) => e.target === window && (last = null), true);
}

const byFinger = () => (last ? last === 'touch' || last === 'pen' : matchMedia('(pointer: coarse)').matches);
const NOT_TYPED = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];
const typed = (el) =>
  !!el && (el.matches('textarea') || el.isContentEditable || (el.matches('input') && !NOT_TYPED.includes(el.type)));

function land(el) {
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/**
 * Start in a field, because something opened or was done, not because they pressed the field. After a finger the focus goes to instead, the part
 * the field is in, or stays where it is. scroll: bring the field into view too.
 */
export function startIn(field, instead = null, { scroll = false } = {}) {
  if (!field || document.activeElement === field) return;
  if (!byFinger() || !typed(field)) field.focus({ preventScroll: !scroll });
  else if (instead) land(instead);
}

/** Tabs that a pointer presses: Chrome puts the keyboard's frame on them with the next key, whichever it is, like the Shift of a shortcut. With this it waits for one that goes along the tabs or presses one. */
export function calmTabs(tabs) {
  tabs.addEventListener('pointerdown', () => tabs.classList.add('by-press'));
  tabs.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) tabs.classList.remove('by-press');
  });
  tabs.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !tabs.contains(e.relatedTarget)) tabs.classList.remove('by-press');
  });
  return tabs;
}

/** Open a window (a <dialog>), and start in first. Without first the browser takes the first thing that can have the focus, but after a finger the window itself. */
export function showWindow(dialog, first = null) {
  if (byFinger()) {
    // The browser would go to the first field by itself. While it opens, nothing in it can have the focus.
    const parts = [...dialog.children].filter((x) => !x.inert);
    for (const x of parts) x.inert = true;
    dialog.showModal();
    for (const x of parts) x.inert = false;
    land(dialog);
  } else dialog.showModal();
  if (first) startIn(first, dialog, { scroll: true });
}
