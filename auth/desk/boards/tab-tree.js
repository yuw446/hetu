// Groups of boards among the tabs, which may be in other groups. A group's list (settings.tabs.groups: [{ id, name, colour, boards }])
// has the ids of its boards and of the groups in it, in the order they stand. As they show: [{ board }] and [{ group, rows, boards }],
// rows being what's in the group in the same way, and boards all the boards in it however deep.
export const LEVELS = 3; // a group, one in it, and one in that: further in there's no room to see which is in which

export const keyOf = (r) => (r.board || r.group).id;
export const boardsOf = (r) => (r.board ? [r.board] : r.boards);
/** Every row, those in groups after their group. */
export const flat = (rows) => rows.flatMap((r) => (r.group ? [r, ...flat(r.rows)] : [r]));
/** A group's row with these in it. */
export const holding = (r, rows) => ({ ...r, rows, boards: rows.flatMap(boardsOf) });
/** How many levels a group's row has, itself one. */
export const levels = (r) => (r.group ? 1 + Math.max(0, ...r.rows.map(levels)) : 0);

/** The tabs in order. Without an order of their own a group is where the first of its boards is. A board the order doesn't name comes last. A group none of whose boards is there isn't either. */
export function inGroups(boards, groups = [], order = null) {
  const inOne = new Set(groups.flatMap((g) => g.boards)),
    at = new Map(boards.map((b, i) => [b.id, i])),
    first = (r) => Math.min(...boardsOf(r).map((b) => at.get(b.id)));
  const row = (id) => {
    if (at.has(id)) return [{ board: boards[at.get(id)] }];
    const group = groups.find((g) => g.id === id),
      rows = group ? group.boards.flatMap(row) : [];
    if (!order) rows.sort((x, y) => first(x) - first(y));
    return rows.length ? [holding({ group }, rows)] : [];
  };
  const out = [...boards, ...groups]
    .filter((x) => !inOne.has(x.id))
    .flatMap((x) => row(x.id))
    .sort((x, y) => first(x) - first(y));
  if (!order) return out;
  const place = new Map(order.map((id, i) => [id, i])),
    rank = (r) => place.get(keyOf(r)) ?? order.length;
  return out.sort((x, y) => rank(x) - rank(y));
}

/** The group a board or a group is in. */
export const groupOf = (groups, id) => groups.find((g) => g.boards.includes(id));
/** The groups without those that are left empty, and so without the ones that held only those. */
export function pruned(groups) {
  const gone = groups.filter((g) => !g.boards.length).map((g) => g.id);
  return gone.length
    ? pruned(
        groups
          .filter((g) => g.boards.length)
          .map((g) => ({ ...g, boards: g.boards.filter((id) => !gone.includes(id)) })),
      )
    : groups;
}
/** The groups with boards or groups moved to one, or to none (''). what: an id, or several. */
export function regroup(groups, what, to) {
  const ids = [].concat(what);
  return pruned(
    groups.map((g) => ({
      ...g,
      boards: [...g.boards.filter((id) => !ids.includes(id)), ...(g.id === to ? ids : [])],
    })),
  );
}
/** The groups with these one level further out, each right after the group it was in. */
export function takenOut(groups, ids) {
  return pruned(
    groups.map((g) => ({
      ...g,
      boards: g.boards.flatMap((id) => {
        if (ids.includes(id)) return [];
        const inner = groups.find((x) => x.id === id);
        return [id, ...(inner ? inner.boards.filter((x) => ids.includes(x)) : [])];
      }),
    })),
  );
}
/** The groups without this one. What was in it stands where it stood. */
export const ungrouped = (groups, id) => {
  const mine = groups.find((g) => g.id === id).boards;
  return groups
    .filter((g) => g.id !== id)
    .map((g) => ({ ...g, boards: g.boards.flatMap((x) => (x === id ? mine : [x])) }));
};
/** How deep a group stands: 1 for one in no other. */
export const depthOf = (groups, id) => {
  const outer = groupOf(groups, id);
  return outer ? 1 + depthOf(groups, outer.id) : 1;
};
const heightOf = (groups, id) => {
  const g = groups.find((x) => x.id === id);
  return g ? 1 + Math.max(0, ...g.boards.map((x) => heightOf(groups, x))) : 0;
};
/** Whether these may go in that group: not in themselves, and no deeper than LEVELS. */
export function canHold(groups, to, ids) {
  for (let g = groups.find((x) => x.id === to); g; g = groupOf(groups, g.id)) if (ids.includes(g.id)) return false;
  return depthOf(groups, to) + Math.max(0, ...ids.map((id) => heightOf(groups, id))) <= LEVELS;
}
/** Whether a new group may be made of these. */
export const canWrap = (groups, ids) => Math.max(0, ...ids.map((id) => heightOf(groups, id))) < LEVELS;
/** The groups with a new one of these: in the group they're all in, where the first of them stands, or in none if that would be too deep. */
export function wrapped(groups, g, ids) {
  const outer = groups.find((o) => ids.every((id) => o.boards.includes(id))),
    tall = 1 + Math.max(0, ...ids.map((id) => heightOf(groups, id))),
    into = outer && depthOf(groups, outer.id) + tall <= LEVELS ? outer : null,
    first = into?.boards.find((id) => ids.includes(id));
  const all = groups.map((x) =>
    x === into ? { ...x, boards: x.boards.flatMap((id) => (id === first ? [g.id, id] : [id])) } : x,
  );
  return regroup([...all, g], ids, g.id);
}
/** The order after things were put in groups or taken out by a menu: each stays where it was. A new group stands where the first thing in it did. */
export function orderAfter(rows, groups) {
  const all = flat(rows)
      .filter((r) => r.board || groups.some((g) => g.id === r.group.id))
      .map(keyOf),
    had = new Set(all),
    out = new Set();
  const top = (id) => {
    const g = groupOf(groups, id);
    return g ? top(g.id) : id;
  };
  for (const id of all) {
    const t = top(id);
    if (t === id || !had.has(t)) out.add(t);
  }
  return [...out];
}
