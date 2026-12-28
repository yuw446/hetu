// A board with many cards on a phone: it opens as a list of names, and a card opens where its row is pressed.
//
// It's only how this phone shows the board. The board itself, and the computer, stay as they were, and what's folded away goes on running.
// What was opened or folded by hand is kept on the device (foldsHere in cards/framing.js), and that goes before the list.
import { coverOf, foldersAround, OUT } from './folder.js';
import { find } from './search.js';
import { icon, setIcon } from '../shared/icons.js';

/** With more cards than this a board opens as a list. Eight open ones are about five screens. */
export const MOST_OPEN = 8;
/** How many cards stand on a board: not those in a closed stack, which are one with it. */
export const standing = (layout) => layout.panes.filter((p) => p.id !== OUT && !coverOf(layout, p)).length;

/** desk: { PHONE, el, iconButton, ui, board, paneEls, paneById, seen, iconOf, accentOf, nameOn, foldsHere, keepFolds, isFolded, collapse, place, settleAll,
 *  arrange, showCard, sfx, choosing: whether they're choosing cards one by one }. */
export function makePhoneList(desk) {
  const { PHONE, el, iconButton, ui, board, paneEls, paneById, foldsHere } = desk;
  let at = '',
    is = false;
  /** Whether the board is a list now. Settled as it opens, so that one card more or less doesn't fold the others under their finger. */
  function listed() {
    if (!PHONE.matches || !board()) return false;
    const here = `${board().id} ${board().inside || ''}`;
    if (here !== at) {
      at = here;
      is = standing(board().layout) > MOST_OPEN;
    }
    return is;
  }
  /** How a card starts here, until they open or fold it: `collapsed`, and for a stack whether its cards are laid out. */
  const startOf = (p) => (listed() ? true : p.collapsed || false),
    startOpen = (p) => !listed() && !!p.open,
    isLaidOut = (p) => (PHONE.matches ? foldsHere[`${p.id}/open`] : null) ?? startOpen(p);

  /** Fold or open something with the bar that was pressed staying under the finger, though what's above or below it changes height. */
  function steady(id, change) {
    const bar = paneEls.get(id)?.querySelector('.pane-bar'),
      was = bar?.getBoundingClientRect().top;
    change();
    if (bar?.checkVisibility()) ui.deck.scrollTop += bar.getBoundingClientRect().top - was;
    again();
  }
  /** What was opened near the bottom of the screen comes up, as far as it needs and its bar stays in sight. */
  function show(id) {
    const row = (n) => Number(n.style.gridRow) || 0,
      node = paneEls.get(id),
      after = [...ui.deck.children]
        .filter((n) => row(n) > row(node) && !n.matches('.tucked, .viewed, .front-strip')) // those last two are the stack's own front
        .sort((a, b) => row(a) - row(b))[0],
      box = ui.deck.getBoundingClientRect(),
      top = node.getBoundingClientRect().top - box.top,
      end = after ? after.getBoundingClientRect().top - box.bottom : Infinity;
    const by = Math.min(end, top - 8);
    if (by > 0) ui.deck.scrollBy({ top: by, behavior: desk.still() ? 'auto' : 'smooth' });
  }
  /** Open a card and bring it into view: one they go to by a link, a search or a name, or one they have just made. */
  function goTo(id, smooth = false) {
    const p = paneById(id);
    if (listed() && desk.isFolded(p)) desk.collapse([id], false);
    const node = paneEls.get(id);
    if (!node) return;
    if (!listed())
      return node.scrollIntoView({ block: 'center', behavior: smooth && !desk.still() ? 'smooth' : 'auto' });
    // Its top goes under the board's name, with where its cords come from. A long way is no slide.
    const by = node.getBoundingClientRect().top - ui.deck.getBoundingClientRect().top - 32,
      far = Math.abs(by) > 3 * ui.deck.clientHeight;
    ui.deck.scrollBy({ top: by, behavior: smooth && !far && !desk.still() ? 'smooth' : 'auto' });
  }

  // ---------- the row above the cards: find one, open all, fold all ----------
  const onBoard = () => desk.seen().panes.filter((p) => p.id !== OUT && !coverOf(desk.seen(), p)),
    isOpen = (p) => p.open || !desk.isFolded(p);
  function all() {
    const some = onBoard(),
      to = !some.some(isOpen);
    desk.sfx(to ? 'unfold' : 'fold');
    for (const { id } of some) {
      if (to) foldsHere[id] = false;
      else {
        delete foldsHere[id];
        delete foldsHere[`${id}/open`];
      }
    }
    desk.keepFolds();
    for (const p of board().layout.panes) if (paneEls.has(p.id)) desk.place(paneEls.get(p.id), p);
    desk.settleAll();
    desk.arrange();
    ui.deck.scrollTop = 0;
    again();
  }
  const field = el('input', {
      type: 'search',
      class: 'deck-find-field',
      enterkeyhint: 'search',
      autocomplete: 'off',
      oninput: () => results(),
      onkeydown: (e) => {
        if (e.key === 'Escape') clear();
        if (e.key === 'Enter' && !e.isComposing) found.querySelector('button')?.click();
      },
    }),
    fold = iconButton('unfold', 'Open all cards', all, { class: 'icon deck-all' }),
    found = el('ul', { class: 'deck-found', hidden: true }),
    head = el(
      'div',
      { class: 'deck-head', role: 'search', hidden: true },
      el('label', { class: 'deck-find' }, icon('search'), field),
      fold,
      found,
    );
  function clear() {
    field.value = '';
    results();
  }
  function go(id) {
    field.blur();
    clear();
    desk.showCard(id);
  }
  /** What's typed looks through every card, also those in stacks, which say so. */
  function results() {
    const typed = field.value.trim(),
      l = board().layout;
    ui.deck.classList.toggle('finding', !!typed);
    found.hidden = !typed;
    if (!typed) return found.replaceChildren();
    const cards = l.panes
      .filter((p) => p.id !== OUT)
      .map((p) => ({ key: p.id, name: desk.nameOn(p), about: '', p, stack: paneById(p.folder) }));
    const rows = find(cards, typed).map(({ p, name, stack }) =>
      el(
        'li',
        {},
        el(
          'button',
          { type: 'button', class: 'deck-hit', onclick: () => go(p.id) },
          el('span', { class: 'badge', style: { '--accent': desk.accentOf(p) } }, icon(desk.iconOf(p))),
          el('span', { class: 'name' }, name),
          stack ? el('span', { class: 'in' }, `in ${desk.nameOn(stack)}`) : null,
        ),
      ),
    );
    found.replaceChildren(...(rows.length ? rows : [el('li', { class: 'none' }, 'No card by that name here.')]));
  }
  let drawnFor = '';
  /** The rows of a stack whose cards are laid out stand in from the others, so it shows where they end. */
  function setIn() {
    const l = desk.seen();
    for (const p of l.panes)
      paneEls.get(p.id)?.style.setProperty('--deep', String(foldersAround(l, p).filter((f) => f.id !== OUT).length));
  }
  /** Draw it for how the board stands now. */
  function again() {
    const on = listed();
    ui.deck.classList.toggle('listed', on);
    head.hidden = !on;
    if (drawnFor !== at) {
      drawnFor = at;
      clear();
    }
    if (!on) return;
    setIn();
    if (head.parentNode !== ui.deck) ui.deck.prepend(head);
    const n = board().layout.panes.filter((p) => p.app !== 'folder' && p.id !== OUT).length,
      says = `Find in ${n} cards`,
      any = onBoard().some(isOpen),
      name = any ? 'Collapse all cards' : 'Open all cards';
    if (field.placeholder !== says) {
      field.placeholder = says;
      field.setAttribute('aria-label', says);
    }
    if (fold.getAttribute('aria-label') !== name) setIcon(fold, any ? 'fold' : 'unfold', name);
  }
  let wired = false;
  /** The whole row opens a card, and its bar folds it again. Its buttons do what they did. */
  function begin() {
    if (!wired)
      ui.deck.addEventListener('click', (e) => {
        const bar = e.target.closest('.pane-bar'),
          id = bar?.parentNode.dataset.id;
        if (!id || !listed() || e.defaultPrevented || desk.choosing() || e.target.closest('button, input, a')) return;
        if (bar.parentNode.matches('.filled, .viewed')) return;
        const p = desk.seen().panes.find((x) => x.id === id);
        if (p?.open) bar.querySelector('[data-act="folder"]')?.click();
        else {
          const opens = desk.isFolded(p);
          desk.collapse([id], !opens);
          if (opens) show(id);
        }
      });
    wired = true;
    again();
  }
  return { listed, startOf, startOpen, isLaidOut, steady, goTo, begin, again };
}
