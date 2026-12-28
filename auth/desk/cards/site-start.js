// "Put on a website…" on a card that gives a picture: a Website card (website.js) beside it, with the cords its page has had all along, so they can be seen.
import { portsOf, refusal } from '../cords/patch.js';

/** The Website card this card's picture goes into already, or null. */
export const siteAfter = (layout, id) => {
  const at = new Map(layout.panes.map((p) => [p.id, p])),
    shows = new Set(portsOf(at.get(id)).out.flatMap((x) => (x.type === 'video' ? [x.name] : [])));
  return (
    at.get(layout.cables.find((c) => c.from === id && shows.has(c.out) && at.get(c.to)?.app === 'site')?.to) || null
  );
};
/** Whether a card can be the last one before a page: a custom card with a picture to give. The rest go online by themselves, or with their board. */
export const givesPage = (pane) => pane?.app === 'made' && portsOf(pane).out.some((x) => x.type === 'video');

/** The cords a new Website card starts with. layout: the board with that card on it. id: the card whose picture it shows. web: the new card's id.
 *  - its picture
 *  - the label and links plugged into it, which stay plugged in there too
 *  - Click, into each card that a click has moved on until now: one whose text goes into the chain alone, with a trigger inlet `next`, or `change` for
 *    a music card (one with `play`)
 *  - Mouse, into the first touch inlet of the card whose picture it shows: on the page a pointer reaches that card by itself, and here only by a cord */
export function firstCords(layout, id, web, asks) {
  const at = new Map(layout.panes.map((p) => [p.id, p])),
    cords = [{ from: id, out: portsOf(at.get(id)).out.find((x) => x.type === 'video').name, to: web, in: 'video' }],
    into = (to, name) => layout.cables.filter((c) => c.to === to && c.in === name),
    under = into(id, 'page');
  if (under.length === 1) cords.push({ from: under[0].from, out: under[0].out, to: web, in: 'page' });
  const chain = [];
  for (let now = id; now && !chain.includes(now);) {
    chain.push(now);
    const shown = portsOf(at.get(now)).in.filter((x) => x.type === 'video');
    now = shown.flatMap((x) => into(now, x.name))[0]?.from;
    if (!at.has(now)) break;
  }
  for (const to of chain)
    for (const x of portsOf(at.get(to)).in.filter((x) => x.type === 'text')) {
      const [c, more] = into(to, x.name),
        from = c && !more && at.get(c.from);
      if (from?.app !== 'made') continue;
      const has = (name) => portsOf(from).in.some((y) => y.type === 'trigger' && y.name === name);
      for (const y of ['next', ...(has('play') ? ['change'] : [])])
        if (has(y) && !cords.some((z) => z.to === from.id && z.in === y))
          cords.push({ from: web, out: 'click', to: from.id, in: y });
    }
  const hand = portsOf(at.get(id)).in.find((x) => x.type === 'touch');
  if (hand) cords.push({ from: web, out: 'mouse', to: id, in: hand.name });
  // One that isn't allowed stays out, and the others go in.
  const kept = [];
  for (const c of cords) if (!refusal({ ...layout, cables: [...layout.cables, ...kept] }, c, asks)) kept.push(c);
  return kept;
}
