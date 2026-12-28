// The story of one of Hetu's own kinds of card: a window with what changed on it, day by day, and above that what's built and not live yet. The server puts it
// together (src/cards/hetu-story.js). It's in the parts of a custom card's story (agents/card-story.js), without its pictures: the older code isn't kept in Hetu.
import { KINDS, wordOf } from '../agents/kinds-of-change.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { colourCss } from './dress.js';

/** The day, as short as it can be. */
export function dayOf(ms, now = Date.now()) {
  const d = new Date(ms),
    t = new Date(now),
    y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], {
    month: 'long',
    day: 'numeric',
    ...(d.getFullYear() === t.getFullYear() ? {} : { year: 'numeric' }),
  });
}
/** The line in days, newest first: [{ day, of: [entries] }]. */
export function daysOf(line, now) {
  const days = [];
  for (const x of line) {
    const day = dayOf(x.at, now);
    if (days.at(-1)?.day !== day) days.push({ day, of: [] });
    days.at(-1).of.push(x);
  }
  return days;
}

let styled = null;
/** Its styles, asked for with the first one that's opened. */
export const dress = () =>
  (styled ??= new Promise((done) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./hetu-story.css', import.meta.url).href;
    link.onload = done;
    link.onerror = () => {
      link.remove();
      styled = null;
      done();
    };
    document.body.append(link); // after desk.css, which it builds on
  }));

/** Changes as rows: a dot in the colour of its kind, the line, and for the owner what was asked and the pull request. */
export function rowsOf({ el, icon }, all) {
  const row = ({ kind, text, asked, pr, url }) =>
    el(
      'li',
      { class: 'h-row', style: { '--k': colourCss(KINDS[kind].colour) } },
      el('span', { class: 'h-dot', 'aria-hidden': 'true' }),
      el(
        'div',
        {},
        el(
          'p',
          {},
          wordOf({ kind }) ? el('b', { class: 'h-kind', title: KINDS[kind].about }, wordOf({ kind })) : null,
          text,
        ),
        asked ? el('p', { class: 'h-asked' }, el('span', {}, 'You asked'), asked) : null,
      ),
      url
        ? el(
            'a',
            {
              class: 'icon h-link',
              href: url,
              target: '_blank',
              rel: 'noopener',
              title: `Pull request ${pr} on GitHub`,
              'aria-label': `Pull request ${pr} on GitHub`,
            },
            icon('open'),
          )
        : null,
    );
  return el(
    'ul',
    { class: 'h-list' },
    all.map((x) => row(x)),
  );
}

/** card: { name, badge() }. load(): { ok, line } or { error }. coming(): { ok, coming, needs, error }, or null for who isn't an owner. */
export async function openHetuStory({ el, fill, icon, iconButton, card, load, coming, restore }) {
  await dress();
  const list = el('div', { class: 'h-days' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    next = el('section', { class: 'h-next', hidden: !coming });
  const dialog = el(
    'dialog',
    { class: 'connect versions hetu-story', 'aria-labelledby': 'hetu-story-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        card.badge(),
        el('h2', { id: 'hetu-story-title' }, card.name),
        el('span', { class: 'v-board' }, 'Card version history'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'h-body', tabindex: '-1' }, next, list),
    ),
  );
  const rows = (all) => rowsOf({ el, icon }, all);
  const ahead = (...inside) => fill(next, el('h3', {}, 'Not live yet'), ...inside);
  const said = (text, bad = false) => el('p', { class: `v-quiet${bad ? ' bad' : ''}`, role: 'status' }, text);

  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  if (coming) ahead(said('Looking on GitHub…'));
  document.body.append(dialog);
  showWindow(dialog);
  load().then((r) =>
    fill(
      list,
      !r.ok
        ? said(r.error || 'That didn’t work. Try again in a moment.', true)
        : r.line.length
          ? daysOf(r.line).map(({ day, of }) => el('section', { class: 'h-day' }, el('h3', {}, day), rows(of)))
          : said('Nothing is written down about this card yet.'),
    ),
  );
  coming?.().then((r) =>
    ahead(
      r.needs === 'key'
        ? said('Add a GitHub token in Settings to see what’s on its way.')
        : !r.ok || r.error
          ? said(r.error || 'GitHub couldn’t answer just now.', true)
          : r.coming.length
            ? rows(r.coming)
            : said('Nothing listed yet. A change shows here once its pull request says which card it’s for.'),
    ),
  );
  return dialog;
}
