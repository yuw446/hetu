// The story of a website: a window with every page that was online at its address, the newest first, what each update changed, and the way back to one.
// The server keeps the pages (src/cards/site-story.js). It has the parts of a board's Versions window (boards/history.js), and tells what changed in the
// words and rows of the window that publishes (site-diff.js, site-rows.js).
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { FAILED, LIMITS, makeAsk } from './site-ask.js';
import { closedCare } from './site-care.js';
import { siteDiff } from './site-diff.js';
import { pageLook } from './site-look.js';
import { newsRows } from './site-rows.js';

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** Today, Yesterday, or the date. */
export function dayFor(ms, now = Date.now()) {
  const d = new Date(ms),
    t = new Date(now),
    y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === t.getFullYear() ? { weekday: 'short' } : { year: 'numeric' }),
  });
}
const when = (ms) => `${dayFor(ms)}, ${clock(ms)}`,
  inside = (ms) => when(ms).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase());

const ALSO = {
  title: 'Title',
  by: 'Whose it is',
  foot: 'Label or links',
  events: 'What visitors set off',
  order: 'Order of the cards',
  named: 'Names of cards',
  cords: 'Cords',
  moved: 'Places of cards',
  coloured: 'Colours',
  colour: 'Colour',
  board: 'A whole board or one card',
};
/** What an update was about, in a few words. brief: { cards: [{ name }], also: [what else] }, or null when it isn't known. */
export function aboutOf(brief) {
  if (!brief) return '';
  const names = [...new Set(brief.cards.map((c) => c.name))],
    all = names.length ? names : [...new Set(brief.also.map((k) => ALSO[k] || 'The page around the cards'))];
  return all.length > 2 ? `${all[0]} and ${all.length - 1} more` : all.join(', ');
}
/** A page's line in the list: { icon, name, said }. pages: all of them, for the one it went back to. */
export function lineOf(x, pages) {
  if (x.how === 'began')
    return { icon: 'globe', name: 'The earliest page kept', said: 'What was online before isn’t known' };
  if (x.how === 'online') return { icon: 'globe', name: 'Put online', said: x.title };
  if (x.how === 'back') {
    const to = pages.find((y) => y.n === x.back);
    return { icon: 'undo', name: 'Went back', said: to ? `To ${inside(to.at)}` : 'To an earlier page' };
  }
  return { icon: 'reload', name: 'Update', said: aboutOf(x.brief) };
}

/** card: the card on the board, or name: the website's. called: what it's called until the server has said the address. */
export async function openSiteStory({
  el,
  fill,
  icon,
  iconButton,
  openMenu,
  restore,
  card = '',
  name = '',
  called = '',
}) {
  const { call } = makeAsk({ limits: LIMITS });
  let story = null, // { name, host, online, pages, until }
    chosen = 0,
    turn = 0;
  const list = el('div', { class: 'v-list' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    panel = el('section', { class: 'v-panel', 'aria-label': 'The chosen page', tabindex: '-1' }),
    title = el('h2', { id: 'site-story-title' }, called || 'Website'),
    stays = el('p', { class: 'v-quiet site-until', hidden: true });
  const dialog = el(
    'dialog',
    { class: 'connect versions site-look site-story', 'aria-labelledby': 'site-story-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        el('span', { class: 'badge' }, icon('globe')),
        title,
        el('span', { class: 'v-board' }, 'Website version history'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'v-body' }, el('div', { class: 'v-side-list' }, list, stays), panel),
    ),
  );
  const at = (n) => `/desk/api/site/story?name=${encodeURIComponent(story.name)}&n=${n}`,
    small = () => matchMedia('(max-width: 720px)').matches;

  function item(x) {
    const l = lineOf(x, story.pages);
    return el(
      'button',
      {
        type: 'button',
        class: 'v-item',
        'data-n': String(x.n),
        'aria-current': x.n === chosen ? 'true' : null,
        onclick: () => choose(x.n, true),
      },
      el('span', { class: 'badge' }, icon(l.icon)),
      el(
        'span',
        { class: 'v-what' },
        el('span', { class: 'v-name' }, l.name),
        x.now || l.said
          ? el(
              'small',
              {},
              x.now ? el('strong', {}, 'Online now') : null,
              x.now ? (x.how === 'update' && l.said ? ` · ${l.said}` : '') : l.said,
            )
          : null,
      ),
      el('span', { class: 'v-when' }, el('time', {}, clock(x.at))),
    );
  }
  function drawList() {
    const { pages, host, online, until } = story,
      days = new Map();
    if (story.name) title.textContent = `${story.name}.${host}`;
    for (const x of pages) {
      const d = dayFor(x.at);
      days.set(d, [...(days.get(d) || []), x]);
    }
    fill(
      list,
      pages.length
        ? [...days].map(([d, xs]) => el('section', { class: 'v-day' }, el('h3', {}, d), xs.map(item)))
        : el(
            'p',
            { class: 'v-quiet' },
            'Nothing was put online from this card yet. Each update shows here once there is one.',
          ),
    );
    stays.hidden = online || !until;
    stays.textContent = until
      ? `Offline. These pages are kept until ${new Date(until).toLocaleDateString([], { month: 'long', day: 'numeric' })}.`
      : '';
    dialog.classList.toggle('none-yet', !pages.length);
  }
  async function load() {
    const r = await call(
      `/desk/api/site/story?${story?.name || name ? `name=${encodeURIComponent(story?.name || name)}` : `card=${encodeURIComponent(card)}`}`,
    );
    if (!r.ok) return r.error || FAILED;
    story = r;
    drawList();
    return '';
  }

  function closePanel() {
    dialog.classList.remove('v-open');
    list.querySelector('[aria-current]')?.focus();
  }
  function draw(x, body, foot, menu = null) {
    const l = lineOf(x, story.pages);
    fill(
      panel,
      el(
        'header',
        { class: 'v-head' },
        iconButton('back', 'All pages', closePanel, { class: 'icon v-back' }),
        el(
          'div',
          {},
          el('h3', {}, when(x.at)),
          el('small', {}, x.how === 'back' ? `${l.name} ${l.said.replace(/^To/, 'to')}` : l.name),
        ),
        menu,
      ),
      el('div', { class: 'v-changes' }, ...[body].flat(Infinity).filter(Boolean)),
      foot ? el('footer', { class: 'v-foot' }, foot) : null,
    );
  }
  /** Show one on the right. open: it was pressed, so on a phone it takes the list's place. told: what just happened. */
  async function choose(n, open = false, told = '') {
    const x = story.pages.find((y) => y.n === n),
      mine = ++turn;
    if (!x) return;
    chosen = n;
    for (const b of list.querySelectorAll('.v-item')) {
      if (Number(b.dataset.n) === n) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    if (open) {
      dialog.classList.add('v-open');
      if (small()) panel.focus({ preventScroll: true });
    }
    const r = x.seen ? { ...x.seen, ok: true } : await call(at(n));
    if (mine !== turn) return;
    if (!r.ok) return draw(x, el('p', { class: 'v-quiet bad' }, r.error || FAILED));
    x.seen = r;
    try {
      show(x, told);
    } catch (e) {
      console.error('page', n, e);
      draw(x, el('p', { class: 'v-quiet bad' }, 'What changed here can’t be shown. The page is still kept.'));
    }
  }
  /** What it changed beside the page before it. */
  function changesOf({ how, seen }) {
    if (!('changes' in seen))
      return how === 'online' || how === 'began'
        ? []
        : [el('p', { class: 'v-quiet' }, 'The page before it isn’t kept, so what changed can’t be shown.')];
    if (!seen.changes) return [el('p', { class: 'v-quiet' }, 'What changed can’t be told for this one.')];
    const d = siteDiff({ el }, seen.changes),
      same = !d.parts.length && !d.say;
    return [
      el('h3', {}, 'What changed'),
      d.say || same
        ? el('p', { class: 'v-quiet' }, d.say || 'Nothing. It’s the same page as the one before it.')
        : null,
      el('div', { class: 'site-news' }, ...newsRows({ el }, d.parts)),
    ];
  }
  function show(x, told = '') {
    const more = x.now
      ? null
      : iconButton(
          'more',
          'More',
          () => {
            const r = more.getBoundingClientRect();
            openMenu(
              r.right,
              r.bottom + 4,
              [{ label: 'Delete this page…', icon: 'trash', danger: true, onSelect: () => askDelete(x) }],
              { title: 'This page', icon, restore: more, into: dialog },
            );
          },
          { 'aria-haspopup': 'menu' },
        );
    draw(
      x,
      [told ? el('p', { class: 'v-told', role: 'status' }, told) : null, pageLook({ el }, x.seen), changesOf(x)],
      x.now
        ? el('span', { class: 'v-quiet' }, 'Visitors see this page now')
        : el(
            'button',
            { type: 'button', class: 'v-go', onclick: () => askBack(x) },
            icon('undo'),
            'Go back to this page',
          ),
      more,
    );
  }
  /** Ask first. go(): does it, and answers what went wrong, or ''. */
  function ask(x, head, body, label, go, danger = false) {
    const bad = el('p', { class: 'v-told bad', role: 'status' }),
      cancel = el(
        'button',
        {
          type: 'button',
          class: 'v-plain',
          onclick: () => {
            show(x);
            panel.focus({ preventScroll: true });
          },
        },
        'Cancel',
      ),
      yes = el(
        'button',
        {
          type: 'button',
          class: `v-go${danger ? ' danger' : ''}`,
          onclick: async () => {
            yes.disabled = cancel.disabled = true;
            yes.setAttribute('aria-busy', 'true');
            bad.textContent = '';
            const wrong = await go();
            yes.disabled = cancel.disabled = false;
            yes.removeAttribute('aria-busy');
            bad.textContent = wrong || '';
          },
        },
        label,
      );
    draw(x, [el('h4', { class: 'v-ask' }, head), ...body, bad], [cancel, yes]);
    cancel.focus();
  }
  /** The list anew, with one of them shown. */
  async function again(n, told) {
    const wrong = await load();
    if (wrong) return wrong;
    await choose(n || story.pages[0]?.n, false, told);
    if (!story.pages.length) fill(panel);
    panel.focus({ preventScroll: true });
    return '';
  }
  const LOST = 'Hetu’s answer got lost. Close this window and open it again to see what’s online.';
  async function askBack(x) {
    // Asked again: a card may have been marked as sensitive since the page was looked at.
    const mine = turn,
      r = await call(at(x.n));
    if (mine !== turn) return;
    if (!r.ok) return draw(x, el('p', { class: 'v-quiet bad' }, r.error || FAILED));
    x.seen = r;
    const address = `${story.name}.${story.host}`;
    ask(
      x,
      'Go back to this page?',
      [
        closedCare({ el }, x.seen.closed),
        pageLook({ el }, x.seen),
        el(
          'p',
          {},
          story.online
            ? `Visitors of ${address} see this page again, exactly as it was, within 10 seconds.`
            : `${address} goes online again with this page, exactly as it was.`,
        ),
        el(
          'p',
          { class: 'v-quiet' },
          `Your board doesn’t change, so your next Update puts the board’s page there again.${story.online ? ' The page that’s online now stays in this list.' : ''}`,
        ),
      ],
      x.seen.closed.marked.length || x.seen.closed.reached.length ? 'Go back anyway' : 'Go back',
      async () => {
        const r = await call('/desk/api/site/story/back', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: story.name, n: x.n, hash: x.seen.hash }),
        });
        if (r.lost) return LOST;
        if (r.changed) x.seen = null;
        if (!r.ok) return r.error || FAILED;
        dispatchEvent(new Event('hetu:sites')); // a Website card says where it's online (../cards/website.js)
        return again(0, 'Done. This page is online.');
      },
    );
  }
  function askDelete(x) {
    ask(
      x,
      'Delete this page?',
      [
        el('p', {}, 'It’s gone for good, with its cards, texts, settings and picture, and you can’t go back to it.'),
        el('p', { class: 'v-quiet' }, 'Backups keep it a while longer.'),
      ],
      'Delete it',
      async () => {
        const next = story.pages[story.pages.indexOf(x) + 1] || story.pages[story.pages.indexOf(x) - 1],
          r = await call(at(x.n), { method: 'DELETE' });
        if (r.lost) return LOST;
        return r.ok ? again(next?.n, 'Deleted.') : r.error || FAILED;
      },
      true,
    );
  }

  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  const closed = new Promise((done) => {
    dialog.addEventListener('close', () => {
      turn++;
      fadeAway(dialog);
      if (restore?.isConnected) restore.focus({ preventScroll: true });
      done();
    });
  });
  document.body.append(dialog);
  showWindow(dialog);
  const wrong = await load();
  if (wrong) fill(list, el('p', { class: 'v-quiet bad', role: 'status' }, wrong));
  else await choose(story.pages[0]?.n);
  return closed;
}
