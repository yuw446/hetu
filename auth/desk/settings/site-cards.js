// The cards of a board in the window for websites (site.js): which go on the page, what each takes along, and why some can't go.
import { fontsOf, fontsSay } from './site-care.js';
import { codeBy, codeOf, savedOf, siteRow } from './site-rows.js';

/** A list in words, with no name twice. */
const named = (list) => {
  const all = [...new Set(list)];
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more cards` : all.join(' and ');
};

/** r: what Hetu says of the board (src/cards/site-board.js). tick(id, on), keep(id, on), spread(on): what's pressed. */
export function siteCards({ el }, r, { tick, keep, spread }) {
  const box = (key, checked, change, disabled = false, name = null) =>
    el('input', {
      type: 'checkbox',
      'data-key': key,
      'aria-label': name,
      checked,
      disabled,
      onchange: (e) => change(e.currentTarget.checked),
    });
  /** What a ticked card takes along, to read before it goes. */
  const along = (c) => {
    if (c.words !== undefined)
      return [
        el('pre', { tabindex: '0', 'aria-label': `The words of ${c.name}` }, c.words || 'No words'),
        el('small', {}, 'Anyone can read these words.'),
      ];
    if (!('keeps' in c)) return [];
    const more = new Set(c.after).size > 1;
    return [
      ...(c.saved === null
        ? []
        : [
            el(
              'label',
              { class: 'site-keep' },
              box(`keep ${c.id}`, c.keeps, (on) => keep(c.id, on)),
              el(
                'span',
                {},
                'Take along what it saved',
                el(
                  'small',
                  {},
                  c.after.length
                    ? `${named(c.after)} ${more ? 'lead' : 'leads'} to it and ${more ? 'stay' : 'stays'} here. What it saved may hold words from there, so read it first. Without it the card starts as new.`
                    : 'It may hold words from cards that were plugged into it before. Without it the card starts as new.',
                ),
              ),
            ),
            savedOf({ el }, c, c.id),
          ]),
      ...codeOf({ el }, c, c.id),
    ].filter(Boolean);
  };
  /** The same in a few words. */
  const brief = (c) => {
    if (!c.on) return ['Stays here'];
    if (c.words !== undefined) return [c.words.replace(/\s+/g, ' ').trim().slice(0, 80) || 'No words'];
    if (!('keeps' in c)) return [c.kind];
    return [
      codeBy(c),
      ...(c.saved === null ? [] : [c.keeps ? 'What it saved' : 'Starts as new, without what it saved']),
    ];
  };
  const row = (c) => {
      const fonts = c.on ? fontsOf(c).length : 0;
      return siteRow(
        { el },
        {
          key: `row ${c.id}`,
          name: c.name,
          hot: fonts ? fontsSay(fonts) : '',
          sum: brief(c),
          tick: el(
            'label',
            { class: 'site-pick' },
            box(`card ${c.id}`, c.on, (on) => tick(c.id, on), false, c.name),
          ),
          kids: c.on ? along(c) : [],
        },
      );
    },
    list = (cards) => el('div', {}, ...cards.map(row));
  const notes = r.cards.filter((c) => c.kind === 'Note'), // first, since they wait for a tick
    can = [...new Set([...notes, ...r.cards])].filter((c) => !c.why),
    near = can.filter((c) => c.near || c.on),
    others = can.filter((c) => !near.includes(c)),
    not = r.cards.filter((c) => c.why);
  return el(
    'div',
    { class: 'site-cards' },
    el('h3', {}, 'Cards on the page', el('small', {}, `${can.filter((c) => c.on).length} of ${r.cards.length}`)),
    el(
      'p',
      {},
      'Tick what visitors may see. Notes start without a tick, since anyone can read them once they’re there.',
    ),
    list(near),
    others.length
      ? el(
          'details',
          { class: 'site-fold', 'data-key': 'others' },
          el('summary', {}, `${others.length} more on this board`),
          list(others),
        )
      : null,
    not.length
      ? el(
          'details',
          { class: 'site-fold', 'data-key': 'not' },
          el('summary', {}, not.length === 1 ? '1 card can’t go' : `${not.length} cards can’t go`),
          ...not.map((c) => siteRow({ el }, { name: c.name, sum: [c.why] })),
        )
      : null,
    el(
      'label',
      { class: 'site-pick spread' },
      box('spread', r.spread, spread),
      el(
        'span',
        { class: 'share-name' },
        el('b', {}, 'Spread the cards out'),
        el('small', {}, 'So that none lies over another. Your own board stays as it is.'),
      ),
    ),
  );
}
