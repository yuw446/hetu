// The number that comes into an inlet, on the scale of that inlet. Most run from 0 to 1, whatever comes: a filter, a light and a sound's knob never get more than
// that, however far a Slider goes. A Range card and a Scope take any number, and a custom card's port says how far it goes (from and to, number-rules.js).
import { endsNow } from './live-ends.js';
import { portsOf } from './patch.js';
import { UNIT, endsOf, heldIn, limitsOf, minus, passes, saysEnds } from '../cards/number-rules.js';

const ANY = { low: -Infinity, high: Infinity };
/** What an inlet takes: { low, high }. */
export const takesEnds = (p, port) =>
  ['range', 'scope'].includes(p?.app) && port === 'level' ? ANY : endsOf(portsOf(p).in.find((x) => x.name === port));

/** cordInto(id, inlet): the cord into it. pane(id): that card. read(id, outlet): the number a card gives out now, or null.
 *  cordsFrom(id): the cords out of it. say(cord, words): tell the person words(the name of the card the cord goes into). */
export function makeEnds({ cordInto, cordsFrom, pane, read, say }) {
  const through = new Set(); // the Scopes being looked through: a stored board could have some in a circle
  function once(id, look, otherwise) {
    if (through.has(id)) return otherwise;
    through.add(id);
    try {
      return look();
    } finally {
      through.delete(id);
    }
  }
  /** Between which numbers a card's outlet stays: { low, high }. */
  function from(id, out) {
    const p = pane(id);
    if (p?.app === 'slider' || p?.app === 'range') return limitsOf(p);
    if (p?.app === 'ai') return endsOf(portsOf(p).out.find((x) => x.name === out));
    if (p?.app === 'made')
      return endsNow(
        id,
        portsOf(p).out.find((x) => x.name === out),
      );
    return p?.app === 'scope' ? once(id, () => into(id, 'level'), UNIT) : UNIT;
  }
  /** The same for what comes into an inlet: that of the card at the other end. */
  function into(id, port) {
    const c = cordInto(id, port);
    return c ? from(c.from, c.out) : UNIT;
  }
  /** The number coming into an inlet, never outside what it takes, or null. A Scope gives on what comes in. */
  function number(id, port) {
    const c = cordInto(id, port),
      n = !c ? null : pane(c.from)?.app === 'scope' ? seen(c.from) : read(c.from, c.out);
    return Number.isFinite(n) ? heldIn(n, takesEnds(pane(id), port)) : null;
  }
  const seen = (id) => once(id, () => number(id, 'level'), null);
  /** Why a number cord doesn't quite fit, in a sentence, or ''. card: the name of the one it goes into. */
  function told(c, card) {
    const its = from(c.from, c.out),
      takes = takesEnds(pane(c.to), c.in);
    if (!passes(its, takes)) return '';
    const stops = [its.low < takes.low && minus(takes.low), its.high > takes.high && minus(takes.high)].filter(Boolean);
    return `This gives ${saysEnds(its)}, and ${card} takes ${saysEnds(takes)}, so it stops at ${stops.join(' and ')}. A Range card in between fits it.`;
  }
  const last = new Map(); // card → what was said of it, so that dragging a limit doesn't say it over and over
  /** A card's ends were set: say so when where it leads doesn't go that far. */
  function moved(id) {
    const c = cordsFrom(id).find((x) => told(x, ''));
    if (!c) return last.delete(id);
    const key = `${c.to} ${c.in}`;
    if (last.get(id) === key) return;
    last.set(id, key);
    say(c, (card) => told(c, card));
  }
  return { from, into, number, told, moved };
}
