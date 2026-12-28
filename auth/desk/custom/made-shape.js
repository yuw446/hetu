import { joined, partsOf, ratioOf, savedIn, seenIn } from '../cards/shape-rules.js';
// A custom card in one shape of screen (cards/shaping.js says which): what its code is started with, and what of it is that shape's own.

const SETTLES = 450; // ms after a press in it: a card saves a moment after its slider was moved, and that belongs to the shape it was moved in
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Whether a card's code has the setting that the page sets to the screen's own ratio on the first card (fit in src/site/page.js). */
const FORMAT = /<select\b[^>]*\bid=["']?format\b/i;

/** The words that come into the first card, as an upright page has them: one to a row. */
export const inRows = (text) => text.trim().split(/\s+/).join('\n');

/** v: the card's view. at(): { id, first } the shape it's shown in, or null for Wide. */
export function makeShape({ v, cardSteps, at }) {
  let reading = '', // its code
    turn = 0,
    names = {}; // what its settings are called in it
  const upright = (shape) => !!shape?.first && ratioOf(shape.id) < 1;
  function seen(shape) {
    const its = seenIn(v.whole, shape?.id);
    if (!upright(shape) || !FORMAT.test(reading) || partsOf(v.whole).shapes[shape.id]?.format !== undefined) return its;
    return { ...its, format: String(Math.round(ratioOf(shape.id) * 100) / 100) };
  }
  /** Say in its page which of its settings are this shape's own, and what the others have there. */
  function mark() {
    const id = v.shape?.id,
      { shared, shapes } = partsOf(v.whole),
      own = id ? shapes[id] || {} : {};
    v.port?.postMessage({
      own: Object.fromEntries(Object.keys(own).map((k) => [k, [own[k], shared?.[k] ?? null]])),
      names: [...new Set(Object.values(shapes).flatMap(Object.keys))],
    });
  }
  return {
    /** It's opened: state is all it keeps, code what it runs. */
    start(state, code) {
      reading = code || '';
      v.whole = state;
      v.shape = at();
      v.state = seen(v.shape);
    },
    mark,
    /** What it keeps was replaced, and it goes on with that: state is all of it. */
    replaced(state) {
      v.whole = state;
      v.state = seen(v.shape);
      mark();
    },
    /** Its page says what its settings are called there. That's the card's own word, so only text counts, and little of it. */
    named(said) {
      names = said && typeof said === 'object' ? said : {};
    },
    nameOf: (key) => (typeof names[key] === 'string' && Object.hasOwn(names, key) ? names[key].slice(0, 40) : ''),
    /** Its code saved this. untouched: what nobody touched in it. Answers what's kept of all shapes, before and after. */
    saved(next, hers, untouched) {
      const was = v.whole,
        id = v.shape?.id;
      v.whole = savedIn(was, id, v.state, next, hers, Array.isArray(untouched) ? untouched : []);
      v.state = next;
      if (id) mark();
      return [was, v.whole];
    },
    /** Its words, as this shape has them. */
    words: (name, text) => (name === 'words' && upright(v.shape) ? inRows(text) : text),
    /** Another shape may be on show: start it again if that looks different to it. */
    async turn() {
      const mine = ++turn;
      if (same(v.shape, at()) || !v.frame || v.trial) return;
      const rest = SETTLES - (performance.now() - (v.touched ?? -SETTLES));
      if (rest > 0) await new Promise((r) => setTimeout(r, rest));
      const to = at();
      if (mine !== turn || same(v.shape, to) || !v.frame) return;
      if (same(seen(to), v.state) && upright(to) === upright(v.shape)) {
        v.shape = to;
        return mark();
      }
      (await v.rest())?.();
    },
    /** These have Wide's value again in this shape. Answers what went wrong, or ''. */
    async asWide(id, names) {
      const was = v.whole,
        r = await v.putBack((state) => {
          const { shared, shapes } = partsOf(state),
            own = Object.fromEntries(Object.entries(shapes[id] || {}).filter(([k]) => !names.includes(k)));
          return shapes[id] ? { state: joined(shared, { ...shapes, [id]: own }), words: {}, kept: 0 } : null;
        });
      if (r.error) return r.error;
      if (!r.changed) cardSteps?.saved(v.id, was, v.whole, false);
      return '';
    },
  };
}
