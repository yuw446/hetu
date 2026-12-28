// Stacks on the board: folding cards into one, opening it, starting and stopping what's in it, and names. The rules are in folder.js and switches.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { GRID, freeSpot } from './space.js';
import {
  isFolder,
  coverOf,
  insideOf,
  frameOf,
  framesIt,
  putAround,
  plateOf,
  roomsOf,
  makeFolder,
  unfolder,
  moveInto,
  tidy,
} from './folder.js';
import { icon } from '../shared/icons.js';
import { MAX_CALLED, TITLED, cleanName } from '../cards/dress.js';
import { fits, grows } from './growing.js';
import { isBoardCard } from './nest.js';
import { openMenu, redrawMenu } from '../shared/menu.js';
import { buttonFor, switchesOf } from './switches.js';
import { short } from './undo.js';

export function makeFolding(desk) {
  const {
    boardOf,
    iconOf,
    labelFor,
    PHONE,
    fill,
    el,
    S,
    board,
    cardId,
    touch,
    showNew,
    ui,
    renderTabs,
    flash,
    paneEls,
    fixed,
    held,
    seatLeaf,
    titleOf,
    plainName,
    nameOn,
    nameOnFor,
    shownIn,
    place,
    foldsHere,
    keepFolds,
    phoneList,
    raise,
    lift,
    showEmpty,
    paneById,
    video,
    ai,
    showCard,
    renamed,
    flowSoon,
    FILMS,
    switchesFor,
    showOpen,
    showCards,
    clearSelected,
    cameraMoved,
    unfocus,
    sfx,
    arrange,
    openPart,
    heroRoom,
  } = desk;
  /** The cards glide to where they belong now, and their cords with them, from the next frame on. Drawing them here too would only hold that frame up. */
  const drawCords = () => (PHONE.matches ? desk.drawCords() : desk.followCords());
  // ---------- starting and stopping what's in a folded folder, from its bar (the rules are in switches.js) ----------
  const turned = new Map(),
    pressedHere = new Set(); // a card's id → how it stands, as it says itself; and those pressed from a folder, whose trouble nobody would see
  let turnsSoon = 0;
  /** Only these cards are still here. What a card said holds on to all of it, its film too, so it goes as soon as the card does. */
  function forgetTurns(ids) {
    for (const x of turned.keys())
      if (!ids.has(x)) {
        turned.delete(x);
        pressedHere.delete(x);
      }
  }
  /** A card says how it stands: { on, busy, problem, cant (it can't here), flip (what a press on it does; none: that takes going to the card) }. */
  function turns(id, state) {
    turned.set(id, state);
    if (pressedHere.has(id) && !state.busy && (state.on || state.problem)) {
      pressedHere.delete(id);
      if (!state.on && paneById(id)) flash(`${nameOnFor(id)}: ${state.problem}`);
    }
    turnsSoon ||= requestAnimationFrame(() => {
      turnsSoon = 0;
      if (!board()) return;
      forgetTurns(new Set(board().layout.panes.map((p) => p.id)));
      for (const p of board().layout.panes) if (isFolder(p) || FILMS.has(p.app)) showTurn(p);
      if (turnMenu !== (turnMenu = turnKey())) redrawMenu();
    });
  }
  let turnMenu = '',
    turnFor = ''; // the folder whose list was opened last, and what it showed
  const turnKey = () =>
    paneById(turnFor)
      ? JSON.stringify(
          switchesOf(board().layout, turnFor).map((p) => {
            const s = turned.get(p.id);
            return [p.id, !!s?.on, !!s?.busy, !!s?.cant, !!s?.flip];
          }),
        )
      : '';
  const flips = (p) => {
    const s = turned.get(p.id);
    if (!s?.flip) return showCard(p.id);
    if (!s.on) pressedHere.add(p.id);
    s.flip();
  };
  /** The button on a folded folder's bar: the one card's icon, or those of what's on. */
  function showTurn(p) {
    const node = paneEls.get(p.id)?.querySelector(':scope > .pane-bar [data-act="turn"]');
    if (!node) return;
    const cards = switchesFor(p),
      b = buttonFor(cards, (c) => turned.get(c.id)),
      one = cards.length === 1 ? cards[0] : null,
      state = one && turned.get(one.id);
    const names = cards
      .filter((c) => turned.get(c.id)?.on)
      .map(nameOn)
      .join(', ');
    const says = !one
      ? names
        ? `On: ${names}. Start or stop`
        : 'Start or stop what’s inside'
      : state?.on || state?.busy
        ? `Stop ${nameOn(one)}`
        : state && !state.flip
          ? `Go to ${nameOn(one)}`
          : `Start ${nameOn(one)}`;
    const icons = b.show.map(iconOf),
      key = JSON.stringify([icons, b.more]);
    node.hidden = !cards.length;
    node.disabled = !!one && (!state || (!!state.cant && !state.on));
    node.classList.toggle('on', b.on);
    node.classList.toggle('live', b.live);
    node.setAttribute('aria-busy', String(b.busy));
    if (one) {
      node.removeAttribute('aria-haspopup');
      node.setAttribute('aria-pressed', String(b.on));
    } else {
      node.setAttribute('aria-haspopup', 'menu');
      node.removeAttribute('aria-pressed');
    }
    if (node.title !== says) {
      node.title = says;
      node.setAttribute('aria-label', says);
    }
    if (node.dataset.shows !== key) {
      node.dataset.shows = key;
      fill(
        node,
        icons.length ? icons.map((x) => icon(x)) : icon('power'),
        b.more ? el('span', {}, `+${b.more}`) : null,
      );
    }
  }
  function pressTurn(id, button) {
    const cards = switchesFor(paneById(id));
    if (cards.length === 1) return flips(cards[0]);
    turnFor = id;
    turnMenu = turnKey();
    const at = button.getBoundingClientRect();
    openMenu(
      at.left,
      at.bottom + 4,
      () => {
        const all = switchesOf(board().layout, id),
          on = all.filter((c) => {
            const s = turned.get(c.id);
            return s?.flip && (s.on || s.busy);
          });
        return [
          ...all.map((c) => {
            const s = turned.get(c.id),
              goes = s && !s.flip;
            return {
              label: goes ? `Go to ${nameOn(c)}` : nameOn(c),
              icon: iconOf(c),
              goes,
              stays: !goes,
              busy: s?.busy,
              checked: goes ? undefined : !!s?.on,
              disabled: !s || (!!s.cant && !s.on),
              onSelect: () => flips(c),
            };
          }),
          'sep',
          {
            label: 'Stop all',
            icon: 'stop',
            stays: true,
            disabled: !on.length,
            onSelect: () => {
              for (const c of on) flips(c);
            },
          },
        ];
      },
      {
        title: `Start or stop what’s in ${titleOf(paneById(id))}`,
        icon: desk.menuIcon,
        size: desk.menuSize(),
        restore: button,
      },
    );
  }
  /** Put every card where it belongs now: some may have been folded away, or let out. */
  function settleAll() {
    if (
      !board().layout.panes.some((p) => isFolder(p)) &&
      !ui.world.querySelector('.tucked, .viewed') &&
      !ui.deck.querySelector('.tucked, .viewed')
    )
      return;
    for (const p of board().layout.panes) {
      const node = paneEls.get(p.id);
      if (node) desk.settle(node, p);
    }
    if (!PHONE.matches)
      for (const p of board().layout.panes)
        if (isFolder(p) && !coverOf(board().layout, p)) {
          if (p.open) underAll(p);
          else stackView(p);
        }
    seatLeaf(); // with its card into a stack, or out of one
  }
  /** The cards a folder shows lie right under the folder. */
  function stackView(p) {
    const all = shownIn(p),
      z = Number(paneEls.get(p.id)?.style.zIndex);
    if (all.some(([v], i) => Number(v.style.zIndex) !== z - all.length + i)) lift(p);
  }
  /** An open folder's frame lies under all that's in it, also under a card that was just put there. */
  function underAll(p) {
    const [frame, ...cards] = plateOf(board().layout, p.id).map((x) => Number(paneEls.get(x.id)?.style.zIndex));
    if (cards.some((z) => z < frame)) lift(p);
  }
  /** The open folders' frames follow the cards in them. */
  function placeFrames() {
    for (const p of board().layout.panes)
      if (p.open) {
        const node = paneEls.get(p.id);
        if (node) place(node, p);
      }
  }
  function settleFrames() {
    for (const p of board().layout.panes)
      if (p.open) {
        const node = paneEls.get(p.id);
        if (node) desk.settle(node, p);
      }
  }

  /** Open a folder: its cards are laid out in a frame. Or fold it again. */
  function openFolder(id, on) {
    const b = board(),
      p = paneById(id);
    if (!isFolder(p) || isBoardCard(p)) return;
    sfx(on ? 'unfold' : 'fold');
    if (PHONE.matches) {
      if (on === phoneList.startOpen(p)) delete foldsHere[`${id}/open`];
      else foldsHere[`${id}/open`] = on;
      if (!on && phoneList.listed()) delete foldsHere[id]; // a row again, not its front
      keepFolds();
      phoneList.steady(id, () => {
        showOpen(p);
        settleAll();
        arrange();
      });
      return;
    }
    if (S.focused) unfocus();
    if (on) {
      p.open = true;
      delete p.collapsed;
    } else {
      const f = frameOf(b.layout, id);
      delete p.open;
      p.x = f.x + GRID;
      p.y = f.y + 3 * GRID;
    } // where its first card is
    showOpen(p);
    raise(id);
    clearSelected();
    settleAll();
    touch(b);
    drawCords();
    video.refresh();
    flowSoon();
    // The frame reaches above and beside where the folder was: keep its bar in the window.
    const cam = b.layout.camera,
      f = on && !coverOf(b.layout, p) && frameOf(b.layout, id),
      dx = f ? 8 - (f.x * cam.scale + cam.x) : 0,
      dy = f ? 8 - (f.y * cam.scale + cam.y) : 0;
    if (dx > 0 || dy > 0) {
      cam.x += Math.max(0, dx);
      cam.y += Math.max(0, dy);
      cameraMoved();
    }
  }
  /** Open these stacks, or fold them again. Cards among them stay as they are. */
  function openStacks(ids, on) {
    for (const id of ids) {
      const p = paneById(id);
      if (isFolder(p) && !isBoardCard(p) && phoneList.isLaidOut(p) !== on) openFolder(id, on);
    }
  }
  /** Put cards in a folder of their own, folded. */
  async function foldCards(ids) {
    if (held()) return;
    const b = board(),
      m = await openPart('boards/insides.js', (x) => x);
    if (!m || board() !== b || held()) return; // they may have gone on while it came
    if (!(await grows()) || board() !== b || held()) return; // a stack takes a place too
    const p = makeFolder(b.layout, ids, cardId());
    if (!p) return;
    m.gatherIn(b.layout, p.id);
    clearSelected();
    showGone();
    showNew(p);
    lift(p);
    if (PHONE.matches) arrange();
    settleAll();
    touch(b);
    drawCords();
    video.refresh();
    flowSoon();
    renameCard(p.id);
  }
  /** Put a card around another one as its frame (folder.js), where that one is. */
  function putFrame(id, inner) {
    if (held(id) || held(inner)) return false;
    const b = board();
    if (!fits(1, () => putFrame(id, inner))) return false; // a frame takes a place too
    const f = paneById(id),
      p = framesIt(b.layout, id, inner) && putAround(b.layout, id, inner, cardId(), titleOf(f));
    if (!p) return false;
    // Out of the way of the card inside, for when the frame comes off again.
    Object.assign(
      f,
      freeSpot(
        roomsOf({ ...b.layout, panes: b.layout.panes.filter((x) => x !== f && x !== p) }),
        p.x + p.w / 2,
        p.y + p.h + f.h / 2 + GRID,
        f.w,
        f.h,
      ),
    );
    clearSelected();
    showGone();
    showNew(p);
    lift(p);
    if (PHONE.matches) arrange();
    settleAll();
    touch(b);
    drawCords();
    video.refresh();
    flowSoon();
    return true;
  }
  const frameItem = (p) => {
    const l = board().layout,
      all = l.panes.filter((x) => framesIt(l, p.id, x.id));
    return all.length
      ? {
          fix: true,
          label: 'Put it around a card',
          icon: 'border',
          items: () =>
            all.map((x) => ({ fix: true, label: titleOf(x), icon: iconOf(x), onSelect: () => putFrame(p.id, x.id) })),
        }
      : null;
  };
  /** Take the folder away and leave its cards. */
  async function letOut(id) {
    if (held(id)) return;
    const b = board(),
      m = await openPart('boards/insides.js', (x) => x);
    if (!m || board() !== b || held(id) || !paneById(id)) return;
    const cards = insideOf(b.layout, id);
    if (m.clearOut(b.layout, id, heroRoom())) flash('Its cards are next to where the stack was, clear of the others.');
    if (S.focused) unfocus();
    unfolder(b.layout, id);
    showGone();
    for (const c of cards) lift(c);
    settleAll();
    touch(b);
    showEmpty();
    drawCords();
    video.refresh();
    flowSoon();
  }
  function dropEmptyFolders() {
    tidy(board().layout);
    showGone();
  }
  /** Take the panes off the page that the board no longer has. */
  function showGone() {
    for (const [id, node] of paneEls)
      if (!paneById(id) && isFolderNode(node)) {
        node.classList.add('leaving');
        setTimeout(() => node.remove(), PHONE.matches ? 0 : 200);
        paneEls.delete(id);
      }
  }
  /** Cards being dragged out of their folder: its frame closes without them. */
  const isFolderNode = (node) => node.classList.contains('folder');
  /** Move cards into a folder or out of it, and show it. */
  function shift(ids, into) {
    if (held(ids[0])) return;
    const b = board(),
      f = into && paneById(into);
    let moved = false;
    if (isBoardCard(f)) return; // they go in and add it there
    for (const id of ids) {
      const p = paneById(id);
      if (!p || !moveInto(b.layout, id, into)) continue;
      moved = true;
      // Into a folded folder: it gets a place of its own among the cards there, for when the folder opens.
      if (f && !f.open && !isFolder(p)) {
        const l = { ...b.layout, panes: insideOf(b.layout, into).filter((x) => x.id !== id) };
        Object.assign(p, freeSpot(l.panes, f.x + p.w / 2, f.y + p.h / 2, p.w, p.h));
      }
    }
    if (!moved) return;
    showGone();
    settleAll();
    touch(b);
    drawCords();
    video.refresh();
    flowSoon();
  }
  /** Write a card's name on its bar. A stack's is its title and a board card's is its board's; any other card gets a name over its own title, which shows again once they take theirs off. */
  function renameCard(id) {
    if (held(id)) return;
    const p = paneById(id),
      title = paneEls.get(id)?.querySelector('.pane-bar .title');
    if (!p || !title || title.querySelector('.card-name-field')) return;
    const whole = boardOf(p),
      key = TITLED.has(p.app) ? 'title' : 'name',
      plain = isFolder(p) ? '' : key === 'name' ? plainName(p) : labelFor(p.app),
      had = whole ? whole.name : p[key] || '';
    const [hint, label] = whole
      ? ['Name this board', 'Board name']
      : isFolder(p)
        ? ['Name this stack', 'Stack name']
        : [plain, 'Card name'];
    const input = el('input', {
      class: 'card-name-field',
      value: had || plain,
      placeholder: hint,
      'aria-label': label,
      maxlength: String(MAX_CALLED),
    });
    let over = false;
    const done = (keep) => {
      if (over) return;
      over = true;
      const now = paneById(id),
        typed = cleanName(input.value),
        name = typed === cleanName(plain) ? '' : typed,
        back = input.contains(document.activeElement); // left as it was, it has no name of theirs
      input.remove();
      if (!now) return;
      if (whole) {
        if (keep && name && name !== had) {
          whole.name = now.title = name;
          touch();
          touch(whole);
          renderTabs();
          showCards(whole);
        }
      } else if (keep && name !== had && !held(id)) {
        if (name) now[key] = name;
        else delete now[key];
        touch();
        flowSoon();
        if (S.ai && ai.here) ai.show();
      }
      renamed(id);
      if (back) paneEls.get(id)?.querySelector('.pane-bar [data-act="more"]')?.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return; // a word is being chosen in Chinese or Japanese
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        done(e.key === 'Enter');
      }
    });
    input.addEventListener('blur', () => done(true));
    title.replaceChildren(input);
    input.focus({ preventScroll: true });
    input.select();
  }
  /** For a card's menu. */
  const renameItems = (p) => [
    {
      fix: true,
      label: isBoardCard(p) ? 'Rename this board…' : 'Rename…',
      icon: 'pencil',
      onSelect: () => renameCard(p.id),
    },
    p.name
      ? {
          fix: true,
          label: `Call it “${short(plainName(p))}” again`,
          icon: 'back',
          onSelect: () => {
            if (held(p.id)) return;
            const mine = paneById(p.id);
            if (!mine) return;
            delete mine.name;
            touch();
            flowSoon();
            if (S.ai && ai.here) ai.show();
            renamed(p.id);
          },
        }
      : null,
  ];

  const traceItem = (p) =>
    PHONE.matches || fixed(p.id) || !desk.hasCords(p.id)
      ? null
      : {
          label: desk.traced?.id === p.id ? 'Show the whole board again' : 'Show only its connections',
          key: 'F',
          icon: 'cord',
          onSelect: () => desk.pressTrace(p.id),
        };

  return {
    forgetTurns,
    turns,
    showTurn,
    pressTurn,
    settleAll,
    placeFrames,
    settleFrames,
    openFolder,
    openStacks,
    foldCards,
    putFrame,
    frameItem,
    letOut,
    dropEmptyFolders,
    shift,
    renameCard,
    renameItems,
    traceItem,
  };
}
