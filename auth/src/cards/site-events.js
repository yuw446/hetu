// What a visitor does on a page that was put online from a Website card (../../desk/cards/website.js), and which cards that sets off there: the cords the
// board shows, and no others. site.js puts them into the page, and site/page.js follows them.
import { No } from '../site/text.js';
import { portsOf } from '../../desk/cords/patch.js';

/** What a cord may carry on a page. Of all other types a page plays only the pictures of its chain. */
const CARRIED = ['trigger', 'text', 'touch', 'number'];
const typeOf = (p, out) => portsOf(p).out.find((x) => x.name === out)?.type;
/** The cords from music cards into the chain. A custom card with a trigger inlet `play` runs on the page whether or not a click leads to it, since the page's
 *  own button starts it (site/page.js). It has its inlet for itself, as on a page without a Website card. */
const tunes = (layout, at, chain) =>
  layout.cables.filter(
    (c) =>
      chain.includes(c.to) &&
      at.get(c.from)?.app === 'made' &&
      typeOf(at.get(c.from), c.out) === 'text' &&
      portsOf(at.get(c.from)).in.some((x) => x.type === 'trigger' && x.name === 'play') &&
      layout.cables.filter((x) => x.to === c.to && x.in === c.in).length === 1,
  );

/** Which cards run beside the chain, and the cords of the page. Stats stay on the board. web: the Website card's id. chain: the ids of the cards that make the picture, in order.
 *  Answers { sides: [id], cords: [{ from, out, to, in, type }], stays: [cord] }, with from '' for the visitor, and in stays the cords that go nowhere on the page. */
export function eventsOf(layout, web, chain) {
  const at = new Map(layout.panes.map((p) => [p.id, p])),
    cords = [],
    stays = [],
    beside = new Set(),
    music = tunes(layout, at, chain),
    next = layout.cables.filter((c) => (c.from === web && c.out !== 'stats') || music.some((x) => x.from === c.from)),
    seen = new Set();
  for (const c of music) beside.add(c.from);
  while (next.length) {
    const c = next.shift(),
      from = at.get(c.from),
      to = at.get(c.to),
      type = from && typeOf(from, c.out),
      key = `${c.from} ${c.out} ${c.to} ${c.in}`;
    if (seen.has(key) || !to) continue;
    seen.add(key);
    if (
      to.app !== 'made' ||
      !CARRIED.includes(type) ||
      !portsOf(to).in.some((x) => x.name === c.in && x.type === type)
    ) {
      stays.push(c);
      continue;
    }
    cords.push({ from: c.from, out: c.out, to: c.to, in: c.in, type });
    if (chain.includes(c.to) || beside.has(c.to)) continue;
    beside.add(c.to);
    next.push(...layout.cables.filter((x) => x.from === c.to));
  }
  // Only what leads back to the picture is of use there.
  const useful = new Set(chain);
  for (let more = true; more;) {
    more = false;
    for (const c of cords)
      if (c.from !== web && useful.has(c.to) && !useful.has(c.from)) {
        useful.add(c.from);
        more = true;
      }
  }
  return {
    sides: [...beside].filter((id) => useful.has(id)),
    cords: cords.filter((c) => useful.has(c.to)).map((c) => (c.from === web ? { ...c, from: '' } : c)),
    stays: [...stays, ...cords.filter((c) => !useful.has(c.to))].filter((c) => c.from === web || useful.has(c.from)),
  };
}
/** A text that changes on the page has its inlet for itself: what the others there gave isn't put beside it. */
export function aloneIn(layout, cords, name) {
  for (const c of cords)
    if (c.type === 'text' && layout.cables.filter((x) => x.to === c.to && x.in === c.in).length > 1)
      throw new No(
        `“${name(c.to)}” takes more than one text where a visitor’s click changes one. Leave one cord there.`,
      );
}
/** The cords as the page has them: [from, out, to, in, type], with '' for the visitor, c0 for the first card of the chain and s0 for the first beside it. */
export const wiresOf = (cords, chain, sides) => {
  const short = (id) => (!id ? '' : chain.includes(id) ? `c${chain.indexOf(id)}` : `s${sides.indexOf(id)}`);
  return cords.map((c) => [short(c.from), c.out, short(c.to), c.in, c.type]);
};

const LABELS = { click: 'A click', mouse: 'The pointer' };
/** What visitors set off: [{ out, by, to, card }], kept with the page for what the next update changes. name(id): a card's name. */
export const madeByVisitors = (cords, name) =>
  cords.filter((c) => !c.from).map((c) => ({ out: c.out, by: LABELS[c.out] || c.out, to: name(c.to), card: c.to }));
/** The same for a page from before there were Website cards: a click set off every card beside its chain. */
const before = (was) =>
  was.events ||
  was.cards.filter((c) => c.side).map((c) => ({ out: 'click', by: LABELS.click, to: c.name, card: c.card, id: c.id }));
/** What visitors set off now and didn't before, and the other way round: { more, less }, or null when it's the same. */
export function eventChanges(was, now) {
  const a = before(was),
    b = before(now),
    same = (x, y) =>
      x.out === y.out && (x.card ? x.card === y.card : x.id === now.cards.find((c) => c.card === y.card)?.id),
    more = b.filter((y) => !a.some((x) => same(x, y))),
    less = a.filter((x) => !b.some((y) => same(x, y)));
  return more.length || less.length ? { more, less } : null;
}
