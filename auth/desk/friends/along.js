// What a ticked card takes along to friends, under its row in "Share live…" (friends-window.js): a note's words and whether they may write in it, and what a custom card saved and its code.
import { codeOf, fold, savedOf } from '../settings/site-rows.js';

/** what: what the window asks for. box(key, checked, name, change): a tick. named(ids): these cards in words. mayWrite(id, on): that tick was changed. */
export function makeAlong({ el, what, box, named, mayWrite, soon }) {
  return function along(c) {
    if (c.note)
      return [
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
              `Their words go into your note${c.boards > 1 ? `, which is on ${c.boards} boards` : ''}. Each time stays a version you can go back from. Cards that read this note wait until you let them go on.`,
            ),
          ),
        ),
        fold(
          { el },
          `words ${c.id}`,
          'What they read',
          el('pre', { tabindex: '0', 'aria-label': `The words of ${c.title}` }, c.words || 'No words yet'),
        ),
        el(
          'small',
          {},
          'What you, an AI or another card write in it later shows too. Links into Hetu, files and pictures are left out.',
        ),
      ];
    if (!('keeps' in c)) return [];
    const from = named(c.after),
      more = new Set(c.after).size > 1;
    return [
      c.after.length
        ? el(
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
              el(
                'small',
                {},
                `${from} ${more ? 'lead' : 'leads'} to this card and ${more ? 'aren’t' : 'isn’t'} shown. What this card says and saved may hold words from there. Without this tick friends see the card as new, and it stays still.`,
              ),
            ),
          )
        : null,
      c.saved === null ? null : savedOf({ el }, c, c.id),
      ...codeOf({ el }, c, c.id),
    ].filter(Boolean);
  };
}
