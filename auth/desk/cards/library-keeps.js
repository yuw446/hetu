// "Save to library…" asks which settings a new card from there begins with: the changed ones of Hetu's own cards, and what a custom card saved, with a tick
// each. The rows are those of "Paste settings" (custom/paste-window.js), and src/cards/library-keeps.js says what's in them.
import { KEY } from './shape-rules.js';
import { saysOf, tickRows } from '../custom/paste-window.js';

/** A page from elsewhere keeps all it has under this one name (made-frame.js). */
const WHOLE = ['', 'hetu:kept'];

/** rows: what the server says. several: whether they're of more than one card. titleOf(card), labelOf(card, name): what the card and its setting are called. Answers
 *  { node, keep() }, keep being the ticked ones as [card, name], or null when nothing was changed. */
export function askKeeps({ el, rows, several, titleOf, labelOf }) {
  if (!rows.some((r) => r.why !== 'own')) return null;
  const its = rows.map((r) => {
    const label = r.own
      ? several
        ? ''
        : 'Its settings'
      : WHOLE.includes(r.name)
        ? 'What it saved'
        : r.name === KEY
          ? 'Values for a shape'
          : labelOf(r.card, r.name) || r.name;
    return {
      ...r,
      key: JSON.stringify([r.card, r.name]),
      label: several ? [titleOf(r.card), label].filter(Boolean).join(': ') : label,
    };
  });
  const ticks = tickRows({ el, rows: its.sort((a, b) => !!a.why - !!b.why), says: (r) => saysOf(r, 1) });
  ticks.draw();
  return {
    node: el(
      'section',
      { class: 'keep-ticks', 'aria-labelledby': 'keep-ticks-title' },
      el('h3', { id: 'keep-ticks-title' }, `Keep ${several ? 'their' : 'its'} settings as the default?`),
      el('p', { class: 'quiet' }, 'New cards from the library begin with the ticked ones.'),
      its.length > 1 ? ticks.all : null,
      el('div', { class: 'compute-cards' }, ticks.list),
    ),
    keep: () => [...ticks.chosen].map((k) => JSON.parse(k)),
  };
}
