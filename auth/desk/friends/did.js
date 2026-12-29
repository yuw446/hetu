// What a friend did on a board while working together, under their name in "Share live…": each thing with its own way back, and all of it at once. Only what's still as they left it goes back.
import { labelFor } from '../cards/kinds.js';

const SAYS = { add: 'Added', close: 'Closed', cord: 'Plugged a cord into', uncord: 'Pulled a cord out of' };
/** One thing they did, in words. panes: the board's cards. */
export function sayDid(d, panes) {
  const p = panes.find((x) => x.id === d.card),
    app = p?.app || d.app,
    name = p?.name || p?.title || (app ? labelFor(app) : 'a card that’s gone');
  if (d.kind !== 'set') return `${SAYS[d.kind]} ${name}`;
  const is = (k) => d.what.includes(k);
  if (is('value')) return `Set ${name}`;
  if (is('label')) return `Labeled ${name}`;
  if (is('unit')) return `Set the unit of ${name}`;
  if (is('step')) return `Set the step of ${name}`;
  if (is('upright') || is('look')) return `Changed how ${name} looks`; // its size may go with it
  if (is('w') || is('h')) return `Resized ${name}`;
  if (is('x') || is('y')) return `Moved ${name}`;
  if (is('collapsed')) return `Folded or opened ${name}`;
  return `Changed how ${name} looks`;
}
/** The row under their name, or null while they've done nothing. all: what everyone did, the newest first. back(n): take one back, or all of it (0). keep(): it stays, and leaves the list. */
export function didOf({ el, iconButton }, { who, all, panes, open, toggled, back, keep = null }) {
  const did = all.filter((d) => d.who === who);
  if (!did.length) return null;
  return el(
    'li',
    { class: 'show-did' },
    el(
      'details',
      { open, ontoggle: (e) => toggled(e.currentTarget.open) },
      el('summary', {}, did.length === 1 ? '1 change' : `${did.length} changes`),
      el(
        'ul',
        {},
        ...did.map((d) => {
          const says = sayDid(d, panes);
          return el(
            'li',
            {},
            el('span', {}, says),
            iconButton('undo', `Take back: ${says}`, () => back(d.n)),
          );
        }),
      ),
      el(
        'div',
        { class: 'show-did-all' },
        did.length > 1
          ? el('button', { type: 'button', class: 'plain', onclick: () => back(0) }, 'Take all of it back')
          : null,
        keep
          ? el(
              'button',
              { type: 'button', class: 'plain', onclick: keep },
              did.length > 1 ? 'Keep all of it' : 'Keep it',
            )
          : null,
      ),
    ),
  );
}
