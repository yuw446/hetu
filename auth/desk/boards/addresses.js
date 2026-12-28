// Addresses that open something on the desk: a board, a card, a window. What such an address may say is in links.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { OPEN } from '../shared/api.js';
import { grows } from './growing.js';
import { isRingOpen } from './ring.js';
import { makeBoardMenu } from './board-menu.js';
import { makeNewTab } from './newtab.js';
import { PAGES, boardLink, cardLink, openLinkedCode, openLinkedNote, readLink, steady } from '../shared/links.js';
import { contextMenus, openMenu } from '../shared/menu.js';
import { madeTextMenu, textMenu } from '../shared/textmenu.js';
import { WORDS } from './fixed.js';

export function makeAddresses(desk) {
  const {
    labelFor,
    PHONE,
    S,
    board,
    its,
    behind,
    endBehind,
    here,
    ui,
    styleBoard,
    groupsNow,
    groupChoices,
    groupMenu,
    confirmDelete,
    openClosed,
    openAccess,
    placeMade,
    settings,
    apiKeys,
    openFinder,
    visits,
    pinNote,
    flash,
    inView,
    helpers,
    openPart,
    isFixed,
    fixed,
    paneById,
    usage,
    whoDesk,
    trust,
    made,
    cordItemsOf,
    tagMenu,
    cordAt,
    portMenu,
    farMenu,
    editCode,
    menuIcon,
    menuSize,
    selected,
    paneMenu,
  } = desk;
  // ---------- addresses that open something (links.js) ----------
  let byLink = false;
  /** Whether a board is being opened by an address, which isn't their opening it (didIt). */
  const openedByLink = () => byLink;
  const goByLink = (b, card) => {
    byLink = true;
    try {
      whoDesk.go(b, card);
    } finally {
      byLink = false;
    }
  };
  /** To the card just added from a link, if it landed out of view. */
  const toNew = () => {
    const p = board().layout.panes.at(-1);
    if (p && !inView(p)) goByLink(board().id, p.id);
  };
  /** The same for someone who isn't signed in: a pack to play goes on their board, and the rest waits for the sign-in. */
  async function unsigned(to) {
    if (!to) return;
    const no = to.play
      ? await desk.openOurs(to.play)
      : to.pack
        ? 'Sign in to look at this pack.'
        : 'Sign in to open this link.';
    if (no) flash(no);
  }
  /** Do what an address of this Hetu asks for, as readLink says it: it shows and fills in, and nothing else. Answers whether it was one of those. */
  function follow(to) {
    if (!to) return false;
    steady();
    const restore = ui.menuButton,
      blocked = () => (isFixed(here().id) ? 'Play mode keeps this board as it is. Turn it off, then add it.' : '');
    if (to.wrong) flash('Hetu can’t read that link.');
    else if (to.card) {
      const b = whoDesk.boardOf(to.card);
      if (!b) flash('That card isn’t on your boards.');
      else {
        goByLink(b, to.card);
        if (to.open && S.makes && paneById(to.card)?.app === 'made') editCode(to.card);
      }
    } else if (to.board) {
      if (its(to.board)) goByLink(to.board);
      else flash('That board isn’t on your desk.');
    } else if (to.settings === 'keys') {
      if (S.keys) apiKeys();
      else flash('API keys aren’t set up for you here.');
    } else if (to.settings) settings({ at: PAGES[to.settings], linked: true });
    else if (to.pack || to.play)
      openPart('shelf/packs.js', (m) => m.openPack(desk, { pack: to.pack || to.play, release: to.release }));
    else if (to.find) openFinder(null, restore, null, to.find);
    else if (to.note) {
      if (!S.notes) flash('Notes aren’t set up for you here.');
      else
        openLinkedNote(helpers, to.note, {
          restore,
          add: async (note) => {
            if (blocked()) return blocked();
            if (!(await grows())) return 'This board is full, so nothing was added.';
            const r = await openPart('notes/notes.js', (m) => m.makeNote({ ...note, linked: true }));
            if (!r) return 'That didn’t arrive. Try again in a moment.';
            if (!r.id) return r.error;
            pinNote(r.id);
            toNew();
            return '';
          },
        });
    } else if (to.code) {
      if (!S.owner || !S.keys || S.home) flash('Custom cards are for whoever this Hetu belongs to.');
      else
        openLinkedCode(helpers, to.code, {
          restore,
          known: (code) => made.linked(code),
          add: async ({ code, name }) => {
            if (blocked()) return blocked();
            if (!(await grows())) return 'This board is full, so nothing was added.';
            const r = await made.linked(code, name);
            if (!r.ok || !r.made) return r.error || 'That didn’t work. Try again in a moment.';
            placeMade(r.made);
            toNew();
            return '';
          },
        });
    }
    return true;
  }
  // Pressed in Hetu itself, as in a note, such an address goes there in this page. With ⌘, Ctrl or Shift it's a link like any other.
  document.addEventListener('click', (e) => {
    const a =
      !e.defaultPrevented &&
      !e.button &&
      !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) &&
      !OPEN &&
      e.target.closest?.('a[href]');
    if (a && !a.hasAttribute('download') && follow(readLink(a.href, location.origin))) e.preventDefault();
  });
  /** Copy the address of a board or a card. A copy of Hetu on a computer has an address that works only there. */
  const linkItem = (label, address) =>
    OPEN || S.home
      ? null
      : {
          label,
          icon: 'link',
          onSelect: async () => {
            try {
              await navigator.clipboard.writeText(address);
              flash('Link copied.');
            } catch {
              flash('The browser didn’t let Hetu copy.');
            }
          },
        };
  const cardLinkItem = (p) => linkItem('Copy its link', cardLink(p.id, location.origin)),
    boardLinkItem = (b) => linkItem('Copy the board’s link', boardLink(b.id, location.origin)),
    newTabItem = makeNewTab({ S, can: () => !OPEN && !S.home, behind, endBehind, flash });

  /** The menu of a text field (textmenu.js), with the menu of the card it's in. */
  const fieldCard = (field) => {
    const node = field.closest('.pane'),
      p = node && paneById(node.dataset.id);
    return p ? () => paneMenu(p) : null;
  };
  const fieldMenu = (field) =>
    textMenu(field, {
      said: flash,
      card: fieldCard,
      fixed: (f) => {
        const node = f.closest('.pane');
        return !!node && fixed(node.dataset.id) && f.matches(WORDS);
      },
    });
  function madeField(id, m, { frame, tell, x, y, closed }) {
    const p = paneById(id),
      { title, items, restore } = madeTextMenu(m, { frame, tell, said: flash, card: p ? () => paneMenu(p) : null });
    openMenu(x, y, items, {
      title,
      icon: menuIcon,
      size: menuSize(),
      restore,
      asked: true,
      closed,
      into: frame.closest('dialog[open]') || document.body,
    });
  }
  /** The 洛书 board has its name on no tab, except on a phone. */
  const canName = (b) => PHONE.matches || b.id !== styleBoard()?.id;
  /** Delete a board, or close one that came with Hetu, which Settings brings back. */
  const goItem = (b, first = () => {}) =>
    S.ours?.[b.id]
      ? { fix: true, label: 'Close board', icon: 'archive', disabled: S.offline, onSelect: () => confirmDelete(b.id) }
      : {
          fix: true,
          label: 'Delete board…',
          icon: 'trash',
          danger: true,
          onSelect: () => {
            first();
            confirmDelete(b.id);
          },
        };
  /** The way to the cards closed on the open board. */
  const accessItem = (from) => (OPEN ? null : { label: 'Access…', icon: 'shield', onSelect: () => openAccess(from) });
  const closedItem = (from) =>
    OPEN || S.home
      ? null
      : { label: 'Closed cards…', icon: 'archive', disabled: S.offline, onSelect: () => openClosed(from) };
  const { boardMenu, boardSettings } = makeBoardMenu(desk, {
    accessItem,
    boardLinkItem,
    canName,
    closedItem,
    goItem,
    newTabItem,
  });

  // An app in a pane is another page, so a press on the desk or on another pane never reaches it: tell every pane,
  // so a right-click menu left open in one closes (menu.js listens for this from the page that frames it).
  document.addEventListener(
    'pointerdown',
    () => {
      for (const f of document.querySelectorAll('iframe:not(.made-frame iframe)')) {
        try {
          f.contentWindow?.postMessage({ type: 'fran-menu-close' }, new URL(f.src).origin);
        } catch {} // a frame not loaded yet
      }
    },
    true,
  );
  const menuFor = (target) => {
    if (!target.closest || isRingOpen() || desk.tabs.carrying()) return null;
    const shape = !desk.beside?.on() && desk.far?.at(target);
    if (shape) {
      // One of several that are chosen: the menu for them all, as near by.
      const p = selected.size > 1 && shape.ids.every((id) => selected.has(id)) && paneById(shape.ids[0]);
      return p ? { title: `${selected.size} cards`, items: paneMenu(p) } : farMenu(shape);
    }
    const cord = cordAt(target);
    if (cord) return { title: cord.wireless ? 'Wireless cord' : 'Cord', items: PHONE.matches ? [] : cordItemsOf(cord) };
    const tag = target.closest('.air');
    if (tag) return tagMenu(tag);
    const port = target.closest('.port');
    if (port) return portMenu(port);
    const bar = target.closest('.pane-bar');
    if (bar) {
      const p = board()?.layout.panes.find((x) => x.id === bar.closest('.pane')?.dataset.id);
      return p ? { title: labelFor(p.app), items: paneMenu(p) } : null;
    }
    const out = target.closest('[data-out]');
    if (out) return desk.readouts.menu(out);
    const pinned = target.closest('[data-pin]');
    if (pinned) return desk.pins.menu(pinned);
    if (ui.trusted.contains(target)) return desk.pins?.ownMenu('trust', () => trust.toggle(true)) || null;
    if (ui.spent.contains(target)) return desk.pins?.ownMenu('tokens', () => usage.toggle(true)) || null;
    const arrows = target.closest('.goes');
    if (arrows) return visits.menu(target.closest('button') === ui.goOn ? 1 : -1);
    const group = target.closest('.tabs [data-group]');
    if (group) {
      const g = groupsNow().find((x) => x.id === group.dataset.group);
      return g && !S.home ? { title: g.name, items: groupMenu(g) } : null;
    }
    const tab = target.closest(
      '.tabs :is([data-board], [data-top]), .bar-system, .foot-row[data-board], .bar-few [data-board], .beside [data-board]',
    );
    if (tab) {
      const b = its(tab.dataset.board || tab.dataset.top),
        ids = desk.tabs.chosen();
      if (b && ids.length > 1 && ids.includes(b.id) && tab.closest('.tabs'))
        return { title: `${ids.length} boards`, items: groupChoices(ids) };
      return b ? { title: b.name, items: boardMenu(b) } : null;
    }
    if (target.closest(OPEN ? '.stage' : '.stage, .deck') && !target.closest('.pane') && !S.focused && board())
      return { title: here().name, items: boardMenu(here(), { here: true }) };
    return null;
  };
  // The boards' tabs stay as they are when the board is zoomed, and so do their menus.
  contextMenus(
    document,
    (target) => {
      const m = menuFor(target);
      return m && !target.closest('.tabs, .bar-system, .foot-row, .bar-few, .goes') ? { ...m, size: menuSize() } : m;
    },
    {
      icon: menuIcon,
      text: (field) => {
        const m = fieldMenu(field);
        return m && field.closest('.pane') ? { ...m, size: menuSize() } : m;
      },
    },
  );

  return { openedByLink, follow, unsigned, cardLinkItem, madeField, boardSettings, menuFor };
}
