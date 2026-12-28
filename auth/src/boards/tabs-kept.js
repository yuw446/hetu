// A person's tabs as they're kept: { top, order, groups: [{ id, name, boards: [id], colour }] }. boards: the ids of the boards in the group,
// and of the groups in it (desk/boards/tab-tree.js). colour: one of a card's. order: the ids of the boards and groups in no group as they
// stand, once one was moved.
import { isColour } from '../../desk/cards/dress.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { LEVELS } from '../../desk/boards/tab-tree.js';

const GROUPS = 100,
  MAX_NAME = 60;
const isId = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x),
  isName = (x) => typeof x === 'string' && !!x.trim() && x.length <= MAX_NAME,
  once = (list) => new Set(list).size === list.length,
  areIds = (x, most) => Array.isArray(x) && x.length <= most && x.every(isId) && once(x);

/** Whether no group is in too many others. That also finds one that's in itself. */
function shallow(groups) {
  const outer = new Map(groups.flatMap((g) => g.boards.map((id) => [id, g.id])));
  return groups.every((g) => {
    let id = g.id;
    for (let deep = 1; deep <= LEVELS; deep++) {
      id = outer.get(id);
      if (!id) return true;
    }
    return false;
  });
}

/** What's kept of what was sent, or null when it isn't that. */
export function keptTabs(tabs) {
  const { top, groups, order } = tabs || {},
    all = MAX_BOARDS + GROUPS;
  if (typeof top !== 'boolean' || !Array.isArray(groups) || groups.length > GROUPS) return null;
  if (order != null && !areIds(order, all)) return null;
  const isGroup = (g) =>
    isId(g?.id) && isName(g.name) && areIds(g.boards, all) && (g.colour === undefined || isColour(g.colour));
  if (!groups.every(isGroup) || !once(groups.map((g) => g.id)) || !once(groups.flatMap((g) => g.boards))) return null;
  if (!shallow(groups)) return null;
  return {
    top,
    ...(order ? { order } : {}),
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name.trim(),
      boards: g.boards,
      ...(g.colour ? { colour: g.colour } : {}),
    })),
  };
}
