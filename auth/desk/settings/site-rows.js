// The rows of the window for websites (site.js): one line for each card, that says in a few words what goes out, and unfolds to all of it.
import { fontsOf, fontsSay } from './site-care.js';

const BY = {
  you: ['Your own code', 'Your own code'],
  agent: ['Code by an agent', 'An agent wrote its code, or helped'],
  file: ['Code from outside', 'Its code came from a file or a link'],
};
const LONG = 80;
/** Text as it goes out. What's JSON is set in lines, so that it can be read. */
const inLines = (t) => {
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' ? JSON.stringify(v, null, 1) : t;
  } catch {
    return t;
  }
};
/** A line in a card's row that unfolds. key: what it's known by when the window is drawn anew. */
export const fold = ({ el }, key, label, ...kids) =>
  el('details', { class: 'site-fold', 'data-key': key }, el('summary', {}, label), ...kids);
const whole = (el, label, t) => el('pre', { tabindex: '0', 'aria-label': label }, t);

/** sum: a few words each, the first ones in the accent colour where hot says so. tick: a tick box before it. kids: what it unfolds to. */
export function siteRow({ el }, { key, name, sum = [], hot = '', tick = null, kids = [] }) {
  const said = el(
      'small',
      {},
      hot ? el('strong', {}, hot) : null,
      `${hot && sum.length ? ' · ' : ''}${sum.join(' · ')}`,
    ),
    head = [el('b', {}, name), said];
  return el(
    'div',
    { class: `site-row${tick ? ' ticks' : ''}` },
    tick,
    kids.length
      ? el(
          'details',
          { 'data-key': key },
          el('summary', {}, el('span', {}, ...head)),
          el('div', { class: 'site-in' }, ...kids),
        )
      : el('div', { class: 'site-flat' }, ...head),
  );
}
const hotOf = (c) => {
  const n = fontsOf(c).length;
  return n ? fontsSay(n) : '';
};
/** Who wrote a card's code, and the code. */
export const codeOf = ({ el }, c, id) => [
  el('small', {}, `${BY[c.by][1]}. Anyone can read it, notes inside it too.`),
  c.source === undefined ? null : fold({ el }, `code ${id}`, 'The code', whole(el, `The code of ${c.name}`, c.source)),
];
export const codeBy = (c) => BY[c.by][0];
export const savedOf = ({ el }, c, id) =>
  fold({ el }, `saved ${id}`, 'What it saved', whole(el, `What ${c.name} saved`, JSON.stringify(c.saved, null, 1)));

/** Everything a card of a chain sends: its texts, what it saved, and its code. */
function sends({ el }, c, id) {
  const short = c.texts.filter((x) => x.text.length <= LONG && !/[\n{[]/.test(x.text)),
    long = c.texts.filter((x) => !short.includes(x));
  return [
    c.side ? el('p', {}, 'A visitor’s click sets it off.') : null,
    ...short.map((x) =>
      el(
        'p',
        { class: 'site-kv' },
        el('span', {}, x.inlet),
        el('span', { 'aria-label': `Text plugged into “${x.inlet}”` }, x.text || 'No words'),
      ),
    ),
    ...long.map((x) =>
      fold(
        { el },
        `text ${x.inlet} ${id}`,
        `Text plugged into “${x.inlet}”`,
        whole(el, `Text plugged into “${x.inlet}”`, inLines(x.text)),
      ),
    ),
    c.saved === null ? null : savedOf({ el }, c, id),
    ...codeOf({ el }, c, id),
  ].filter(Boolean);
}
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const rowOf = (h, c, i) =>
  siteRow(h, {
    key: `row ${c.card ?? i}`,
    name: c.name,
    hot: hotOf(c),
    sum: [
      codeBy(c),
      ...(c.saved === null ? [] : ['What it saved']),
      ...(c.texts.length ? [count(c.texts.length, 'text')] : []),
      ...(c.side ? ['A visitor’s click sets it off'] : []),
    ],
    kids: sends(h, c, c.card ?? i),
  });
const heading = (el, text, note) => el('h3', {}, text, note ? el('small', {}, note) : null);

/** What differs, as rows. parts: from siteDiff (site-diff.js). cards: those that go out, for the rest of what a changed one sends. */
export const newsRows = (h, parts, cards = []) =>
  parts.map((x, i) => {
    const c = x.card && cards.find((y) => y.card === x.card);
    return siteRow(h, {
      key: `news ${x.card ?? `${x.name} ${i}`}`,
      name: x.name,
      hot: c ? hotOf(c) : '',
      sum: x.sum,
      kids: [
        ...x.kids,
        c?.texts
          ? fold(
              h,
              `all ${c.card}`,
              'Everything this card sends',
              h.el('div', { class: 'site-in' }, ...sends(h, c, `all ${c.card}`)),
            )
          : null,
      ].filter(Boolean),
    });
  });

/** The right side for one card and those before it. news: { say, parts }, or null for an address without a page. */
export function siteRows(h, r, news) {
  const { el } = h,
    parts = news?.parts || [],
    told = new Set(parts.map((x) => x.card).filter(Boolean)),
    changed = r.cards.filter((c) => told.has(c.card)),
    rest = r.cards.filter((c) => !told.has(c.card)),
    rows = rest.map((c, i) => rowOf(h, c, i)),
    names = rest.map((c) => c.name);
  const few = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return [
    ...(news
      ? [
          heading(el, 'What changes', parts.length ? `${changed.length} of ${count(r.cards.length, 'card')}` : ''),
          news.say ? el('p', {}, news.say) : null,
          el('div', { class: 'site-news' }, ...newsRows(h, parts, r.cards)),
          ...(parts.length && rows.length
            ? [
                siteRow(h, {
                  key: 'same',
                  name: `${count(rows.length, 'card')} stay${rows.length === 1 ? 's' : ''} the same`,
                  sum: [few],
                  kids: rows,
                }),
              ]
            : []),
        ]
      : []),
    ...(parts.length ? [] : [heading(el, 'What goes out', count(r.cards.length, 'card')), el('div', {}, ...rows)]),
    r.notices?.length
      ? siteRow(h, {
          key: 'notices',
          name: 'Notices that go along',
          sum: ['The terms of code or fonts in these cards'],
          kids: [whole(el, 'Notices that go along', r.notices.join('\n\n'))],
        })
      : null,
    r.stays?.length
      ? el(
          'p',
          { class: 'site-stays' },
          `These cords stay behind, and the card keeps what it has now: ${r.stays.join(', ')}.`,
        )
      : null,
  ].filter(Boolean);
}
