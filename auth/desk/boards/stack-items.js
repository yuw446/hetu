// What a card's menu has for putting it, or all that are chosen, into a stack and out of one. menus.js shows it.
import { groupsOf } from './stack.js';
import { isFolder, parentOf, coverOf, OUT } from './folder.js';

export function makeStackItems(desk) {
  const { board, paneById, titleOf, foldCards, frameItem, shift } = desk;
  /** Into a stack, and out of one. */
  return function stackItems(p, ids) {
    const l = board().layout,
      parent = parentOf(l, p),
      one = ids.length === 1,
      joined =
        !one || isFolder(p)
          ? []
          : groupsOf(l)
              .find((g) => g.ids.includes(p.id))
              ?.ids.filter((id) => parentOf(l, paneById(id)) === parent) || [];
    const others =
      isFolder(p) && one
        ? []
        : l.panes.filter(
            (f) => isFolder(f) && !f.board && f.id !== OUT && f !== parent && !ids.includes(f.id) && !coverOf(l, f),
          );
    return [
      one && !isFolder(p)
        ? { fix: true, label: 'To a new stack', icon: 'stack', onSelect: () => foldCards(ids) }
        : null,
      one ? frameItem(p) : null,
      joined.length > 1
        ? { fix: true, label: 'Stack with the cards it’s joined to', icon: 'stack', onSelect: () => foldCards(joined) }
        : null,
      others.length
        ? {
            fix: true,
            label: 'To a stack',
            icon: 'stackopen',
            items: () =>
              others.map((f) => ({ fix: true, label: titleOf(f), icon: 'stack', onSelect: () => shift(ids, f.id) })),
          }
        : null,
      parent
        ? {
            fix: true,
            label: `Take out of ${titleOf(parent)}`,
            icon: 'open',
            onSelect: () =>
              shift(
                ids.filter((id) => parentOf(l, paneById(id)) === parent),
                parentOf(l, parent)?.id || null,
              ),
          }
        : null,
    ];
  };
}
