// The icons and colours of cards and boards, the page's fade from one look to another, and choosing them and a board's AI. The rules are in dress.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { icon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { SHOWS } from '../cards/system-rules.js';
import { typeIcon, colourCss, colourHex, openDress } from '../cards/dress.js';
import { FILE_ICONS } from '../cards/file-icons.js';
import { SOURCES } from '../cards/source-rules.js';
import { asRun } from '../agents/board-ai.js';
import { isBoardCard } from './nest.js';
import { accentFor } from '../cards/kinds.js';
import { madeAccent, readable } from '../custom/looks.js';
import { get } from '../shared/parts.js';

export function makeDressing(desk) {
  const { el, board, missing, fill, iconButton, here } = desk;
  /** A card's own icon and colour (dress.js): what it was given, or else its artifact, or else its type. */
  const madeOf = (p) => (p.app === 'made' ? desk.S.made.find((m) => m.id === p.made) : null);
  /** The type of card from a package that an artifact is (packages.js), with the package it came with, or null. The newest package counts. */
  const typeOf = (made) => {
    for (const k of [...(desk.S.packages || [])].reverse()) {
      const t = k.types.find((x) => x.made === made);
      if (t) return { ...t, from: k };
    }
    return null;
  };
  /** Whether a card stands for an item from Invento, or could. */
  const takesItem = (p) => !!desk.S.items && !OPEN && !desk.S.home && p?.app === 'made' && !!typeOf(p.made)?.item;
  /** The board a board card is, or undefined when it was deleted. */
  const boardOf = (p) => (isBoardCard(p) ? desk.S.boards.find((b) => b.id === p.board) : undefined);
  const plainDress = (p) => {
    if (p.app === 'away') return plainDress({ app: p.was });
    if (isBoardCard(p)) {
      const l = boardOf(p)?.layout;
      return { icon: l?.icon || PLAIN_BOARD.icon, accent: l?.colour ? colourCss(l.colour) : PLAIN_BOARD.accent };
    }
    const m = madeOf(p);
    return {
      icon: m?.icon || (p.app === 'source' && SOURCES[p.from]?.icon) || typeIcon(p.app),
      accent: m?.colour
        ? colourCss(m.colour)
        : p.app === 'made' && desk.lookNow()
          ? `light-dark(${madeAccent(readable(desk.lookNow()).look).join(', ')})`
          : accentFor(p.app),
    };
  };
  const iconOf = (p) =>
    p.icon ||
    (p.app === 'system' && SHOWS[p.shows]?.icon) ||
    (p.app === 'file' && FILE_ICONS[p.file]) ||
    plainDress(p).icon;
  const accentOf = (p) => (p.colour ? colourCss(p.colour) : plainDress(p).accent);
  /** The open board's colour goes for its main buttons, here and in custom cards. */
  const boardColour = () => board()?.layout.colour;
  function showTheme() {
    const c = boardColour(),
      root = document.documentElement;
    if (c) root.style.setProperty('--theme', colourHex(c, desk.DARK.matches));
    else root.style.removeProperty('--theme');
    for (const p of board()?.layout.panes || []) if (p.app === 'made') desk.made.dress(p.id);
  }
  /** Change the colours of the whole page as one cross-fade, custom cards and drawings too: the browser fades from a picture of how it was to the live
   *  page (::view-transition in desk.css). Changes at once on a device that asks for less motion, and in a browser that can't. change may run a
   *  frame later, so it reads what's chosen by then. */
  function crossFade(change) {
    if (desk.STILL.matches || !document.startViewTransition) return change();
    const now = (desk.crossing = document.startViewTransition(change)),
      over = () => {
        if (desk.crossing === now) desk.crossing = null;
      };
    now.ready.catch(() => {}); // a newer fade, or a hidden page, ends it early: the change is made all the same
    now.finished.then(over, over);
  }
  /** During a fade the browser gives every press to <html>, whatever is there. So a press ends the fade, and its click goes to what's under it. */
  addEventListener(
    'pointerdown',
    (e) => {
      desk.caught = !!desk.crossing && e.target === document.documentElement;
      if (desk.caught) {
        e.stopImmediatePropagation();
        desk.crossing.skipTransition();
      }
    },
    true,
  );
  for (const type of ['mousedown', 'pointerup', 'mouseup'])
    addEventListener(
      type,
      (e) => {
        if (desk.caught && e.target === document.documentElement) e.stopImmediatePropagation();
      },
      true,
    );
  addEventListener(
    'click',
    (e) => {
      if (!desk.caught) return;
      desk.caught = false;
      if (e.target !== document.documentElement) return;
      e.stopImmediatePropagation();
      document.elementFromPoint(e.clientX, e.clientY)?.closest('button, a, [role], input, label')?.click();
    },
    true,
  );
  const PLAIN_BOARD = { icon: 'board', accent: 'light-dark(#6b6a62, #a5a398)' }; // its mark in a list stays grey: only a colour someone chose stands out there
  /** Choose who runs the AI on a board (compute.js). kind: 'words' or 'pictures', to begin with. p: the card it was asked from, whose AI is offered. */
  async function chooseAi(b, kind = '', p = null) {
    if (b && desk.heldBoard(b.id)) return;
    if (!b) return;
    if (desk.S.focused) desk.unfocus();
    if (!(await desk.settled())) return desk.flash('The board isn’t saved yet. Try again when you’re online.');
    const m = await get('cards/compute.js').catch(missing);
    m?.openCompute({
      el,
      fill,
      iconButton,
      icon,
      board: b,
      kind,
      from: p && asRun(p, b.ai),
      titleOf: desk.titleOf,
      restore: document.activeElement,
      addKey: desk.apiKeys,
      saved: (board) => {
        desk.absorb(b, board);
        desk.ai.here?.refresh();
      },
    });
  }
  /** Choose it for all boards at once, from Settings. */
  async function chooseAiEverywhere(restore) {
    if (!(await desk.settled())) return desk.flash('A board isn’t saved yet. Try again when you’re online.');
    const m = await get('cards/compute.js').catch(missing);
    m?.openCompute({
      el,
      fill,
      iconButton,
      icon,
      board: here(),
      boards: desk.S.boards.map(({ id, name, version, layout, ai }) => ({ id, name, version, layout, ai })),
      titleOf: desk.titleOf,
      restore,
      addKey: desk.apiKeys,
      saved: (all) => {
        for (const theirs of all) {
          const b = desk.S.boards.find((x) => x.id === theirs.id);
          if (b && b.version !== theirs.version) desk.absorb(b, theirs);
        }
        desk.ai.here?.refresh();
      },
    });
  }
  /** Choose a board's icon and colour. */
  function dressBoard(id, from = null) {
    if (desk.heldBoard(id)) return;
    if (id !== here().id) desk.switchBoard(id);
    const mine = desk.S.boards.find((x) => x.id === id),
      tab = () =>
        from ||
        (desk.stage?.inside ? desk.ui.trail.querySelector('b') : desk.ui.tabs.querySelector('[aria-current="page"]'));
    openDress({
      el,
      iconButton,
      title: mine.name,
      about: 'The colour is for this board’s main buttons.',
      beside: tab(),
      now: mine.layout,
      plain: { ...PLAIN_BOARD, accent: colourCss('orange') },
      without: 'orange',
      restore: tab,
      set: (change) => {
        const b = desk.S.boards.find((x) => x.id === id);
        if (!b) return;
        b.layout = { ...b.layout }; // a new one, so that what's on the page isn't taken for newer
        for (const k of Object.keys(change))
          if (change[k]) b.layout[k] = change[k];
          else delete b.layout[k];
        desk.touch(b);
        const show = () => {
          desk.renderTabs();
          showTheme();
          desk.showCards(b);
        };
        if ('colour' in change) crossFade(show);
        else show();
      },
    });
  }
  return {
    madeOf,
    typeOf,
    takesItem,
    boardOf,
    plainDress,
    iconOf,
    accentOf,
    boardColour,
    showTheme,
    crossFade,
    PLAIN_BOARD,
    chooseAi,
    chooseAiEverywhere,
    dressBoard,
  };
}
