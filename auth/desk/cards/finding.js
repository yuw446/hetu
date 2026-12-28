// The quick menu on the empty board, finding a card or a board by its name, a card in the middle of a cord, and taking back a close.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { screenToWorld } from '../boards/camera.js';
import { portsOf, refusal, plugged, sameCord, between } from '../cords/patch.js';
import { grows } from '../boards/growing.js';
import { GRID } from '../boards/space.js';
import { parentOf, roomsOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { typeIcon, colourCss } from './dress.js';
import { openRing, withMore, MOST } from '../boards/ring.js';
import { openSearch, inOrder } from '../boards/search.js';
import { usesOf } from '../boards/nest.js';
import { get } from '../shared/parts.js';

/** When a board last changed: the time today, and the day before that. */
const dayOf = (ms) => {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export function makeFinding(desk) {
  const {
    accentFor,
    PLAIN_BOARD,
    badge,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    board,
    touch,
    ui,
    groupsNow,
    switchBoard,
    toggleMenu,
    pasteArtifact,
    kinds,
    togglePanel,
    takeStep,
    roomFor,
    flash,
    flowSoon,
    shift,
    ontoBoard,
    comeNear,
    cameraMoved,
    isNewest,
    inView,
    openPart,
    held,
    paneById,
    cordInto,
  } = desk;
  // ---------- the quick menu: a double-click on the empty board (ring.js) ----------
  /** What's in it until they choose, in this order: the first MOST of these that they can make. */
  const USUAL = ['note', 'ai', 'camera', 'mic', 'slider', 'button', 'filter', 'capture', 'media', 'wave', 'mouse'];
  const pickKinds = (keys, all) =>
    keys
      .map((key) => all.find((k) => k.key === key))
      .filter(Boolean)
      .slice(0, MOST);
  function quickKinds(all = kinds()) {
    const mine = pickKinds(S.settings.quick || [], all);
    return mine.length ? mine : pickKinds(USUAL, all);
  }
  /** Open it. x, y: where on the page. finger: the pointer still down from the second tap. free: opened by key with the pointer elsewhere, so a card goes to a free place. */
  function openQuick(x, y, { finger = null, byKey = false, free = false } = {}) {
    if (held()) return;
    if (desk.beside?.on()) return;
    if (desk.far.on()) return comeNear(x, y); // a new card would be only a shape
    const r = ui.stage.getBoundingClientRect(),
      at = free ? null : screenToWorld(x - r.left, y - r.top, board().layout.camera);
    togglePanel(false);
    toggleMenu(false);
    openRing({
      el,
      icon,
      spot: { x, y },
      box: r,
      finger,
      byKey,
      items: withMore(
        quickKinds().map((k) => ({ name: k.name, icon: k.icon, accent: k.accent, choose: () => create(k, at) })),
        { name: 'More', icon: 'more', accent: 'var(--fg)', choose: () => togglePanel(true, at) },
      ),
    });
  }
  /** Where a card made from the keyboard goes: under the mouse when that's over an empty spot, or else null, for a free place. */
  function mouseSpot() {
    const on = document.elementFromPoint(desk.pointer.x, desk.pointer.y);
    return desk.pointer.type === 'mouse' && on?.closest('.stage') && !on.closest('.pane, .cord, .hero')
      ? desk.pointer
      : null;
  }
  const toBoard = ({ x, y }) => {
    const r = ui.stage.getBoundingClientRect();
    return screenToWorld(x - r.left, y - r.top, board().layout.camera);
  };
  /** The kinds of card made last, by key, kept on this device: the quick search lists them first. */
  const LATELY = OPEN ? 'hetu-open:lately' : 'hetu-desk:lately';
  const lately = () => {
    try {
      const l = JSON.parse(localStorage.getItem(LATELY));
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  };
  /** Make a card of one of the kinds(), in view, with a way to take it back. */
  async function create(k, at) {
    if (held() || !(await grows())) return null;
    const all = [await k.make(at)].flat().filter(Boolean),
      p = all[0];
    try {
      localStorage.setItem(LATELY, JSON.stringify([k.key, ...lately().filter((x) => x !== k.key)].slice(0, 4)));
    } catch {}
    if (!p || !paneById(p.id)) return null;
    if (!PHONE.matches) {
      bringIn(roomFor(all));
      offerUndo(all, k.name);
    }
    return p;
  }
  /** Move the board just enough to show a card that landed outside the window. */
  function bringIn(p) {
    if (inView(p)) return;
    const cam = board().layout.camera,
      r = ui.stage.getBoundingClientRect();
    const by = (from, size, room) =>
      size + 2 * GRID > room || from < GRID ? GRID - from : Math.min(0, room - GRID - size - from);
    cam.x += by(p.x * cam.scale + cam.x, p.w * cam.scale, r.width);
    cam.y += by(p.y * cam.scale + cam.y, p.h * cam.scale, r.height);
    cameraMoved();
  }
  /** The quick search (search.js), over the same cards as the + panel. cord: only the cards that fit in the middle of this one, where
   *  the chosen one goes. Or { title, fits(kind), make(kind, create) }, for cards that go somewhere else (cords/another.js). */
  function openFinder(at, restore, cord = null, words = '') {
    if (held()) return;
    ontoBoard();
    const way = !cord || cord.fits ? cord : inBetween(cord),
      all = kinds().filter((k) => !way || way.fits(k)),
      make = (k) => (way ? way.make(k, create) : create(k, at)),
      semantic = all.find((k) => k.key === 'ai');
    if (S.keys && S.makes && !way)
      all.push({
        key: 'paste',
        name: 'Paste an artifact',
        about: 'From Claude or ChatGPT',
        icon: typeIcon('made'),
        accent: accentFor('made'),
        make: (spot) => {
          pasteArtifact(spot);
        },
      });
    openSearch({
      el,
      fill,
      icon,
      badge,
      restore,
      words,
      ...(way ? { title: way.title } : {}),
      cards: inOrder(
        all,
        lately(),
        quickKinds(all).map((k) => k.key),
      ),
      choose: make,
      meaning: () =>
        get('boards/meaning.js')
          .then((m) => m.load('/desk/meaning/1'))
          .catch(() => null),
      ask: semantic
        ? {
            icon: semantic.icon,
            accent: semantic.accent,
            choose: async (words) => {
              const p = await make(semantic);
              if (p) desk.ai.write(p.id, words);
            },
          }
        : null,
    });
  }
  /** Find a board by its name, among all of them, also those with no tab. */
  function openBoardFinder(restore) {
    if (document.querySelector('dialog[open]')) return;
    const groups = groupsNow(),
      cards = S.boards.map((b) => ({
        key: `board:${b.id}`,
        id: b.id,
        name: b.name,
        icon: b.layout.icon || PLAIN_BOARD.icon,
        accent: b.layout.colour ? colourCss(b.layout.colour) : PLAIN_BOARD.accent,
        when: b.id === S.current ? 'Open now' : dayOf(b.updatedAt),
        about:
          groups.find((g) => g.boards.includes(b.id))?.name ||
          (b.layout.inside && usesOf(S.boards, b.id).length ? 'Inside another board' : ''),
      }));
    openSearch({
      el,
      fill,
      icon,
      badge,
      restore,
      cards,
      title: 'Find a board',
      lists: 'Boards',
      none: 'No board has that name.',
      choose: (k) => {
        desk.tabs.shut();
        if (S.boards.some((b) => b.id === k.id)) switchBoard(k.id);
        else flash('That board was deleted meanwhile.');
        desk.tabs.showOpen();
      },
    });
  }
  // ---------- a card in the middle of a cord ----------
  /** The two cords that would take this one's place with that card in the middle, or null when it doesn't fit there. */
  function splitBy(cord, pane) {
    const { layout } = board(),
      two = between(layout, cord, pane);
    return two && !desk.outOfReach({ panes: [pane] }, two[0]) ? two : null;
  }
  const inBetween = (cord) => ({
    title: 'Find a card to put in between',
    fits: (k) => fitsIn(cord, k),
    make: (k) => createBetween(k, cord),
  });
  const fitsIn = (cord, k) => !!k.pane && !!splitBy(cord, { ...k.pane, id: 'new' });
  /** The spot halfway between a cord's two ends, for landing(): free is the room taken round it. Inside an open folder that has both ends, that's not the folder's frame. */
  function halfway(cord) {
    const l = board().layout,
      a = desk.portPoint(cord.from, 'out', cord.out),
      b = desk.portPoint(cord.to, 'in', cord.in);
    if (!a || !b) return null;
    const round = new Set();
    for (let f = sharedFolder(cord); f; f = parentOf(l, f)) round.add(f.id);
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      under: desk.underFeeder(cord),
      free: roomsOf({ ...l, panes: l.panes.filter((p) => !round.has(p.id)) }),
    };
  }
  /** The open folder both of a cord's cards are in, or null. */
  function sharedFolder(cord) {
    const l = board().layout,
      f = parentOf(l, paneById(cord.from));
    return f?.open && parentOf(l, paneById(cord.to)) === f ? f : null;
  }
  /** Make a card and plug it into the middle of a cord, in the cord's place. Taking the card back brings the cord back. */
  async function createBetween(k, cord) {
    if (held()) return null;
    const at = halfway(cord),
      p = await create(k, at);
    if (!p) return null;
    // Making it may have taken a while: the cord can be gone by now, or the card be another version.
    const b = board(),
      had = desk.cordsNow(),
      was = b.layout.cables.find((c) => sameCord(c, cord)),
      two = was && splitBy(was, p);
    if (!two) {
      flash('That cord changed meanwhile, so the new card isn’t plugged in.');
      return p;
    }
    b.layout.cables = [...b.layout.cables.filter((c) => c !== was), ...two];
    desk.undoCord = was;
    desk.steps.join();
    const f = sharedFolder(was);
    if (f) shift([p.id], f.id);
    if (desk.tooTight(at, p.h) && p.x === at.under.x && p.y === at.under.y) desk.makeWay(p.id, { first: true });
    desk.showOnce(had);
    touch(b);
    desk.drawCords();
    desk.video.refresh();
    flowSoon();
    if (paneById(was.from).app === 'ais') desk.aisOut(two[0]);
    return p;
  }
  /** A card made by a touch is as quick to take back: with this button, or Ctrl or ⌘ and Z, until it's used or some seconds pass. */
  function offerUndo(all, name, { pieces = null, says = `${name} added` } = {}) {
    desk.undoIds = all.map((p) => p.id);
    desk.undoCord = null;
    desk.undoPieces = pieces;
    fill(
      ui.undo,
      el('span', { role: 'status' }, says),
      iconButton('undo', 'Take it off again (Ctrl or ⌘ and Z)', undoCard),
    );
    ui.undo.hidden = false;
    clearTimeout(desk.undoTimer);
    desk.undoTimer = setTimeout(endUndo, 8000);
  }
  function endUndo() {
    delete ui.undo?.dataset.fixed;
    clearTimeout(desk.undoTimer);
    desk.undoIds = [];
    desk.undoCord = null;
    desk.undoPieces = null;
    if (ui.undo) ui.undo.hidden = true;
  }
  function undoCard() {
    const all = desk.undoIds.map(paneById).filter(Boolean),
      cord = desk.undoCord,
      pieces =
        desk.undoPieces ||
        all.flatMap((p) => [['note', 'file', 'sample'].includes(p.app) && p.piece, p.opened?.piece].filter(Boolean)); // opened: a file it's open with
    endUndo();
    if (isNewest(all)) return takeStep(false, pieces, true);
    for (const p of all) if (paneById(p.id)) desk.removePane(p.id); // a folder goes with the last card in it
    for (const id of pieces) openPart('notes/notes.js', (m) => m.binNote(id)); // it was made with the card, and is still as empty
    const b = board();
    // Not over what was plugged into its inlet since, where only one goes.
    if (
      !cord ||
      refusal(b.layout, cord) ||
      (portsOf(paneById(cord.to)).in.find((x) => x.name === cord.in).single && cordInto(cord.to, cord.in))
    )
      return;
    const was = desk.cordsNow();
    b.layout.cables = plugged(b.layout, cord);
    desk.showOnce(was);
    touch(b);
    desk.drawCords();
    desk.video.refresh();
    flowSoon();
  }

  return {
    USUAL,
    pickKinds,
    quickKinds,
    openQuick,
    mouseSpot,
    toBoard,
    create,
    bringIn,
    openFinder,
    openBoardFinder,
    fitsIn,
    offerUndo,
    endUndo,
    undoCard,
  };
}
