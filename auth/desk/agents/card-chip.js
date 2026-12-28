// A card's name in a line of a chat, as every chat shows it: in what's said, and in the list of suggested changes. Its look is .talk-card (talks-field.css).

/** label: what a press does. glyph, accent: the card's own icon and colour, if it's known. n: a number before the name. on: the name of its board, when that's another one. more: other attributes. */
export function cardChip({ el, icon }, { name, icon: glyph, accent, n, on }, label, onclick, more = {}) {
  return el(
    'button',
    {
      type: 'button',
      class: 'talk-card',
      title: label,
      'aria-label': label,
      style: accent ? { '--of': accent } : {},
      onclick,
      ...more,
    },
    n ? el('b', { class: 'xray-n' }, String(n)) : null,
    glyph ? icon(glyph) : null,
    el('span', {}, name, on ? el('small', {}, on) : null),
  );
}
const NTH = ['1st', '2nd', '3rd'];
/** Which one it is of the cards on its board that have the same name, by where they stand: 'upper', 'left', '2nd'. '' when its name is its own. */
export function whichOf(panes, pane, nameOf) {
  const name = nameOf(pane),
    all = panes.filter((p) => p.folder === pane.folder && nameOf(p) === name);
  if (all.length < 2) return '';
  const spread = (k) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k])),
    down = spread('y') >= spread('x'),
    order = [...all].sort((a, b) => (down ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y)),
    at = order.findIndex((p) => p.id === pane.id);
  if (all.length === 2) return (down ? ['upper', 'lower'] : ['left', 'right'])[at];
  return `${NTH[at] || `${at + 1}th`}`;
}
