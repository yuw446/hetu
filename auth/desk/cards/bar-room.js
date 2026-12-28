// A card's bar gives its name room first. The buttons that don't fit beside it fold behind one "…", in a list with their names, and are pressed from there.
// They fold in one order on every card, by its width and its name alone, so nothing comes or goes under the pointer. The phone's bar has its own few buttons (phone.css).
import { holdOf } from './hold.js';

/** What folds, the least used first. What isn't here stays: closing it, and what says how the card is (locked, frozen, running). */
export const ORDER = [
  'undo',
  'redo',
  'howto',
  'dev',
  'open-tab',
  'code',
  'item',
  'reload',
  'past',
  'folder',
  'drawn-on',
  'focus',
  'fold',
  'talk',
];
/** The most of a bar that a long name takes from the buttons. */
export const SHARE = 0.5;

/** Which buttons fold. buttons: [{ act, w, stays }], those that show. room: what's left for them beside the name. more: how wide "…" is. Never one alone, which would win nothing. */
export function foldsOf(buttons, room, more) {
  let left = buttons.reduce((sum, b) => sum + b.w, 0);
  if (left <= room) return [];
  left += more;
  const can = buttons.filter((b) => !b.stays && ORDER.includes(b.act)),
    out = [];
  can.sort((a, b) => ORDER.indexOf(a.act) - ORDER.indexOf(b.act));
  for (const b of can) {
    if (left <= room && out.length > 1) break;
    out.push(b.act);
    left -= b.w;
  }
  return out.length > 1 ? out : [];
}

/** A chat with something in it stays, and so does a switch that's on: a passed card's. */
const stays = (b) => b.matches('.some, [aria-pressed="true"]');
const FOLDED = ':scope > [data-folded]';

/** desk: { iconButton, PHONE, menuIcon, menuSize }, the last two read when they're needed. openMenu: menu.js's, which only a page can load. */
export function makeBarRoom(desk, openMenu) {
  const { iconButton, PHONE } = desk;
  const waiting = new Set();
  let frame = 0;
  /** Their marks go off, all are measured, and then they're put on: so the page is laid out twice at most, however many bars there are. */
  function fit(bars) {
    const all = [...bars]
      .map((bar) => ({ bar, tools: bar.querySelector(':scope > .tools'), name: bar.querySelector(':scope > .title') }))
      .filter((x) => x.bar.isConnected && x.tools && x.name && !x.name.querySelector('.card-name-field')); // not while it's renamed
    for (const { tools } of all) {
      for (const b of tools.querySelectorAll(FOLDED)) delete b.dataset.folded;
      if (!tools.querySelector(':scope > [data-act="folded"]')) tools.prepend(foldedButton());
      tools.dataset.folds = ''; // "…" shows, to be measured
    }
    const found = PHONE.matches ? [] : all.map(measure);
    all.forEach(({ tools }, i) => {
      const acts = found[i] || [];
      for (const b of tools.children) if (acts.includes(b.dataset.act)) b.dataset.folded = '';
      if (!acts.length) delete tools.dataset.folds;
    });
  }
  /** How much wider a bar will be than it is, on a card that glides to another size. */
  const toCome = (bar) => {
    const pane = bar.parentNode;
    return pane.matches('.settling') ? (parseFloat(pane.style.width) || pane.offsetWidth) - pane.offsetWidth : 0;
  };
  const fitted = new WeakMap(); // a bar → the width it was fitted for
  function measure({ bar, tools, name }) {
    const width = bar.clientWidth && bar.clientWidth + toCome(bar);
    fitted.set(bar, width);
    if (!width) return [];
    const s = getComputedStyle(bar),
      gap = parseFloat(s.columnGap) || 0,
      beside = [...bar.children].filter((n) => n !== tools && n !== name && n.offsetWidth && !n.matches('.host')),
      host = bar.querySelector(':scope > .host');
    const taken =
      parseFloat(s.paddingLeft) +
      parseFloat(s.paddingRight) +
      beside.reduce((sum, n) => sum + n.offsetWidth + gap, gap) +
      (host && getComputedStyle(host).display !== 'none' ? gap : 0);
    const more = tools.querySelector(':scope > [data-act="folded"]')?.offsetWidth || 0,
      buttons = [...tools.children]
        .filter((b) => b.dataset.act !== 'folded' && b.offsetWidth)
        .map((b) => ({ act: b.dataset.act, w: b.offsetWidth, stays: stays(b) }));
    // One more than it says: sizes come rounded, and a name that lacks half a pixel ends in "…".
    return more ? foldsOf(buttons, width - taken - Math.min(name.scrollWidth + 1, width * SHARE), more) : [];
  }
  const soon = (bar) => {
    waiting.add(bar);
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const bars = [...waiting];
      waiting.clear();
      fit(bars);
    });
  };
  // A new bar, or one with another width, is fitted before it's painted. Folding never changes a bar's own size, so this can't go round. One that glides to
  // another width is fitted for that one at the start, and not again in every frame on the way.
  // The board's zoom makes its lines wider, and so the bar lower: with its width as it was, nothing folds.
  const there = (bar) => Math.abs(bar.clientWidth + toCome(bar) - fitted.get(bar)) < (toCome(bar) ? 1 : 0.5),
    sizes = new ResizeObserver((all) => fit(new Set(all.map((x) => x.target).filter((bar) => !there(bar))))),
    changes = new MutationObserver((all) => {
      for (const { target, type, attributeName, oldValue } of all) {
        if (type === 'attributes' && target.getAttribute(attributeName) === oldValue) continue; // set to what it was
        const bar = (target.nodeType === 1 ? target : target.parentElement)?.closest('.pane-bar');
        if (bar) soon(bar);
      }
    });
  /** Keep this card's bar fitted, from now on. */
  function watch(node) {
    const bar = node.querySelector(':scope > .pane-bar');
    sizes.observe(bar);
    changes.observe(bar, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['hidden', 'class', 'aria-pressed'],
    });
  }
  document.fonts?.ready.then(() => document.querySelectorAll('.pane[data-id] > .pane-bar').forEach(soon));
  /** "…" on a card's bar. It's in the card's colour while something it holds is open (card.css), and the list says which. */
  const foldedButton = () =>
    iconButton(
      'more',
      'More buttons',
      (e) => {
        const more = e.currentTarget,
          at = more.getBoundingClientRect(),
          bar = more.closest('.pane-bar');
        openMenu(
          at.left,
          at.bottom + 4,
          [...more.parentNode.querySelectorAll(FOLDED)].flatMap((b) => {
            const open = b.getAttribute('aria-expanded'),
              held = holdOf(b);
            const row = {
              label: b.getAttribute('aria-label'),
              icon: b.dataset.icon || 'open',
              disabled: b.disabled,
              checked: open === null ? undefined : open === 'true',
              key: open === 'true' ? 'Open' : null,
              onSelect: () => b.click(),
            };
            return held?.label ? [row, { label: held.label, icon: b.dataset.icon, onSelect: held.go }] : row;
          }),
          {
            title: bar.querySelector('.title').textContent,
            icon: desk.menuIcon,
            size: desk.menuSize(),
            restore: more,
          },
        );
      },
      { class: 'icon icon-folded', 'data-act': 'folded', 'aria-haspopup': 'menu' },
    );
  /** What a card shows changed, with its width as it was: collapsed, or open again. */
  const again = (node) => soon(node.querySelector(':scope > .pane-bar'));
  return { watch, again };
}
