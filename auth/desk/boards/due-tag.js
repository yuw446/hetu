// The tag over a card's top edge that says how it's doing: which computer has it, what goes on now with an icon that moves, and for how long. Nothing on
// the card moves for it. What it says is worked out in due.js (cards that wait) and agents/stage.js (AI cards at work).
import { icon } from '../shared/icons.js';
import { clock } from '../agents/work.js';

const ICONS = { asks: 'hand', working: 'play', queued: 'clock', next: 'reload', stuck: 'laptop', failed: 'info' },
  FADE = 200; // ms, as --fade in guide/card.css

/** looksForWrong(): whether a press on one that's stuck or failed says what's wrong, which look(card, tag) does. goTo(card): what a press does on one
 *  that waits for a yes on another card. */
export function makeDueTags({ el, fill, looksForWrong, titleFor, look, goTo }) {
  const timed = new Map(); // the tags with a time on them → since when
  let beat = 0;
  const setTime = (tag) => {
    const ms = Date.now() - timed.get(tag),
      says = ms < 1000 ? '' : clock(ms),
      time = tag.lastChild;
    if (time.textContent !== says) time.textContent = says;
  };
  function tick() {
    for (const tag of timed.keys())
      if (tag.isConnected) setTime(tag);
      else timed.delete(tag);
    if (!timed.size) beat = clearInterval(beat) || 0;
  }
  function leave(tag) {
    timed.delete(tag);
    tag.classList.add('leaving');
    setTimeout(() => tag.remove(), FADE);
  }
  /** due: { is, says, id, at?: the card that asks, icon?, on?: a computer's name, since?: by this device's clock }, or null for none. */
  return function showDue(node, due) {
    let tag = node.querySelector(':scope > .due-tag:not(.leaving)');
    if (!due) return tag && leave(tag);
    const asks = due.is === 'asks',
      wrongs = asks || (['stuck', 'failed'].includes(due.is) && looksForWrong());
    if (tag && (tag.tagName === 'BUTTON') !== wrongs) {
      tag.remove();
      tag = null;
    }
    if (!tag)
      node.append(
        (tag = el(
          wrongs ? 'button' : 'div',
          wrongs
            ? {
                class: 'due-tag',
                type: 'button',
                onclick: () => (tag.dataset.at ? goTo(tag.dataset.at) : look(tag.dataset.card, tag)),
              }
            : { class: 'due-tag' },
          el('span', { class: 'due-on', hidden: true }, icon('laptop'), el('span', {})),
          el('span', { class: 'due-now' }),
          el('span', { class: 'due-time' }),
        )),
      );
    if (
      wrongs &&
      (tag.dataset.card !== due.id || tag.dataset.at !== (due.at || '') || !tag.title.startsWith(due.says))
    ) {
      tag.dataset.card = due.id;
      tag.dataset.at = due.at || '';
      tag.title = asks
        ? `An earlier run waits for your yes on “${titleFor(due.at)}”, and this one starts after it. Go there`
        : `${due.says}. What’s wrong?`;
      tag.setAttribute('aria-label', tag.title);
    }
    if (tag.dataset.is !== due.is) tag.dataset.is = due.is;
    const [on, now] = tag.children,
      sign = due.icon || ICONS[due.is];
    if (on.hidden === !!due.on) on.hidden = !due.on;
    if (due.on && on.lastChild.textContent !== due.on) on.lastChild.textContent = due.on;
    // New nodes for another icon, so that it fades in. A line in which only the time left changes stays as it is.
    if (now.dataset.sign !== sign) {
      now.dataset.sign = sign;
      fill(now, el('span', { class: 'due-icon' }, icon(sign)), el('span', {}, due.says));
    } else if (now.lastChild.textContent !== due.says) now.lastChild.textContent = due.says;
    if (due.since) {
      timed.set(tag, due.since);
      setTime(tag);
      beat ||= setInterval(tick, 1000);
    } else if (timed.delete(tag) || tag.lastChild.textContent) tag.lastChild.textContent = '';
  };
}
