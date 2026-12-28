// Making room round a card, fitting a card to what's in it, and closing cards. The rules are in room.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { GRID, roomOf } from '../boards/space.js';
import { isFolder, parentOf, coverOf, closedWith, frameOf } from '../boards/folder.js';
import { madeRoom, freeRoom } from '../boards/room.js';
import { foldsAfter } from './shown.js';
import { isBoardCard, isUnder } from '../boards/nest.js';
import { fleeting } from '../boards/fleeting.js';
import { short } from '../boards/undo.js';
import { closing } from '../boards/layers.js';
import { plugged, refusal } from '../cords/patch.js';

export function makeFitting(desk) {
  const {
    MIN_H,
    VIDEO_W,
    VIDEO_H,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    board,
    behindOf,
    touch,
    settled,
    ui,
    renderTabs,
    stable,
    endUndo,
    boardsHere,
    notHers,
    typesIn,
    takeStep,
    flash,
    narrowest,
    heroRoom,
    keyOff,
    keepLive,
    flowSoon,
    settleAll,
    settleFrames,
    dropEmptyFolders,
    showSelected,
    sfx,
    closeDeckView,
    fixed,
    held,
    locked,
    unlockFor,
    paneById,
  } = desk;
  // ---------- with Stable layout off, the cards round one that they resized, added or closed make room or close the gap (room.js) ----------
  /** The room a card takes on the board now, with its frame when it's an open stack. */
  const roomNow = (id) => {
    const l = board().layout,
      p = paneById(id),
      { x, y, w, h } = isFolder(p) && p.open ? frameOf(l, id) : roomOf(p);
    return { x, y, w, h };
  };
  /** A card and the open stacks round it, the innermost first: { id, was: the room each takes, home: the stack it's in }. */
  const roomsRound = (id) => {
    const all = [];
    for (let p = paneById(id); p; p = parentOf(board().layout, p))
      all.push({ id: p.id, was: roomNow(p.id), home: parentOf(board().layout, p)?.id || null });
    return all;
  };
  /**
   * Call it once the card has changed and before the board is saved, so that both are one step for undo. was: the room it had, or null for a new
   * one. home: the stack that one that's gone was in. did: what they did to it, for the step's name. tall, first: as in room.js.
   */
  function makeWay(id, { was = null, home = null, did = null, tall = false, first = false } = {}) {
    const p = paneById(id);
    if (stable() || desk.others || PHONE.matches || S.focused || fixed(id)) return false;
    const b = board(),
      at = madeRoom(b.layout, { id, was, home, tall, first, avoid: heroRoom() }),
      typing = typesIn(document.activeElement) && document.activeElement.closest('.pane')?.dataset.id;
    if (!at.size || (typing && typing !== id && at.has(typing))) return false; // the card they're writing in stays where it is
    for (const q of b.layout.panes)
      if (at.has(q.id)) {
        Object.assign(q, at.get(q.id));
        const n = desk.paneEls.get(q.id);
        if (n) desk.settle(n, q);
      }
    settleFrames();
    desk.codeCard?.reseat();
    desk.devCard?.reseat();
    if (did && p) desk.stepIs = { says: `${did} “${short(desk.titleOf(p))}”` };
    return true;
  }
  /**
   * Bring a custom card to its comfortable size: what its code says (hetu.size), or enough for what's in it. When its page has opened, that's for one
   * whose size nobody chose (fits, layout.js), once for each version of its code. A card's first time, it gets that size and those Hetu placed as
   * well make room. Later, and with cards somebody sized round it, it only takes room that's free. asked: from its menu or its corner, so it
   * always gets that size. Answers whether it changed, or null when it's kept from agents.
   */
  const sizing = new Set(); // the cards waiting for that, or at it
  let fitLine = Promise.resolve(); // one after the other, since one that grows can move the next
  function fitMade(id, { asked = false } = {}) {
    if (sizing.has(id) || !(asked ? mayFit(id) : fitsAnew(id))) return Promise.resolve(false);
    sizing.add(id);
    const done = fitLine
      .then(() => (asked || fitsAnew(id) ? fitNow(id, asked) : false))
      .catch((e) => {
        console.error(e);
        return false;
      })
      .finally(() => sizing.delete(id));
    fitLine = done;
    return done;
  }
  /** The card, when its size can change now. */
  const mayFit = (id) => {
    const p = paneById(id);
    return p?.app === 'made' &&
      !PHONE.matches &&
      !S.focused &&
      !S.deckOpen &&
      !p.collapsed &&
      !p.frozen &&
      !fixed(id) &&
      !behindOf(id) &&
      !coverOf(board().layout, p) &&
      !document.body.classList.contains('dragging')
      ? p
      : null;
  };
  const fitsAnew = (id) => {
    const p = mayFit(id);
    return !!p && p.fits !== undefined && p.fits < (desk.made.here?.versionOn(id) || 0);
  };
  /** Whether agents may see what's in a custom card. The board is saved first, since the server goes by its cords. */
  async function openToAgents(id) {
    return (await settled()) && (await desk.made.open(id)) === true;
  }
  async function fitNow(id, asked) {
    // A card that's kept from agents keeps its size: board_get tells that, and here the card's own code would choose it.
    if (!mayFit(id) || !(await openToAgents(id))) return null;
    const p = mayFit(id),
      node = desk.paneEls.get(id),
      still = () => node.classList.remove('settling'); // measured at its size, and not on the way there
    if (!p || !node) return false;
    still();
    const l = await desk.made.lacks(id);
    if (!l || mayFit(id) !== p) return false;
    const { w: w0, h: h0 } = p,
      was = roomNow(id),
      fresh = p.fits === 0,
      up = (v) => Math.ceil(v / GRID) * GRID,
      now = { w: w0, h: h0 };
    const show = ({ w, h }) => {
      still();
      node.style.width = `${w}px`;
      node.style.height = `${h}px`;
      node.style.setProperty('--full-w', `${w - 2}px`);
      node.style.setProperty('--full-h', `${h - 42}px`);
    };
    /** Try it at a size, only on the page, so that no save has it, and hear what it lacks there. Null when they have taken it in their hands, or its page is gone. */
    const at = async (size) => {
      Object.assign(now, {
        w: Math.max(narrowest(p), Math.min(1200, size.w)),
        h: Math.max(MIN_H, Math.min(1200, size.h)),
      });
      show(now);
      await new Promise((go) => setTimeout(go, 60)); // until its page has the new size
      const r = await desk.made.lacks(id);
      return mayFit(id) === p &&
        p.w === w0 &&
        p.h === h0 &&
        parseFloat(node.style.width) === now.w &&
        parseFloat(node.style.height) === now.h
        ? r
        : null;
    };
    const back = (say = false) => {
      const q = paneById(id);
      if (q && desk.paneEls.get(id) === node) {
        desk.place(node, q);
        desk.drawCordsSoon();
      }
      return say;
    };
    // Its code's word first. It only makes a card smaller from the size every card starts at, or when they ask.
    const says = (own, side) =>
        own && (asked || own > side || (fresh && w0 === VIDEO_W && h0 === VIDEO_H)) ? up(own) : side,
      own = { w: says(l.size.width, w0), h: says(l.size.height, h0) };
    let lacks = own.w === w0 && own.h === h0 ? l : await at(own);
    if (!lacks) return back();
    for (let i = 0; i < 4; i++) {
      const had = { ...now },
        more = {
          w: lacks.w ? Math.max(had.w, Math.min(FIT_W, up(had.w + lacks.w))) : had.w,
          h: lacks.h ? Math.max(had.h, Math.min(FIT_H, up(had.h + lacks.h))) : had.h,
        };
      if (more.w === had.w && more.h === had.h) break;
      const then = await at(more);
      if (!then) return back();
      // Where more room didn't help, it's given back.
      const give = { w: more.w > had.w && then.w >= lacks.w, h: more.h > had.h && then.h >= lacks.h };
      lacks = { w: give.w ? 0 : then.w, h: give.h ? 0 : then.h };
      if ((give.w || give.h) && !(await at({ w: give.w ? had.w : now.w, h: give.h ? had.h : now.h }))) return back();
    }
    // Something may have reached it meanwhile.
    const best = { ...now };
    if (!(await openToAgents(id))) return back(null);
    if (mayFit(id) !== p || p.w !== w0 || p.h !== h0) return back();
    const b = board();
    Object.assign(p, best);
    let moves = null;
    if (!asked && stable() && (best.w > w0 || best.h > h0)) {
      if (fresh) {
        const to = madeRoom(b.layout, { id, was, avoid: heroRoom() });
        if ([...to.keys()].every((k) => paneById(k)?.fits !== undefined)) moves = to;
      }
      if (!moves) {
        Object.assign(p, { w: Math.min(w0, best.w), h: Math.min(h0, best.h) });
        Object.assign(p, freeRoom(b.layout, id, best, heroRoom()));
      }
    }
    if (p.fits !== undefined) p.fits = desk.made.here.versionOn(id);
    desk.made.sized(id, best.w, best.h);
    const changed = p.w !== w0 || p.h !== h0;
    for (const [k, to] of moves || []) {
      const q = paneById(k),
        n = desk.paneEls.get(k);
      Object.assign(q, to);
      if (n) desk.settle(n, q);
    }
    if (changed && !moves) makeWay(id, { was, did: asked ? 'resized' : null });
    if (!changed) back();
    else {
      desk.settle(node, p);
      settleFrames();
      desk.codeCard?.reseat();
      desk.devCard?.reseat();
    }
    if (!asked) notHers(() => touch(b));
    else if (changed) touch(b);
    return changed;
  }
  const FIT_W = 720,
    FIT_H = 624; // the most a card gets for what's in it, when its code doesn't say
  /** From the menu, or a double-click on the corner. */
  async function fitThese(ids) {
    if (held(ids[0])) return;
    const all = [];
    for (const id of ids) all.push(await fitMade(id, { asked: true }));
    const shut = all.filter((x) => x === null).length,
      name = paneById(ids[0]) ? `“${short(desk.titleOf(paneById(ids[0])))}”` : 'It';
    if (shut)
      flash(
        ids.length > 1
          ? `${shut === 1 ? 'One of them keeps its size: it holds' : `${shut} of them keep their size: they hold`} what agents can’t see, and the size could tell.`
          : `${name} keeps its size: it holds what agents can’t see, and the size could tell. Pull its corner instead.`,
      );
    else if (!all.some(Boolean))
      flash(ids.length > 1 ? 'They already have a comfortable size.' : `${name} already has a comfortable size.`);
  }
  const fitItem = (ids) => {
    const all = ids
      .map(paneById)
      .filter((x) => x?.app === 'made' && !x.collapsed && !coverOf(board().layout, x))
      .map((x) => x.id);
    return !all.length || PHONE.matches || S.focused || S.deckOpen
      ? null
      : {
          fix: true,
          label: all.length > 1 ? `Give these ${all.length} a comfortable size` : 'Give it a comfortable size',
          icon: 'card',
          onSelect: () => fitThese(all),
        };
  };
  /** After cords or cards changed, and before the board is saved: a webcam whose picture the next card shows now folds to its bar, and opens again once none does (shown.js). was: cordsNow() before. */
  const cordsNow = () => {
    const { panes, cables } = board().layout;
    return { panes: [...panes], cables: [...cables] };
  };
  function showOnce(was) {
    if (stable() || desk.others || PHONE.matches || S.focused) return;
    const l = board().layout;
    for (const [id, to] of foldsAfter(was, l)) {
      const p = paneById(id),
        node = desk.paneEls.get(id),
        room = roomNow(id);
      if (!node || fixed(id)) continue;
      if (to) p.collapsed = to;
      else {
        delete p.collapsed;
        desk.raise(id);
      }
      desk.settle(node, p);
      if (!coverOf(l, p)) makeWay(id, { was: room, tall: true });
      settleFrames();
    }
  }
  /** Where a card put into a cord stands: right under the one that feeds it, and what it feeds goes on down. room: what's between the two now. */
  function underFeeder(cord) {
    const l = board().layout,
      [a, z] = [cord.from, cord.to].map((id) => {
        const q = paneById(id);
        return coverOf(l, q) || q;
      }),
      end = (q) => {
        const r = roomNow(q.id);
        return r.y + r.h;
      };
    if (stable() || PHONE.matches || parentOf(l, a) !== parentOf(l, z) || roomNow(z.id).y < end(a)) return null;
    return { x: roomNow(z.id).x, y: Math.ceil(end(a) / GRID + 2) * GRID, room: roomNow(z.id).y - end(a) };
  }
  const tooTight = (at, h) => !!at?.under && at.under.room < h + 4 * GRID;
  /** Close these cards as one step, a stack with what's in it. When one is sensitive the check comes first, and without it none is closed.
   *  Several, a stack, or with `tell` a single one too: a bar says so, with a way back. */
  async function closeCards(ids, tell = false) {
    if (!tell && ids.length === 1 && !(isFolder(paneById(ids[0])) && !isBoardCard(paneById(ids[0]))))
      return removePane(ids[0]);
    if (held(ids[0])) return;
    const all = closedWith(board().layout, ids),
      open = S.current;
    for (const id of all) {
      const p = paneById(id);
      if (p && locked(p) && !(await unlockFor(p))) return;
    }
    const go = S.current === open ? all.filter(paneById) : [];
    if (!go.length || held(go[0])) return;
    for (const id of go) if (paneById(id)) removePane(id);
    if (PHONE.matches) return;
    endUndo();
    const step = desk.steps?.top(boardsHere());
    fill(
      ui.undo,
      el('span', { role: 'status' }, `${go.length} card${go.length === 1 ? '' : 's'} closed`),
      iconButton('undo', 'Bring back (Ctrl or ⌘ and Z)', () => {
        endUndo();
        if (desk.steps?.top(boardsHere()) === step) takeStep(false);
        else flash('More was changed since. Undo beside the zoom goes back step by step.');
      }),
    );
    ui.undo.hidden = false;
    fleeting(ui.undo, 8000, () => {
      if (!desk.undoIds.length) ui.undo.hidden = true;
    });
  }
  function removePane(id) {
    if (held(id)) return;
    if (locked(paneById(id)))
      return unlockFor(paneById(id)).then((ok) => {
        if (ok && paneById(id)) removePane(id);
      });
    if (desk.undoIds.includes(id)) endUndo();
    sfx('close');
    const b = board(),
      had = cordsNow(),
      gone = (x) => x === id || isUnder(x, id); // a board card goes with what's laid out in it; the board is kept
    if (paneById(id)?.app === 'browser') desk.page.remove(id);
    if (desk.filed.here) for (const x of b.layout.panes) if (x.app === 'file' && gone(x.id)) desk.filed.gone(x.id);
    keyOff(b.layout.cables.filter((c) => gone(c.from)));
    const past = closing(b.layout, id);
    const nodes = [...desk.paneEls].filter(([x]) => gone(x)),
      left = coverOf(b.layout, paneById(id)) ? [] : roomsRound(id);
    b.layout.panes = b.layout.panes.filter((p) => !gone(p.id));
    b.layout.deck = b.layout.deck.filter((x) => !gone(x));
    b.layout.cables = b.layout.cables.filter((c) => !gone(c.from) && !gone(c.to));
    for (const c of past) if (!refusal(b.layout, c)) b.layout.cables = plugged(b.layout, c);
    desk.selected.delete(id);
    showSelected();
    dropEmptyFolders();
    const hole = left.find((x) => !x.home || paneById(x.home));
    if (hole) makeWay(hole.id, hole); // a stack goes with its last card
    if (S.focused?.id === id) S.focused = null;
    showOnce(had);
    touch(b);
    keepLive();
    if (S.deckOpen === id) closeDeckView();
    if (desk.leaf && gone(desk.leaf.id)) desk.leaf.close(false);
    for (const [x, node] of nodes) {
      node.classList.add('leaving');
      setTimeout(() => node.remove(), PHONE.matches ? 0 : 200);
      desk.paneEls.delete(x);
    }
    settleAll();
    desk.showEmpty();
    desk.drawCords();
    flowSoon();
    desk.key.show();
    if (nodes.length > 1) renderTabs(); // a board that's a card nowhere now has its tab again
  }

  return {
    roomNow,
    makeWay,
    fitMade,
    fitThese,
    fitItem,
    cordsNow,
    showOnce,
    underFeeder,
    tooTight,
    closeCards,
    removePane,
  };
}
