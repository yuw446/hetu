// An empty place: a card that stands for an app or a note nobody has chosen yet, as on a board from someone else's file
// (boardfile.js). Its cords stay plugged in, and nothing comes through them until something is chosen.
import { icon } from '../shared/icons.js';
import { findNotes } from '../notes/notes.js';

/** h: the desk's helpers. choices: [{ name, label, icon }], the apps that can go here. name: what was here. note: { write(), pick(id) } when a note goes here. */
export function emptyView(h, { hint = '', name, choices = [], choose, note = null }) {
  const { el, fill } = h;
  const row = (i, label, onclick) =>
    el('li', {}, el('button', { type: 'button', onclick }, icon(i), el('span', {}, label)));
  const list = el(
    'ul',
    { class: 'card-pick' },
    note
      ? [
          row('pencil', 'Write a new note', note.write),
          row('search', 'Choose one of your notes', () => fill(root, findNotes(h, note.pick))),
        ]
      : choices.map((c) => row(c.icon, c.label, () => choose(c.name))),
  );
  const none = !note && !choices.length,
    root = el(
      'div',
      { class: 'card-look text empty-place' },
      el('p', {}, hint || (note ? 'A note of yours goes here.' : `${name} was here.`)),
      none
        ? el('p', { class: 'card-empty' }, 'None of your apps can go here. The rest of the board works without it.')
        : list,
    );
  return el('div', { class: 'card-root' }, root);
}
