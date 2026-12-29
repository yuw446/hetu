// What a ticked card takes along to friends, under its row in "Share live…" (friends-window.js): a note's words and whether they may write in it, and what a custom card saved and its code.
import { codeOf, fold, savedOf } from '../settings/site-rows.js';
import { resultAlong } from './along-result.js';

/** info(id, about, text): an info icon. what: what the window asks for. box(key, checked, name, change): a tick. named(ids): these cards in words. mayWrite(id, on): that tick was changed. */
export function makeAlong({ el, info, what, box, named, mayWrite, soon }) {
  return function along(c) {
    if (c.note)
      return [
        el(
          'div',
          { class: 'show-more up' },
          el(
            'label',
            { class: 'site-keep' },
            box(`write ${c.id}`, c.writes, null, (on) => mayWrite(c.id, on)),
            el(
              'span',
              {},
              'Friends may write in it',
              el(
                'small',
                {},
                `Their words go into your note${c.boards > 1 ? `, which is on ${c.boards} boards` : ''}.`,
              ),
            ),
          ),
          info(
            `show-write-${c.id}`,
            'About writing in it',
            'Each time stays a version you can go back from. Cards that read this note wait until you let them go on.',
          ),
        ),
        fold(
          { el },
          `words ${c.id}`,
          'What they read',
          el('pre', { tabindex: '0', 'aria-label': `The words of ${c.title}` }, c.words || 'No words yet'),
        ),
        el(
          'div',
          { class: 'show-more up' },
          el('small', {}, 'What’s written in it later shows too.'),
          info(
            `show-later-${c.id}`,
            'About what they read',
            'Whoever writes it: you, an AI or another card. Links into Hetu, files and pictures are left out.',
          ),
        ),
      ];
    if (!('keeps' in c)) return [];
    const from = named(c.after),
      more = new Set(c.after).size > 1;
    const include = c.after.length
      ? el(
          'div',
          { class: 'show-more up' },
          el(
            'label',
            { class: 'site-keep' },
            box(`keep ${c.id}`, c.keeps, null, (on) => {
              what.saved = { ...what.saved, [c.id]: on };
              what.knew = { ...what.knew, [c.id]: undefined };
              soon(0);
            }),
            el(
              'span',
              {},
              `Include what comes from ${from}`,
              el('small', {}, 'This card may hold words from there, which you don’t show.'),
            ),
          ),
          info(
            `show-keep-${c.id}`,
            'About what comes from there',
            `${from} ${more ? 'lead' : 'leads'} to this card and ${more ? 'aren’t' : 'isn’t'} shown. ${c.result ? 'Without this tick friends see it empty.' : 'Without this tick friends see the card as new, and it stays still.'}`,
          ),
        )
      : null;
    if (c.result) return resultAlong({ el, info }, c, { include, stays: what.stays }).filter(Boolean);
    return [include, c.saved === null ? null : savedOf({ el }, c, c.id), ...codeOf({ el }, c, c.id)].filter(Boolean);
  };
}
