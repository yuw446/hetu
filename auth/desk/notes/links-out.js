// What a link in a note does when it opens a page: Hetu can ask first, beside the link, and names the address then. When it asks is one choice for all of a
// person's notes ("Confirm links" in Settings, `noteLinks`): before links that leave their own domain, before every link, or never.
// What opens here, beside its word (words.js), leaves nothing and isn't asked about: such a press never gets this far.
import { openBeside } from '../cards/dress.js';
import { isOwn, leavingOf } from '../cards/leaving-rules.js';
import { api } from '../shared/api.js';

const LATE = 600; // ms after the question comes in which Open doesn't count: a double click on the link would answer it unread
const LONG = 60; // letters of an address after its site

/** The words for each choice, as Settings shows them. */
export const ASKS = { away: 'External', all: 'All', never: 'None' };
const webOf = (href) => {
  try {
    const to = new URL(href, location.href);
    return /^https?:$/.test(to.protocol) ? to : null;
  } catch {
    return null;
  }
};
/** Whether a press on this link is asked about. now: the choice; here: Hetu's own host. */
export const asksFirst = (to, now, here) => now === 'all' || (now === 'away' && !isOwn(to.hostname, here));

/** el: the desk's. S: its state, whose settings hold the choice. kept(): they changed. Answers { now(), set(choice) }. */
export function makeLinksOut({ el, S, kept }) {
  const now = () => leavingOf({ leaving: S.settings?.noteLinks });

  function ask(a, to) {
    const rest = `${to.pathname}${to.search}${to.hash}`.replace(/^\/$/, ''),
      since = performance.now(),
      shut = () => pop.close();
    // A real link, so that the tab comes straight from the press: Safari opens none otherwise.
    const go = el(
      'a',
      {
        class: 'go',
        href: to.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        onclick: (e) => {
          if (performance.now() - since < LATE) return e.preventDefault();
          setTimeout(shut);
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' && e.repeat) e.preventDefault(); // the key that pressed the link is still down
        },
      },
      'Open',
    );
    const pop = openBeside(
      {
        el,
        title: isOwn(to.hostname, location.hostname)
          ? 'This link opens another page'
          : 'This link goes to another site',
        label: `Open ${to.host}?`,
        beside: a,
        restore: a,
        kind: 'link-out',
      },
      // The site is as the browser reads it, so letters that only look like others show.
      el(
        'p',
        {},
        el('b', {}, to.host),
        rest ? el('span', {}, rest.length > LONG ? `${rest.slice(0, LONG)}…` : rest) : null,
      ),
      el('div', { class: 'confirm-actions' }, el('button', { type: 'button', onclick: shut }, 'Stay here'), go),
    );
    go.focus({ preventScroll: true });
  }
  /** Ask about this link, if that's wanted. Answers whether it does. */
  function asks(a) {
    const to = webOf(a.href);
    if (!to || !asksFirst(to, now(), location.hostname)) return false;
    ask(a, to);
    return true;
  }
  const pressed = (e) => {
    if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const a = e.target.closest?.('.notes a[href]');
    if (!a || a.isContentEditable || a.closest('.note-file')) return;
    if (asks(a)) e.preventDefault();
  };
  document.addEventListener('click', pressed);
  document.addEventListener('auxclick', pressed); // the middle button opens a tab too, where it doesn't move the board
  // The writing box opens a link itself, with ⌘ or Ctrl, and says so first (writer.js).
  document.addEventListener('note-link', (e) => {
    if (asks(e.target)) e.preventDefault();
  });

  async function set(choice) {
    const was = S.settings.noteLinks;
    S.settings.noteLinks = choice;
    const r = await api('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ noteLinks: choice }),
    }).catch(() => null);
    if (r?.ok) kept();
    else S.settings.noteLinks = was;
    return !!r?.ok;
  }
  return { now, set };
}
