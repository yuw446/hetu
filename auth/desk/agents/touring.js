// What an agent's tour, and a question to come and look (come-look.js), may do on the desk: move the view, open a board or a stack, and mark cards. The tour itself is tour.js, which comes with the
// first question. Here too: whether leaving a board would end something they started.
//
// The desk hands over what it needs, by the names it has there (makeTouring's call in desk.js).
import { fit, READS } from '../boards/camera.js';
import { roomOf } from '../boards/space.js';
import { isFolder, coverOf, frameOf, roomsOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { MOST_BEHIND } from '../boards/switches.js';
import { wayOf } from '../boards/nest.js';
import { get } from '../shared/parts.js';

export function makeTouring(desk) {
  const {
    PHONE,
    S,
    board,
    behind,
    whatGoesOn,
    touch,
    lookForChanges,
    ui,
    switchBoard,
    toggleMenu,
    togglePanel,
    notHers,
    paneEls,
    helpers,
    lift,
    paneById,
    drawCords,
    seen,
    settleAll,
    openFolder,
    goIn,
    endTrace,
    applyCamera,
    unfocus,
    sfx,
    closeDeckView,
    labelFor,
  } = desk;
  // ---------- an agent guides the view (tour.js) ----------
  let tour = null,
    looks = null,
    begin = null; // begin(make): the part that asks, with what it may do here, and its bar on the page
  /** What an agent asks, if anything, and what others ask them to come and look at (come-look.js). Each file comes with the first question. */
  function hearTour(asks, toSee = []) {
    if (tour) tour.heard(asks);
    else if (asks)
      get('agents/tour.js').then(
        (m) => {
          tour ||= begin(m.makeTour);
          tour.heard(asks);
        },
        (e) => console.error(e),
      ); // the next look for changes asks again
    if (looks) looks.heard(toSee);
    else if (toSee.length)
      get('agents/come-look.js').then(
        (m) => {
          looks ||= begin(m.makeComeLook);
          looks.heard(toSee);
        },
        (e) => console.error(e),
      );
  }
  /** Whether its bar shows. */
  const tourShows = () => !!tour && !tour.bar.hidden;
  let ends = () => false;
  /** Whether going to another board ends what runs or was half written on this one. */
  const leavingEnds = () => ends();
  /** What a tour may do here: move the view, open a board or a folder, and mark cards. It saves the camera once, at the end. */
  function wireTour() {
    // Leaving a board ends what runs in its page, and loads its apps again. Only what they started or pressed into counts.
    const pressed = new WeakSet(),
      LIVE = new Set([
        'camera',
        'screen',
        'media',
        'capture',
        'mic',
        'midi',
        'listen',
        'spot',
        'pd',
        'piano',
        'pads',
        'sample',
        'volume',
      ]);
    const press = (target) => {
      const node = target?.closest?.('.pane-body')?.closest('.pane');
      if (node) pressed.add(node);
    };
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, (e) => press(e.target), true);
    window.addEventListener('blur', () =>
      setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') press(document.activeElement);
      }, 0),
    );
    begin = (make) => {
      const part = make({ ...helpers, icon }, may);
      document.body.append(part.bar);
      return part;
    };
    const stands = (id) => coverOf(seen(), paneById(id))?.id || id;
    const may = {
      guided: tourShows,
      nameOf: (board, id) => {
        const p = S.boards.find((b) => b.id === board)?.layout.panes.find((x) => x.id === id);
        return p?.name || p?.title || labelFor(p?.app) || 'a card';
      },
      rang: () => sfx('ask'),
      boards: () => S.boards,
      here: () => S.current,
      open: (id) => {
        goIn('');
        switchBoard(id);
      },
      phone: () => PHONE.matches,
      has: (id, cards = []) => {
        const b = S.boards.find((x) => x.id === id);
        return !!b && cards.every((c) => b.layout.panes.some((p) => p.id === c));
      },
      fresh: lookForChanges,
      busy: () =>
        !!(
          S.focused ||
          S.deckOpen ||
          document.querySelector('dialog[open]') ||
          document.body.classList.contains('dragging') ||
          !ui.panel.hidden ||
          document.activeElement?.closest('input:not([type="range"]), textarea, select, iframe')
        ),
      atRisk: (ends = () => {
        const on = whatGoesOn(desk.stage),
          stays = new Set(behind.size < MOST_BEHIND && on ? on.panes.map((p) => p.id) : []);
        return board().layout.panes.some((p) => {
          const node = !stays.has(p.id) && paneEls.get(p.id);
          return (
            node &&
            (node.matches('.recording') ||
              node.querySelector('.notes-body') ||
              (pressed.has(node) && (LIVE.has(p.app) || node.querySelector('iframe'))))
          );
        });
      }),
      unfocus: () => {
        if (S.focused) unfocus();
        if (S.deckOpen) closeDeckView();
        togglePanel(false);
        toggleMenu(false);
        document.activeElement?.blur?.();
      },
      reveal: (id) => {
        const opened = [];
        if (paneById(id)) goIn(wayOf(id));
        for (let f; (f = coverOf(seen(), paneById(id))) && !f.board;) {
          opened.push({ board: S.current, id: f.id, x: f.x, y: f.y });
          notHers(() => openFolder(f.id, true));
        }
        return opened;
      },
      fold: (folders) => {
        const mine = folders.filter((f) => f.board === S.current).reverse();
        folders.splice(0, folders.length, ...folders.filter((f) => f.board !== S.current));
        for (const f of mine) {
          const p = paneById(f.id);
          if (!isFolder(p) || !seen().panes.find((x) => x.id === f.id).open) continue;
          notHers(() => openFolder(f.id, false));
          if (!PHONE.matches) {
            Object.assign(p, { x: f.x, y: f.y });
            settleAll();
            notHers(touch);
            drawCords();
          }
        }
      },
      size: () => ui.stage.getBoundingClientRect(),
      // Above the tour's own bar, which lies over the bottom of the board.
      viewFor: (ids) => {
        const l = board().layout,
          r = ui.stage.getBoundingClientRect(),
          all = [...new Set(ids.map(stands))].map(paneById).filter(Boolean);
        return fit(
          all.length ? all.map((p) => (p.open ? frameOf(l, p.id) : roomOf(p))) : roomsOf(l),
          r.width,
          r.height - 88,
          undefined,
          READS,
        ); // a tour marks the cards themselves
      },
      // A part of the board, a little clear of the edges and of the bar.
      viewOf: (part) => {
        const r = ui.stage.getBoundingClientRect();
        return fit([part], r.width, r.height - 88, 24);
      },
      /** On a phone, the card that lies most in the middle of a part of the board. */
      within: ({ x, y, w, h }) => {
        const far = (p) => Math.hypot(p.x + p.w / 2 - x - w / 2, p.y + p.h / 2 - y - h / 2);
        return seen().panes.toSorted((a, b) => far(a) - far(b))[0]?.id;
      },
      camera: (cam) => {
        if (cam) {
          board().layout.camera = { ...cam };
          applyCamera();
        }
        return { ...board().layout.camera };
      },
      keepCamera: () => {
        if (!PHONE.matches) touch();
      },
      place: () => (PHONE.matches ? ui.deck.scrollTop : { ...board().layout.camera }),
      goTo: (at) => {
        if (PHONE.matches) ui.deck.scrollTop = Number(at) || 0;
        else if (at?.scale) {
          board().layout.camera = { ...at };
          applyCamera();
        }
      },
      scrollTo: async (id, still) => {
        const node = id && paneEls.get(stands(id)),
          top = node ? Math.max(0, node.offsetTop - 24) : 0,
          far = Math.abs(top - ui.deck.scrollTop) > 3 * ui.deck.clientHeight;
        ui.deck.scrollTo({ top, behavior: still || far ? 'auto' : 'smooth' });
        if (!still && !far)
          await new Promise((go) => {
            const t = setTimeout(go, 1200);
            ui.deck.addEventListener(
              'scrollend',
              () => {
                clearTimeout(t);
                go();
              },
              { once: true },
            );
          });
      },
      mark: (ids) => {
        if (ids.length) endTrace();
        const on = new Set(ids.map(stands));
        for (const [id, node] of paneEls) node.classList.toggle('toured', on.has(id));
        for (const id of on) lift(paneById(id));
      },
    };
  }

  return { hearTour, tourShows, leavingEnds, wireTour };
}
