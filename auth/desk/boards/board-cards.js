// "This board": one window for who may do what on a board and for what there is to say of its cards, a tab each. It's built of the Versions window's parts (v-…): a list
// on the left and the chosen one on the right. On a phone the list comes first, and the chosen one takes its place.
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

/**
 * tabs: [{ id, name, about, count(), make(frame) }], make answering { list, panel, load(), changed(), gone() }: the two sides, a first look, and what to do when
 * something on the board changed or the tab is left. tab: which is open first. Answers { dialog, changed() }.
 */
export function openBoardCards({ el, fill, iconButton, board, restore, tabs, tab }) {
  let now = null,
    part = null;
  const side = el('div', { class: 'v-side-list' }),
    body = el('div', { class: 'v-body' }, side),
    name = el('span', { class: 'v-board' }, board.name),
    tip = el('span', { class: 'card-tip', id: 'cards-about', role: 'tooltip' });
  const title = el('h2', { id: 'cards-title' }, 'This board');
  const frame = {
    /** For a tab that's about more than this board: what the window is about then, or '' for the board again. */
    title(about) {
      title.textContent = about || 'This board';
      name.hidden = !!about;
    },
    open: (yes) => dialog.classList.toggle('v-open', yes),
    close: () => dialog.close(),
    small: () => window.matchMedia('(max-width: 720px)').matches,
  };
  const heads = tabs.map((t) =>
    el('button', {
      type: 'button',
      class: 'v-tab',
      role: 'tab',
      id: `cards-${t.id}`,
      onclick: () => show(t.id),
      onkeydown: (e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!by) return;
        const next = tabs[(tabs.indexOf(t) + by + tabs.length) % tabs.length];
        show(next.id);
        heads[tabs.indexOf(next)].focus();
      },
    }),
  );
  const dialog = el(
    'dialog',
    { class: 'connect versions board-cards', 'aria-labelledby': 'cards-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        title,
        name,
        el(
          'span',
          { class: 'card-info' },
          iconButton('info', 'About this list', () => {}, {
            'aria-expanded': 'false',
            'aria-describedby': 'cards-about',
          }),
          tip,
        ),
        tabs.length > 1
          ? el('div', { class: 'v-tabs', role: 'tablist', 'aria-labelledby': 'cards-title' }, heads)
          : null,
        iconButton('close', 'Close', () => dialog.close()),
      ),
      body,
    ),
  );
  function counts() {
    tabs.forEach((t, i) => {
      const n = t.count?.() || 0;
      fill(heads[i], t.name, n ? el('span', { class: 'count' }, String(n)) : null);
      if (n) heads[i].setAttribute('aria-label', `${t.name}, ${n} waiting`);
      else heads[i].removeAttribute('aria-label');
    });
  }
  function show(id) {
    const t = tabs.find((x) => x.id === id);
    if (!t || now === t) return;
    part?.gone?.();
    now = t;
    frame.title('');
    part = t.make(frame);
    dialog.classList.remove('v-open');
    tip.textContent = t.about;
    tabs.forEach((x, i) => {
      heads[i].setAttribute('aria-selected', String(x === t));
      heads[i].tabIndex = x === t ? 0 : -1;
    });
    fill(side, part.list);
    fill(body, side, part.panel);
    part.load();
  }
  counts();
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    part?.gone?.();
    fadeAway(dialog);
    restore?.focus?.({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  show(tab);
  return {
    dialog,
    changed() {
      counts();
      part?.changed?.();
    },
  };
}
