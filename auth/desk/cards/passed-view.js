// A Style card's pictures where they're plugged in as pictures: on a Picture card, and in the past runs of a card that looked at them.
import { eachAs, sharesOf } from '../cords/passed.js';
import { address } from './style-rules.js';

const SHOWN = 6; // of one cord's pictures, at most

/** How many pictures go along of each that's plugged in, [{ refs }]: a Style card's are several, and refs is null while they aren't known. most: as many as its maker joins. */
export const goingOf = (all, most) =>
  sharesOf(
    all.map((y) => (y.refs ? y.refs.length : 1)),
    most,
  );
export const sumOfAll = (all) => all.reduce((n, x) => n + x, 0);

/** What an AI gets of what's plugged into its picture inlet, named before a run. One on their computer looks at one picture. */
export function pluggedIn(from, who) {
  const n = from?.refs?.length || 0;
  if (n < 2) return 'the picture plugged in here';
  return who?.id === 'client' ? `the first of the ${n} pictures plugged in here` : `the ${n} pictures plugged in here`;
}

/** The pictures a run had from a style, by their ids. One that left its style since shows as an icon. */
export const passedThumbs = ({ el, icon }, ids) =>
  el(
    'div',
    { class: 'card-thumbs' },
    ids.map((id) =>
      el(
        'div',
        { class: 'card-thumb' },
        el('img', {
          src: address(id),
          alt: 'A picture from a style',
          loading: 'lazy',
          draggable: 'false',
          onerror: (e) => e.target.replaceWith(icon('palette')),
        }),
      ),
    ),
  );

/**
 * One cord's pictures on a Picture card, side by side with one name under them. ids: all it brings. goes: how many of them go along, the first ones.
 * at: how many pictures come before them. numbered: whether each has its number and puts its name in the prompt (insert). used(name): whether it's there.
 * tools: the buttons for all of them. under: the field for their name, or a line.
 */
export function passedTile(el, { ids, goes, at, name, numbered, used, insert, tools, under }) {
  const shown = ids.slice(0, Math.max(goes, Math.min(SHOWN, ids.length))),
    left = goes < ids.length ? `First ${goes} of ${ids.length}` : '';
  return el(
    'div',
    {
      class: 'paint-from paint-passed',
      title: left ? `${goes} of the ${ids.length} pictures of ${name} go along: there’s room for no more` : '',
    },
    el(
      'div',
      { class: 'card-thumbs' },
      shown.map((id, i) => {
        const as = eachAs(name, i, goes),
          sent = i < goes,
          img = el('img', { src: address(id), alt: '', draggable: 'false' });
        return el(
          'div',
          { class: `card-thumb${sent ? '' : ' unsent'}` },
          sent
            ? el(
                'button',
                {
                  type: 'button',
                  class: !numbered || used(as) ? 'used' : '',
                  'aria-label': `Picture ${at + i + 1}, ${as}${numbered ? ': put its name in the prompt' : ''}`,
                  title: !numbered ? as : used(as) ? `${as} is in the prompt` : `Put “${as}” in the prompt`,
                  onmousedown: (e) => e.preventDefault(),
                  onclick: () => {
                    if (numbered) insert(as);
                  },
                },
                img,
                numbered ? el('span', {}, String(at + i + 1)) : null,
              )
            : img,
          i ? null : tools,
        );
      }),
    ),
    under || left ? el('div', { class: 'paint-under' }, under, left ? el('small', {}, left) : null) : null,
  );
}

/** 1 picture, 2 pictures. */
export const some = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** What a maker was sent, in a line: { words, pictures, style }, as src/agents/ai.js noted it. */
export const sentLine = ({ pictures, style }) => {
  const from = pictures.filter((p) => !p.only).length,
    only = pictures.length - from + style.length,
    all = [from && some(from, 'picture'), only && some(only, 'style picture')].filter(Boolean);
  return all.length
    ? `Sent: the words${all.length > 1 ? ', ' : ' and '}${all.join(' and ')}`
    : 'Sent: the words, and no picture';
};

/** Exactly what its maker got, words and pictures, so that a look nobody asked for can be traced. */
export const went = ({ el, icon }, w, by) =>
  [
    el('h4', {}, `Sent to ${by || 'its maker'}`),
    el('p', { class: 'paint-went' }, w.words),
    w.pictures.length
      ? el(
          'p',
          {},
          `With ${w.pictures.map((y) => `“${y.as}”${y.only ? ' (style only)' : ''}`).join(', ')}, shown above.`,
        )
      : null,
    w.boxes
      ? el('p', {}, `And ${w.boxes === 1 ? 'one box' : `${w.boxes} boxes`}, by their place in the picture.`)
      : null,
    w.style.length
      ? [
          el('p', {}, 'And these from the style:'),
          el(
            'div',
            { class: 'card-thumbs' },
            w.style.map((id) =>
              el(
                'div',
                { class: 'card-thumb' },
                el('img', {
                  src: address(id),
                  alt: 'A picture of the style',
                  loading: 'lazy',
                  draggable: 'false',
                  onerror: (e) => e.target.replaceWith(icon('palette')),
                }),
              ),
            ),
          ),
        ]
      : null,
  ].flat();
