// What the desk is besides itself when it's the page of somebody who works together on a board of someone else's (visiting.js): whose board it is, in the bar, what couldn't be done, and the end.
import { hello } from './visiting.js';

/** h: the desk's { el, S, bar, flash, look (what's new comes in), notes(), all (show the whole board) }. */
export function beginWith(h) {
  const { el, bar } = h;
  let last = '',
    when = 0;
  const name = el('b', {}),
    says = el('span', {}, 'Working together');
  bar.prepend(el('div', { class: 'with-whom', role: 'status' }, name, says));
  const { notice } = document.documentElement.dataset;
  if (notice)
    bar.append(
      el('a', { class: 'with-privacy', href: notice, target: '_blank', rel: 'noopener noreferrer' }, 'Privacy'),
    );
  h.all();
  hello({
    room(r) {
      name.textContent = r.title;
      document.title = r.title;
      const { use, notes, change, add } = r.may;
      says.textContent = r.own
        ? 'Your preview'
        : use || notes || change || add
          ? 'Working together'
          : 'You can look here';
      document.documentElement.toggleAttribute('data-no-add', !add);
    },
    look: () => h.look(),
    fresh: (id) => h.notes().then((m) => m.freshNote(id)),
    // The same refusal over and over, as while a slider is moved, is said once.
    say(text) {
      if (text === last && Date.now() - when < 4000) return;
      [last, when] = [text, Date.now()];
      h.flash(text);
    },
    over(why) {
      document.documentElement.toggleAttribute('data-over', true);
      says.textContent = why ? 'Opened elsewhere' : 'This has ended';
      h.flash(why || 'This has ended. The board stays here to look at until you close the page.');
    },
  });
}
