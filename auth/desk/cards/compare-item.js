// "Compare versions": which cards have it, its place in a card's menu, and the button for it where a card lists its content versions. The window is compare.js.
import { OPEN } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { SOURCES } from './compare-kinds.js';

let h = null;
/** What the desk lends, once (custom/workshop.js): { el, S, openPart, paneById, and what compare.js needs }. */
const begin = (desk) => {
  h = desk;
};
/** Whether this card keeps versions of its content, and has something in it. */
const can = (p) => !!h && !OPEN && !!SOURCES[p?.app]?.(p);
/** Open the window for a card. restore: what gets the keyboard back. */
const open = (id, restore) =>
  h.openPart('cards/compare.js', (m) => {
    const p = h.paneById(id);
    if (can(p)) m.openCompareVersions(h, p, restore);
  });
const item = (p) =>
  can(p)
    ? { fix: true, label: 'Compare versions…', icon: 'compare', disabled: h.S.offline, onSelect: () => open(p.id) }
    : null;
/** The button over a list of versions, or null. */
const button = (id, cls = 'compare-open') =>
  can(h?.paneById(id))
    ? h.el(
        'button',
        { type: 'button', class: cls, onclick: (e) => open(id, e.currentTarget) },
        icon('compare'),
        'Compare versions',
      )
    : null;
export const comparing = { begin, item, button };
