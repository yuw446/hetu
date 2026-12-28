// In the panel for a stack's front (front.js): the choice to lay a card see-through over another one (sheets.js).
import { laidOver } from './front-rules.js';

/** now(): the stack's pane. rows(): what its front has. Answers lies(card, whole, keep): { on: the piece it lies over, over: the choice, or null when there is none }. */
export function makeLies({ el, desk, now, rows }) {
  return (c, whole, keep) => {
    const all = rows().flatMap((x) => x.pieces),
      on = all.find((x) => x.sheet === c.id);
    if (c.app !== 'made' || !(on || (desk.sheets(c.id) && !desk.marked(c.id)))) return { on, over: null };
    const free = (y) => !y.control && (!y.sheet || y.sheet === c.id),
      unders = desk
        .cards(now())
        .filter((x) => x.id !== c.id && x.app === 'made' && x.id !== now().around)
        .filter((x) => x.id === on?.card || !(desk.marked(x.id) || desk.marked(c.id)))
        .filter((x) => all.some((y) => y.card === x.id && free(y)));
    if (!unders.length) return { on, over: null };
    const over = el(
      'select',
      {
        'data-back': `over ${c.id}`,
        'aria-label': `Where ${desk.title(c.id)} lies`,
        onchange: (e) => keep(laidOver(rows(), c.id, e.target.value), [c.id, e.target.value].filter(Boolean)),
      },
      el('option', { value: '' }, whole || on ? 'In a place of its own' : 'Not shown'),
      unders.map((x) => el('option', { value: x.id, selected: on?.card === x.id }, `On top of ${desk.title(x.id)}`)),
    );
    return { on, over };
  };
}
