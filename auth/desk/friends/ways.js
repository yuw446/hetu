// The two ways to share, at the top of "Share live…" (friends-window.js): Present and Work together, what each means, and what every friend may do in the second.
import { levelPicker } from '../agents/board-people.js';

/** info(id, about, text): an info icon. what: what the window asks for. chosen(together): the other way was picked. levels(): { people, chosen } of the last look. */
export function makeWays({ el, info, board, what, chosen, levels, told, soon, wrong }) {
  const way = (on, name, says, more) =>
    el(
      'div',
      { class: 'show-way' },
      el(
        'label',
        {},
        el('input', {
          type: 'radio',
          name: 'show-way',
          value: on ? 'with' : '',
          checked: !on,
          onchange: () => chosen(on),
        }),
        el('span', {}, el('b', {}, name), el('small', {}, says)),
      ),
      info(`show-way-${on ? 'with' : 'show'}`, `About ${name}`, more),
    );
  const row = el(
      'div',
      { class: 'show-ways', role: 'radiogroup', 'aria-label': 'What friends can do' },
      way(
        false,
        'Present',
        'They watch you.',
        'Friends follow what you do. They change nothing but the notes you let them write in.',
      ),
      way(
        true,
        'Work together',
        'They edit with you.',
        'Friends may move the ticked cards, set sliders and sound cards, connect cords, and add notes, sliders and buttons. All else stays yours. What you set for a friend, Edit or Look, stays until you change it.',
      ),
    ),
    about = el('p', { class: 'site-stays show-told' });
  /** What the left side says goes by the way that's chosen. */
  function draw() {
    for (const r of row.querySelectorAll('input')) r.checked = !!r.value === !!what.together;
    // In the open, not behind an icon: what they get to know, and that it stays with them.
    about.textContent = `${what.together ? 'They see the label and unit of a ticked slider. ' : ''}${
      what.stays
        ? 'What they see can’t be taken back.'
        : 'The email they get has your name and email address, and what they see can’t be taken back.'
    }`;
  }
  /** What this friend may do. Someone who's in already: it counts at once. Before that it goes with the start, and its one check. */
  function levelOf(x, isIn) {
    const { people, chosen: were } = levels();
    if (isIn && people)
      return levelPicker({
        ...{ el, board, address: x, people, wrong },
        told(is) {
          delete what.levels?.[x]; // set by hand since, so the next Update leaves it
          told(is);
        },
      });
    const now = what.levels?.[x] || were?.[x] || 'keep';
    return el(
      'select',
      {
        class: 'u-pick',
        'aria-label': `What ${x} may do`,
        onchange: (e) => {
          what.levels = { ...what.levels, [x]: e.currentTarget.value };
          soon(0);
        },
      },
      ...[now === 'keep' ? ['keep', 'As before'] : null, ['edit', 'Edit'], ['look', 'Look']]
        .filter(Boolean)
        .map(([v, t]) => el('option', { value: v, selected: v === now }, t)),
    );
  }
  return { row, about, draw, levelOf };
}
