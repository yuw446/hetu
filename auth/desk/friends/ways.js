// The two ways to share, at the top of "Share live…" (friends-window.js): Present and Work together, what each means, and what every friend may do in the second.
import { levelPicker } from '../agents/board-people.js';

/** what: what the window asks for. stays: what's said of a board that stays shared. chosen(together): the other way was picked. levels(): { people, chosen } of the last look. */
export function makeWays({ el, board, what, stays, chosen, levels, told, soon, wrong }) {
  const way = (on, name, says) =>
    el(
      'label',
      { class: 'show-way' },
      el('input', {
        type: 'radio',
        name: 'show-way',
        value: on ? 'with' : '',
        checked: !on,
        onchange: () => chosen(on),
      }),
      el('span', {}, el('b', {}, name), el('small', {}, says)),
    );
  const row = el(
      'div',
      { class: 'show-ways', role: 'radiogroup', 'aria-label': 'What friends can do' },
      way(false, 'Present', 'They watch what you do.'),
      way(true, 'Work together', 'They change this board with you.'),
    ),
    about = el('p', {});
  /** What the left side says goes by the way that's chosen. */
  function draw() {
    for (const r of row.querySelectorAll('input')) r.checked = !!r.value === !!what.together;
    about.textContent = what.stays
      ? stays
      : what.together
        ? 'They may move the ticked cards, set sliders, plug in cords, and add notes, sliders and buttons. All else stays yours. Edit or Look stays as you set it, until you change it. An email with a link has your name and email address. What they saw can’t be taken back.'
        : 'An email with a link has your name and your email address. Friends follow what you do, and change nothing but the notes you let them write in. What they saw or copied can’t be taken back.';
  }
  /** What this friend may do. Someone who's in already: it counts at once. Before that it goes with the start, and its one check. */
  function levelOf(x, isIn) {
    const { people, chosen: were } = levels();
    if (isIn && people) return levelPicker({ el, board, address: x, people, wrong, told });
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
