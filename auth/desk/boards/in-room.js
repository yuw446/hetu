// What Hetu Room (client-room) asks the desk for, when this page is the hidden one behind it: its boards, a card's menu, a new card, undo and redo.
// The room draws all of it itself, so it gets plain words, colours and icons' lines, and answers by naming what was chosen. It has nothing more here
// than what a press on the desk does: the same functions, with the same questions before anything that asks.
import { ICONS } from '../shared/icons.js';

const MOST = 80, // cards drawn on a board's small map
  NOT_HERE = new Set(['Fill the window', 'Back to the board']); // the window here is as large as the board: in the room you hold a card instead

/** An icon's lines, or '' for one that's drawn another way. */
const lines = (name) => (typeof ICONS[name] === 'string' ? ICONS[name] : '');

/** A menu's items in plain words. at: the way to each one, as its place in every list from the first. */
export function inWords(items, at = []) {
  return items.flatMap((it, i) => {
    if (!it || NOT_HERE.has(it.label)) return [];
    if (it === 'sep') return ['sep'];
    if (it.hint) return [{ hint: true, label: String(it.label) }];
    const way = [...at, i];
    if (it.row)
      return [
        {
          label: String(it.label),
          row: it.row.map((b, j) => ({ label: String(b.title || b.label), on: !!b.on, way: [...way, j] })),
        },
      ];
    return [
      {
        way,
        label: String(it.label),
        icon: lines(it.icon),
        more: !!it.items,
        danger: !!it.danger,
        off: !!it.disabled,
        ...(it.checked === undefined ? {} : { checked: !!it.checked }),
      },
    ];
  });
}
/** The item at the end of a way, and the lists on it. */
export function itemAt(items, way) {
  let list = items,
    it = null;
  for (const [n, i] of way.entries()) {
    if (it) list = it.row || it.items?.();
    it = list?.[i];
    if (!it || it === 'sep' || it.hint || it.disabled) return null;
    if (n < way.length - 1 && !it.items && !it.row) return null;
  }
  return it;
}

export function begin(desk) {
  const {
    S,
    board,
    kinds,
    create,
    stepItems,
    paneMenu,
    paneById,
    switchBoard,
    accentOf,
    applyCamera,
    trace,
    endTrace,
    traced,
    lit,
  } = desk;
  /** A colour as the canvas in the room can take it: the desk's are often variables, or one for light and one for dark. */
  const colours = new Map(),
    probe = document.createElement('i');
  probe.hidden = true;
  document.body.append(probe);
  const style = document.createElement('style');
  // No Fill the window in a card's bar. The bars at the bottom of the page would lie over whichever cards are there, and the room only has what's
  // inside a card's edge, so the marks of what's upstream and downstream go there.
  style.textContent =
    '[data-act="focus"],.picked{display:none!important}.pane:is(.up,.down):not(.traced){outline-offset:-2px!important}.pane.traced{outline:0!important}';
  document.head.append(style);
  function colour(css) {
    if (!colours.has(css)) {
      probe.style.color = '';
      probe.style.color = css;
      colours.set(css, getComputedStyle(probe).color);
    }
    return colours.get(css);
  }
  const step = (word) => stepItems().find((x) => x?.label.startsWith(`${word}: `));
  let menu = null; // the one the room shows: its card, and its items

  window.hetuRoom.hear({
    /** The open board's cards and cords, as they are now. */
    here: () => ({
      at: S.current,
      panes: board().layout.panes.map(({ id, app, folder, open }) => ({ id, app, folder, open: !!open })),
      cables: board().layout.cables,
    }),
    /** The boards, each with a small map of its cards, and what undo and redo would do. */
    look: () => ({
      at: S.current,
      undo: step('Undo')?.label || '',
      redo: step('Redo')?.label || '',
      boards: S.boards.map((b) => ({
        id: b.id,
        name: String(b.name),
        icon: lines(b.layout.icon || 'board'),
        count: b.layout.panes.length,
        cards: b.layout.panes
          .filter((p) => !p.folder)
          .slice(0, MOST)
          .map((p) => [p.x, p.y, p.w, p.h, colour(accentOf(p))]),
      })),
    }),
    kinds: () =>
      kinds()
        .filter(Boolean)
        .map((k) => ({
          key: k.key,
          name: String(k.name),
          about: String(k.about || ''),
          icon: lines(k.icon),
          colour: colour(k.accent),
        })),
    /** Single out a card with what feeds it and what it feeds, as a press on its bar does on the desk (cords/tracing.js), or none. The rest fades, and
     *  the arrows are drawn, on the page itself. whole: the whole chain, not only the next cards. */
    stream: (id, whole = false) => {
      if (!id || !paneById(id)) {
        endTrace();
        return null;
      }
      trace(id, !!whole);
      const now = traced();
      if (now?.id !== id || !lit()) return null;
      now.keyed = false; // it's only held: Delete doesn't close it
      const l = lit(),
        side = (s) =>
          [...l.cards]
            .filter(([, x]) => x === s || x === 'both')
            .map(([x]) => paneById(x))
            .filter(Boolean)
            .sort((a, b) => a.y - b.y || a.x - b.x)
            .map((p) => p.id);
      return {
        up: side('up'),
        down: side('down'),
        cords: [...l.cords].map(([c, x]) => ({ from: c.from, to: c.to, out: c.out, in: c.in, side: x })),
      };
    },
    open: (id) => {
      if (!S.boards.some((b) => b.id === id)) return false;
      switchBoard(id);
      return true;
    },
    step: (word) => {
      const it = step(word);
      it?.onSelect();
      return !!it;
    },
    /** Make a card. Answers with its id, once it's on the board. */
    add: async (key) => {
      const k = kinds().find((x) => x?.key === key),
        p = k && (await create(k, null));
      applyCamera();
      return p?.id || '';
    },
    /** A card's menu, or the submenu at the end of a way in the one shown last. */
    menu: (id, way = []) => {
      const p = paneById(id);
      if (!p) return null;
      if (!way.length || menu?.id !== id) menu = { id, items: paneMenu(p) };
      const at = way.length ? itemAt(menu.items, way) : { items: () => menu.items };
      return at?.items ? inWords(at.items(), way) : null;
    },
    /** label: what it said when it was chosen, so that a list which changed meanwhile gives nothing else. */
    choose: (id, way, label) => {
      const it = menu?.id === id && paneById(id) && way.length ? itemAt(menu.items, way) : null;
      menu = null;
      if (!it?.onSelect || String(it.title || it.label) !== label) return false;
      it.onSelect();
      return true;
    },
  });
}
