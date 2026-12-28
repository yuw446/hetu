// The phone's view of a board: its cards in one column, in groups. Cards joined by cords, directly or through others, are
// a group, in the order things flow through them; cards with no cord come after. Only a Guide goes first, since it's there to be read first. No page in here, only the order, so tests can run it.

import { isBack } from '../cords/patch.js';

/** Reading order on the board: from the top, then from the left. */
const byPlace = (a, b) => a.y - b.y || a.x - b.x;

/** The board's groups, top to bottom: [{ ids: [pane id, …], joined }]. joined: whether cords hold it together. */
export function groupsOf({ panes, cables }) {
  const placed = [...panes].sort(byPlace),
    at = new Map(placed.map((p) => [p.id, p])),
    seen = new Set(),
    joined = [],
    loose = [];
  const cords = cables.filter((c) => at.has(c.from) && at.has(c.to));
  for (const p of placed) {
    if (seen.has(p.id)) continue;
    const members = new Set([p.id]); // a Set goes on over what's added to it on the way
    for (const id of members)
      for (const c of cords) {
        if (c.from === id) members.add(c.to);
        if (c.to === id) members.add(c.from);
      }
    for (const id of members) seen.add(id);
    if (members.size > 1)
      joined.push({
        ids: inFlow(
          placed.filter((x) => members.has(x.id)),
          cords.filter((c) => !isBack({ panes }, c)),
        ),
        joined: true,
      });
    else loose.push({ ids: [p.id], joined: false });
  }
  const isGuide = (g) => !g.joined && at.get(g.ids[0]).app === 'guide',
    all = [...joined, ...loose];
  return [...all.filter(isGuide), ...all.filter((g) => !isGuide(g))];
}
/** Each card after every card that feeds it, and right under the one before it where that's possible. */
function inFlow(cards, cords) {
  const left = new Set(cards),
    order = [];
  const ready = (p) => left.has(p) && !cords.some((c) => c.to === p.id && [...left].some((x) => x.id === c.from));
  let next = cards.filter(ready);
  while (left.size) {
    const p = next.shift() || [...left][0]; // (cords never make a loop; if a saved board had one, no card is lost)
    left.delete(p);
    order.push(p.id);
    const after = cards.filter(
      (x) => !next.includes(x) && cords.some((c) => c.from === p.id && c.to === x.id) && ready(x),
    );
    next = [...after, ...next.filter((x) => left.has(x))];
  }
  return order;
}
