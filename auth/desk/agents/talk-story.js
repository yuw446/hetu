// The Story in a card's chat (talks.js): what changed on the card and why, version by version, as it stays once the talk that led to it has gone.
import { render } from '../notes/markdown.js';
import { FIRST, isFirst } from './kinds-of-change.js';
import { foldButton, folded, kindWord, named, tryRows } from './tries.js';

/** What the history of a card's own code is called. */
export const HISTORY = 'Card version history';

/**
 * past: the element it's drawn in. hint: the line over the field. area: what gets the keyboard back after a look at every version. mineOf(): { kept: its entries }.
 * oldest(): the first version whose code is still there. triesOf(): the tries of its code, and toSave(): the box for those that aren't saved yet (tries.js). told, tell, twice, chip, versionWord, when: as talks.js has them. begins: beginning.js. Answers { draw(), leave() }.
 */
export function makeTalkStory(
  { el, fill, icon, iconButton },
  desk,
  { card, past, hint, area, mineOf, triesOf, toSave, oldest, told, tell, twice, chip, versionWord, when, begins },
) {
  let drawn = '',
    editing = null; // the entry that's being changed
  const unfolded = new Set(); // the entries whose tries are shown
  /** One entry: its kind, what changed, why, what was asked for, and since which version. */
  function entry({ x, tries }) {
    if (!x) return el('article', { class: 'talk-entry' }, under('', tries));
    const words = el('div', { class: 'notes-view' });
    words.append(render(x.what, { onWiki: chip }));
    if (editing === x.id) {
      const what = el('textarea', { rows: '3', 'aria-label': 'What changed', maxlength: '4000' }),
        why = el('textarea', { rows: '2', 'aria-label': 'Why', placeholder: 'Why', maxlength: '600' });
      what.value = x.what;
      why.value = x.why || '';
      const done = () => {
        editing = null;
        drawn = '';
        draw();
      };
      return el(
        'article',
        { class: 'card-root talk-entry editing', 'data-asks': '' },
        what,
        why,
        el(
          'div',
          { class: 'talk-yes' },
          el('button', { type: 'button', class: 'plain', onclick: done }, 'Cancel'),
          el(
            'button',
            {
              type: 'button',
              class: 'card-go',
              onclick: async () => {
                const no = await told('story', { id: x.id, what: what.value, why: why.value }, 'PUT');
                if (no) tell(no, true);
                else done();
              },
            },
            'Save',
          ),
        ),
      );
    }
    return el(
      'article',
      { class: 'talk-entry' },
      el(
        'div',
        { class: 'talk-by' },
        x.kind && isFirst(x) ? null : kindWord(el, x),
        x.version ? el('b', {}, versionWord(x.version, x.kind && isFirst(x) ? FIRST : `Version ${x.version}`)) : null,
        el(
          'span',
          {},
          [
            when(x.at).replace(/, \d.*$/, ''),
            x.whole && x.by === 'you' ? 'saved by you' : { ai: 'written by an AI', you: 'kept by you' }[x.by],
            x.edited && 'edited by you',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
        iconButton('pencil', 'Change this entry', () => {
          editing = x.id;
          drawn = '';
          draw();
        }),
        twice('Delete this entry', 'Press again to delete it.', tell, () => told('story', { id: x.id }, 'DELETE')),
      ),
      words,
      x.why ? el('p', { class: 'talk-why' }, x.why) : null,
      x.said || x.asked
        ? el(
            'p',
            { class: 'talk-asked' },
            el('span', {}, x.said ? 'You asked' : 'You asked, as the AI tells it'),
            x.said || x.asked,
          )
        : null,
      under(x.id, tries),
    );
  }
  /** What was tried on the way to a version, folded. */
  function under(id, tries) {
    if (!tries.length) return null;
    const open = unfolded.has(id);
    return [
      foldButton({ el, icon }, named(tries.map((y) => y.version)), open, () => {
        if (open) unfolded.delete(id);
        else unfolded.add(id);
        const at = [...past.querySelectorAll('.talk-entry > .tries-fold')].indexOf(document.activeElement);
        drawn = '';
        draw();
        past.querySelectorAll('.talk-entry > .tries-fold')[at]?.focus({ preventScroll: true });
      }),
      open
        ? tryRows({ el }, tries.map((y) => ({ n: y.version, at: y.at, note: y })).reverse(), (at) =>
            when(at).replace(/, \d.*$/, ''),
          )
        : null,
    ];
  }
  function draw() {
    const { kept } = mineOf(),
      whole = desk.story?.(card, area),
      first = whole && begins(desk.thing(card), kept, when, versionWord),
      now = JSON.stringify([kept, editing, oldest(), triesOf()]);
    if (now === drawn || (editing && drawn)) return;
    drawn = now;
    fill(
      past,
      whole
        ? el(
            'div',
            { class: 'card-root talk-whole' },
            el('button', { type: 'button', class: 'plain', onclick: whole }, 'See every version'),
          )
        : null,
      toSave(),
      kept.length
        ? folded(kept, triesOf()).entries.reverse().map(entry)
        : el(
            'div',
            { class: 'talk-none' },
            icon('history'),
            el(
              'p',
              {},
              'What changes on this card, and why, is written here with each new version. You can keep any message of the Work chat here too.',
            ),
          ),
      first,
    );
    fill(hint, kept.length ? el('span', {}, 'An AI that works on this card reads this first.') : null);
  }
  return {
    draw,
    /** Another side is shown, or this one anew. */
    leave() {
      drawn = '';
      editing = null;
    },
  };
}
