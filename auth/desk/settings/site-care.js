// What needs care before it goes on a public website: fonts that came with a computer. Their makers let people use them there, not give them away, and
// a page that carries a font's letters gives them to every visitor. Hetu knows such a font by its name, so one with another name isn't found.

import { icon } from '../shared/icons.js';

const OWNED = [
  'American Typewriter|Andale Mono|Apple|Arial|Athelas|Avenir|Baskerville|Big Caslon|Bodoni|Bradley Hand|Brush Script|Chalkboard|Chalkduster|Charcoal|Chicago',
  'Cochin|Comic Sans|Copperplate|Courier|Didot|DIN Alternate|DIN Condensed|Futura|Geneva|Georgia|Gill Sans|Heiti|Helvetica|Herculanum|Hiragino|Hoefler Text',
  'Impact|Iowan Old Style|Kaiti|Lucida|Luminari|Marion|Marker Felt|Menlo|Monaco|New York|Noteworthy|Optima|Palatino|Papyrus|Phosphate|PingFang|Rockwell',
  'San Francisco|Savoye|Seravek|SF Compact|SF Mono|SF Pro|Skia|Snell Roundhand|Songti|STHeiti|Superclarendon|Times|Trattatello|Trebuchet|Verdana|Zapf',
  'Bahnschrift|Calibri|Cambria|Candara|Consolas|Constantia|Corbel|Ebrima|Franklin Gothic|Gabriola|Malgun Gothic|Meiryo|Microsoft|MS Gothic|MS Mincho|Segoe|SimHei|SimSun|Tahoma|Yu Gothic|Yu Mincho',
].join('|');
const isOwned = (name) => new RegExp(`^(${OWNED})`, 'i').test(name);
/** Whether a value holds a font's letters, and doesn't only name one, as a setting does. */
const holds = (v) =>
  Object.values(v).some((x) =>
    typeof x === 'string' ? x.length >= 60 && !/\s/.test(x) : !!x && typeof x === 'object' && Object.keys(x).length > 0,
  );

/** The same, more strictly, for a name under any other key: a long run of signs, or a list of at least ten short ones, up to two steps inside. */
const hasLetters = (v, deep) => {
  const all = Object.values(v),
    runs = all.filter((x) => typeof x === 'string' && x.length >= 4 && !/\s/.test(x));
  return (
    runs.some((x) => x.length >= 60) ||
    (deep > 0 && runs.length >= 10) ||
    (deep < 2 && all.some((x) => !!x && typeof x === 'object' && hasLetters(x, deep + 1)))
  );
};

/** The names of the fonts in what a card saved, or in a text that is JSON. */
export function fontsIn(value) {
  const found = new Set();
  const walk = (v, key, deep) => {
    if (!v || typeof v !== 'object' || deep > 12) return;
    const names = (list) => list.find((x) => typeof x === 'string' && x.length <= 60 && isOwned(x)),
      name = names([v.name, v.family, key]),
      other = name ? '' : names(Object.values(v)); // a card may call it something else, as Font to pixels does with `from`
    if (name ? holds(v) : other && hasLetters(v, 0)) found.add(name || other);
    for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? '' : k, deep + 1);
  };
  let all = value;
  if (typeof value === 'string')
    try {
      all = JSON.parse(value);
    } catch {
      return [];
    }
  walk(all, '', 0);
  return [...found];
}
/** The fonts that one card takes along, as things stand in the window. */
export const fontsOf = (c) => [
  ...new Set([
    ...('keeps' in c && !(c.on && c.keeps) ? [] : fontsIn(c.saved)),
    ...(c.texts || []).flatMap((x) => fontsIn(x.text)),
    ...(c.words ? fontsIn(c.words) : []),
  ]),
];
export const fontsSay = (n) => `${n} font${n === 1 ? '' : 's'} from your computer`;
const listed = (all) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]);

/** Before an earlier page goes online again (site-story.js): its cards that a publish would refuse by now, or null. closed: { marked, reached }, names. */
export function closedCare({ el }, { marked = [], reached = [] } = {}) {
  if (!marked.length && !reached.length) return null;
  const all = [...marked, ...reached],
    names = (list) => listed([...new Set(list)].map((n) => `“${n}”`));
  return el(
    'div',
    { class: 'site-care', role: 'note' },
    icon('warn'),
    el(
      'div',
      {},
      el('b', {}, `This page has ${all.length === 1 ? 'a card' : 'cards'} you’d no longer publish`),
      el(
        'p',
        {},
        [
          marked.length ? `${names(marked)} ${marked.length === 1 ? 'is' : 'are'} marked as sensitive now.` : '',
          reached.length ? `Private data has reached ${names(reached)} since.` : '',
          'Anyone could read what was in them then.',
        ]
          .filter(Boolean)
          .join(' '),
      ),
    ),
  );
}
/** The warning on top of the window, or null when there's nothing to warn of. there: the page is online just like this already. */
export function siteCare({ el }, cards, there) {
  const by = cards.map((c) => [c.name, fontsOf(c)]).filter(([, f]) => f.length),
    fonts = [...new Set(by.flatMap(([, f]) => f))];
  if (!fonts.length) return null;
  const n = fonts.length;
  return el(
    'div',
    { class: 'site-care', role: 'note' },
    icon('warn'),
    el(
      'div',
      {},
      el('b', {}, `${fontsSay(n)} ${there ? (n === 1 ? 'is' : 'are') : 'would go'} public`),
      el(
        'p',
        {},
        `${listed(fonts)}, in ${listed(by.map(([name]) => name))}. Anyone could copy ${n === 1 ? 'it' : 'them'} from the page, and ${n === 1 ? 'its maker' : 'their makers'} may not allow that.`,
      ),
    ),
  );
}
