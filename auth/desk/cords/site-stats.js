// The cords of a Website card, for patch.js: what people do on the page, and Stats. What Stats carries changes when strangers open the page,
// so however far it leads it may never start a chain: anyone could spend its owner's money by reloading.

/** What people do on a page counts as a hand too (website.js), so a click may lead back to the picture it was made on. An outlet that goes off by itself,
 *  such as Stats, may not be let in here. */
export const fromSite = (layout, c) =>
  !c.back && c.out !== 'stats' && layout.panes.find((p) => p.id === c.from)?.app === 'site';
/** The cords of the Stats outlet itself. */
export const isStats = (layout, c) => c.out === 'stats' && layout.panes.find((p) => p.id === c.from)?.app === 'site';
/** The Stats cords that could set off a chain: by a custom card that hears of it, however far on, and has a trigger into a step.
 *  The three are patch.js's own: the cords that carry something on, a card's ports, and the steps a trigger starts. */
export function statsThatStart(layout, { carried, portsOf, setOff }) {
  const firsts = layout.cables.filter((c) => isStats(layout, c));
  if (!firsts.length) return [];
  const ways = carried(layout),
    made = new Map(layout.panes.filter((p) => p.app === 'made').map((p) => [p.id, p])),
    setsOff = (id) => portsOf(made.get(id)).out.some((x) => x.type === 'trigger' && setOff(layout, id, x.name).length);
  return firsts.filter((first) => {
    const all = new Set([first.to]);
    for (const id of all) {
      if (made.has(id) && setsOff(id)) return true;
      for (const c of ways) if (c.from === id) all.add(c.to); // a Set takes in what's added on the way
    }
    return false;
  });
}
