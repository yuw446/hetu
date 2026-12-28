// Moving cards to another board, and putting Invento's items on this one. The rules are in move.js. Copying cards is in copying.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { joinSaved } from './merge.js';
import { GRID } from './space.js';
import { isFolder, insideOf, OUT } from './folder.js';
import { api } from '../shared/api.js';
import { homeOnly } from '../cards/system-rules.js';
import { grows, roomLeft } from './growing.js';
import { cutBy, going } from './move.js';
import { goesRound, isBoardCard, ownId, wayOf } from './nest.js';
import { fleeting } from './fleeting.js';
import { makeCopying } from './copying.js';
import { openMenu } from '../shared/menu.js';
import { short } from './undo.js';

export function makePassing(desk) {
  const {
    PLAIN_BOARD,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    board,
    its,
    here,
    cardId,
    cacheSave,
    touch,
    gather,
    refresh,
    settled,
    showNew,
    ui,
    renderTabs,
    switchBoard,
    MAX_BOARDS,
    togglePanel,
    endUndo,
    nameStep,
    soiled,
    noteStep,
    takeStep,
    flash,
    landing,
    addPane,
    heldBoard,
    showEmpty,
    keepLive,
    drawCords,
    flowSoon,
    settleAll,
    showCards,
    clearSelected,
    endTrace,
    flyTo,
    unfocus,
    openPart,
    held,
    titleOf,
    paneById,
  } = desk;
  const { copyItem, duplicate, clipItem, pasteItem, cardKeys } = makeCopying(desk);
  // ---------- moving cards to another board (move.js, src/boards/moves.js) ----------
  /** Moving these cards to a board: a new one, or one that's there. */
  function boardItems(ids) {
    if (
      ids.includes(OUT) ||
      ids.some(
        (id) => homeOnly(paneById(id)) || (isFolder(paneById(id)) && insideOf(board().layout, id).some(homeOnly)),
      )
    )
      return []; // that one stays on the System board
    const clip = clipItem(ids);
    if (S.home) return [clip];
    const b = here(),
      cut = cutBy(b.layout, going(b.layout, ids.map(ownId))).length,
      inner = ids
        .map(paneById)
        .filter((x) => x && isBoardCard(x))
        .map((x) => x.board);
    const others = S.boards.filter(
      (x) => x.id !== b.id && !x.layout.inside && !inner.some((i) => goesRound(S.boards, x.id, i)),
    );
    return [
      S.boards.length < MAX_BOARDS
        ? { fix: true, label: 'To a new board…', icon: 'plus', disabled: S.offline, onSelect: () => nameMove(ids, cut) }
        : null,
      others.length
        ? {
            fix: true,
            label: 'To another board',
            icon: 'board',
            disabled: S.offline,
            items: () => [
              cut ? { label: `Unplugs ${cut} cord${cut === 1 ? '' : 's'} to cards that stay`, hint: true } : null,
              ...others.map((x) => ({
                fix: true,
                label: x.name,
                icon: x.layout.icon || PLAIN_BOARD.icon,
                onSelect: () => sendCards(ids, { to: x.id }),
              })),
            ],
          }
        : null,
      clip,
    ];
  }
  function nameMove(ids, cut) {
    if (held(ids[0])) return;
    const one = ids.length === 1 && paneById(ids[0]);
    return openPart('cards/library.js', (m) =>
      m.openName({
        el,
        iconButton,
        title: 'Move to a new board',
        name: one ? titleOf(one).slice(0, 60) : `Board ${S.boards.length + 1}`,
        about: false,
        note: cut ? `${cut} cord${cut === 1 ? '' : 's'} to cards that stay will be unplugged.` : '',
        ways: [['Move', (name) => sendCards(ids, { name })]],
      }),
    );
  }
  let moving = false;
  /** Move cards to a board (to: its id) or to a new one (name). The server saves both boards at once, or neither. Answers { ok, error }. */
  async function sendCards(ids, { to, name }) {
    const no = (error) => {
      if (!name) flash(error);
      return { ok: false, error };
    };
    if (moving || held(ids[0]) || (to && heldBoard(to))) return { ok: false, error: 'This can’t be changed just now.' };
    if (S.offline) return no('You’re offline, so cards can’t be moved to another board just now.');
    if (to && its(to) && !(await grows(going(here().layout, ids.map(ownId)).size, its(to))))
      return { ok: false, error: 'That board is full.' };
    if (moving) return { ok: false, error: 'This can’t be changed just now.' };
    moving = true;
    try {
      if (S.focused) unfocus();
      if (desk.stage) gather(desk.stage, false);
      noteStep();
      if (!(await settled())) return no('This board isn’t saved yet. Try again when you’re back online.');
      const b = here(),
        t = its(to),
        one = ids.length === 1 && paneById(ids[0]) && titleOf(paneById(ids[0]));
      const r = await api('/desk/api/move', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          board: b.id,
          version: b.version,
          cards: ids.map(ownId),
          ...(to ? { to, toVersion: t?.version } : { name }),
        }),
      })
        .then(async (x) => ({ ...(await x.json().catch(() => ({}))), ok: x.ok }))
        .catch(() => ({}));
      if (!r.ok) return no(r.error || 'The cards couldn’t be moved just now. Try again in a moment.');
      if (desk.stage) {
        gather(desk.stage, false);
        noteStep();
      }
      for (const x of board().layout.panes)
        if (r.cards.includes(ownId(x.id)) && wayOf(x.id) === board().inside) {
          if (x.app === 'browser') desk.page.remove(x.id);
          if (x.app === 'file' && desk.filed.here) desk.filed.gone(x.id);
        }
      if (!its(r.to.id)) {
        const { panes, deck, cables, ...rest } = r.to.layout,
          blank = { ...r.to, version: 0, layout: { ...rest, panes: [], deck: [], cables: [] } };
        S.boards.push(blank);
        blank.base = structuredClone(blank.layout);
        desk.steps?.know(blank);
      }
      const goes = its(r.to.id);
      // As saved, beside anything they did here while it was on its way.
      for (const [x, saved] of [
        [b, r.from],
        [goes, r.to],
      ]) {
        const { camera } = x.layout;
        x.layout = joinSaved(x.base, x.layout, saved.layout);
        if (x === b || to) x.layout.camera = camera;
        x.version = saved.version;
        x.ai = saved.ai;
        x.base = structuredClone(saved.layout);
        soiled.add(x.id);
      }
      endUndo();
      endTrace();
      clearSelected();
      nameStep({
        says: `moved ${one ? `“${short(one)}”` : `${ids.length} cards`} to “${short(goes.name)}”`,
        far: true,
      });
      noteStep();
      refresh();
      settleAll();
      showEmpty();
      keepLive();
      drawCords();
      desk.video.refresh();
      flowSoon();
      desk.key.show();
      renderTabs();
      showCards(b);
      showCards(goes);
      cacheSave();
      if (S.ai) desk.ai.refresh();
      const tops = r.tops,
        go = () => {
          endUndo();
          switchBoard(goes.id);
          if (!PHONE.matches) flyTo(tops.filter(paneById));
        };
      fill(
        ui.undo,
        el('span', { role: 'status' }, `${one ? short(one) : `${ids.length} cards`} moved to ${short(goes.name)}`),
        el('button', { type: 'button', class: 'picked-fold', onclick: go }, 'Go there'),
        iconButton('undo', 'Move back (Ctrl or ⌘ and Z)', () => takeStep(false)),
      );
      ui.undo.hidden = false;
      fleeting(ui.undo, 8000, () => {
        if (!desk.undoIds.length) ui.undo.hidden = true;
      });
      return { ok: true };
    } finally {
      moving = false;
    }
  }
  /** Choose items from Invento, and put them on the board as a card each, in rows, or as one list. */
  async function placeItems(at) {
    if (held()) return null;
    const open = S.current,
      way = board().inside,
      it = await openPart('cards/items.js', () => desk.items.come()),
      r = it && (await it.choose({ room: roomLeft() }));
    if (!r) return null;
    const b = board(),
      spotted = S.current === open && b.inside === way ? at : null;
    if (r.list) {
      const p = { from: 'invento', ...JSON.parse(JSON.stringify(r.list)) };
      return addPane('items', { ...p, title: it.titleOf({ app: 'items', ...p }) }, { at: spotted, w: 360, h: 456 });
    }
    if (!(await grows(r.items.length))) return null;
    const W = 264,
      H = 312,
      GAP = 2 * GRID,
      n = r.items.length,
      across = n < 4 ? n : Math.ceil(Math.sqrt(n)),
      down = Math.ceil(n / across);
    const spot = landing(across * (W + GAP) - GAP, down * (H + GAP) - GAP, spotted);
    const panes = r.items.map((x, i) => ({
      id: cardId(),
      app: 'item',
      from: 'invento',
      item: x.id,
      title: x.name.trim().slice(0, 300),
      x: spot.x + (i % across) * (W + GAP),
      y: spot.y + Math.floor(i / across) * (H + GAP),
      w: W,
      h: H,
    }));
    endUndo();
    endTrace();
    b.layout.panes.push(...panes);
    b.layout.deck.push(...panes.map((p) => p.id));
    touch(b);
    for (const p of panes) showNew(p);
    settleAll();
    showEmpty();
    keepLive();
    flowSoon();
    if (PHONE.matches) desk.paneEls.get(panes[0].id)?.scrollIntoView({ block: 'center' });
    return panes;
  }
  /** Rename something in the library, or take it out. */
  function savedMenu(item, button) {
    const r = button.getBoundingClientRect(),
      took = (r) => {
        if (r?.ok) {
          S.library = r.library;
          cacheSave();
        }
        return r;
      };
    openMenu(
      r.left,
      r.bottom,
      [
        {
          label: 'Rename…',
          icon: 'pencil',
          disabled: S.offline,
          onSelect: () => {
            togglePanel(false);
            openPart('cards/library.js', (m) =>
              m.openName({
                el,
                iconButton,
                title: 'Rename',
                name: item.name,
                about: false,
                ways: [['Save', async (name) => took(await m.call(`/${item.id}`, 'PUT', { name }))]],
              }),
            );
          },
        },
        {
          label: 'Take out of the library…',
          icon: 'trash',
          disabled: S.offline,
          items: () => [
            {
              label: 'Take it out for good',
              icon: 'trash',
              danger: true,
              onSelect: async () => {
                const r = took(await openPart('cards/library.js', (m) => m.call(`/${item.id}`, 'DELETE')));
                if (r && !r.ok) return flash(r.error);
                togglePanel(true);
              },
            },
          ],
        },
      ],
      { title: item.name, icon: desk.menuIcon, restore: button },
    );
  }

  return { copyItem, duplicate, pasteItem, cardKeys, boardItems, placeItems, savedMenu };
}
