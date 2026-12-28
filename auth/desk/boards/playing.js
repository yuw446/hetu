// Play mode: a board that's locked against slips. The rules are in fixed.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { icon, setIcon } from '../shared/icons.js';
import { hearTaps } from '../notes/note-pen.js';
import { api, OPEN } from '../shared/api.js';
import { fleeting } from './fleeting.js';
import { modes } from '../settings/modes.js';
import { makeClamping } from './clamping.js';
import { CHOICES, WORDS, makeFixed, setsIt, usable } from './fixed.js';

export function makePlaying(desk) {
  const {
    PHONE,
    fill,
    el,
    S,
    board,
    its,
    here,
    cacheSave,
    ui,
    stable,
    togglePanel,
    endUndo,
    clearSelected,
    sfx,
    homeOf,
  } = desk;
  // ---------- play mode: a locked board (fixed.js has the rules) ----------
  // Two locks, each kept for this person and board: how a board is made (play mode), and its controls too (clamping.js). On the device they're kept without an account.
  const KEPT = { locked: 'hetu-open:locked', clamped: 'hetu-open:clamped' };
  let clamps = makeFixed();
  const lockOf = (what) => (what === 'clamped' ? clamps : desk.locks);
  const clamping = makeClamping({
    ui,
    here,
    homeOf,
    get clamps() {
      return clamps;
    },
  });
  const isFixed = (id) => desk.locks.has(id) || clamps.has(id) || desk.xrays.hold(id); // X-ray only looks, so it holds the board still in the same way
  /** Whether the open board is locked, or the one this card is on. */
  const fixed = (id = null) => isFixed(here().id) || (!!id && isFixed(homeOf(id)));
  /** The same for something that would change the board: then it says so, and it isn't done. */
  const held = (id = null) => heldBoard(id ? shutBy(id) : here().id),
    refused = (p, change) => fixed(p.id) && setsIt(p, change) && held(p.id);
  let toldFixed = 0;
  function heldBoard(id, says = `Play mode keeps “${its(id)?.name || 'this board'}” as it is`) {
    if (!isFixed(id)) return false;
    const ray = desk.xrays.hold(id),
      tight = clamps.has(id);
    if (tight) says = `The controls on “${its(id)?.name || 'this board'}” are locked`;
    if (ray) says = `X-ray only looks: “${its(id)?.name || 'this board'}” stays as it is`;
    if (performance.now() - toldFixed > 700) sfx('refuse');
    toldFixed = performance.now();
    if (ui.undo.hidden || ui.undo.dataset.fixed !== id) {
      endUndo();
      ui.undo.dataset.fixed = id;
      fill(
        ui.undo,
        el('span', { role: 'status' }, says),
        el(
          'button',
          {
            type: 'button',
            class: 'picked-fold',
            onclick: () => (ray ? desk.xrays.rest() : tight ? setClamped(id, false) : setFixed(id, false)),
          },
          icon(ray ? 'close' : tight ? 'unlock' : 'boardunlock'),
          ray ? 'Turn off X-ray' : tight ? 'Unlock' : 'Edit',
        ),
      );
      ui.undo.hidden = false;
    }
    fleeting(ui.undo, 5000, () => {
      if (ui.undo.dataset.fixed) endUndo();
    });
    return true;
  }
  let toldChoice = false;
  /** They tried to choose cards in play mode, which only moves the view there. It's said once, until they're on another board or play mode begins again. */
  function noChoice(id = null) {
    if (!toldChoice) toldChoice = heldBoard(id ? shutBy(id) : here().id, 'You can’t select cards in play mode');
  }
  function setFixed(id, on) {
    toldChoice = false;
    const all = modes.on('play'); // then it's about this one board in this browser, and nothing to save
    if (all) modes.open(id, !on);
    else desk.locks.set(id, on);
    endUndo();
    clearSelected();
    togglePanel(false);
    desk.nameSockets();
    if (!all) keepFixed();
    showFixed();
    if (!all) saveFixed();
  }
  /** Lock the controls of a board, or unlock them. Then it's as it was before: in play mode, or open for editing. */
  function setClamped(id, on) {
    clamps.set(id, on);
    toldChoice = false;
    endUndo();
    clearSelected();
    togglePanel(false);
    desk.nameSockets();
    keepFixed();
    showFixed();
    saveFixed();
  }
  /** Keep them with what this device remembers, so a board opens locked offline too. */
  function keepFixed() {
    for (const [what, name] of Object.entries(KEPT)) {
      S.settings[what] = lockOf(what).list();
      if (OPEN || S.home)
        try {
          localStorage.setItem(name, JSON.stringify(S.settings[what]));
        } catch {}
    }
    cacheSave();
  }
  async function saveFixed() {
    if (OPEN || S.home || desk.savingFixed) return;
    desk.savingFixed = true;
    try {
      const next = () => Object.keys(KEPT).find((what) => lockOf(what).next());
      for (let what; (what = next());) {
        const [board, on] = lockOf(what).next(),
          r = await api('/desk/api/settings', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ lock: { board, on, ...(what === 'clamped' ? { controls: true } : {}) } }),
          }).catch(() => null);
        if (!r || r.status >= 500) return; // it's locked here, and saved with the next look that gets through
        if (r.ok) lockOf(what).saved(board, on, (await r.json()).settings[what] || []);
        else lockOf(what).drop(board);
        keepFixed();
        showFixed();
      }
    } finally {
      desk.savingFixed = false;
    }
  }
  function hearFixed(ids = [], since, tight = []) {
    if (OPEN || S.home) return;
    if (desk.locks.next() || clamps.next()) return void saveFixed();
    if (since !== desk.locks.turn()) return;
    if ([desk.locks.hear(ids), clamps.hear(tight)].some(Boolean)) {
      keepFixed();
      showFixed();
    }
  }
  function beginFixed() {
    const had = (what) => {
      if (!OPEN && !S.home) return S.settings[what] || [];
      try {
        const ids = JSON.parse(localStorage.getItem(KEPT[what]));
        return Array.isArray(ids) ? ids : [];
      } catch {
        return [];
      }
    };
    const own = makeFixed(had('locked'));
    clamps = makeFixed(had('clamped'));
    desk.locks = {
      ...own,
      has: (id) => (modes.on('play') ? !modes.isOpen(id) : own.has(id)),
      turn: () => own.turn() + clamps.turn(),
    };
  }
  /** A mode was turned on or changed: the board is held or let go, as it says now. */
  let playing = null;
  modes.hear(() => {
    if (!desk.locks || !board()) return;
    const now = JSON.stringify([modes.now(), modes.on('play'), modes.on('xray')]);
    if (now !== playing) {
      playing = now;
      const ray = rayOn;
      rayOn = '';
      if (ray && desk.xrays(ray) && !modes.on('xray')) desk.endXray(); // the mode opened it, so it goes with it
      toldChoice = false;
      endUndo();
      clearSelected();
      if (isFixed(here().id)) togglePanel(false);
      desk.nameSockets();
    }
    showFixed();
  });
  /** With X-ray in the mode it opens on each board they go to. Turned off by hand, it stays off until the next one. A phone has no room for it beside the board. */
  let rayOn = '',
    rayWaits = false;
  function keepRay() {
    if (!modes.on('xray')) return void (rayOn = '');
    if (rayWaits || rayOn === here().id || PHONE.matches) return;
    rayWaits = true;
    setTimeout(() => {
      rayWaits = false; // after the board is drawn
      if (!modes.on('xray') || !board() || rayOn === here().id) return;
      const x = desk.xrays() ? null : desk.xrayItem(here().id);
      if (x?.disabled) return;
      rayOn = here().id;
      x?.onSelect('mode');
    });
  }
  /** Show it: the button filled in, and on the cards nothing that only changes them. */
  function showFixed() {
    if (!board()) return;
    if (fixed()) {
      clearSelected();
      desk.endTrace();
    } // no card is singled out in play mode
    const tight = clamps.has(here().id),
      on = tight || desk.locks.has(here().id),
      says = tight
        ? 'The controls are locked. Press to unlock them'
        : on
          ? 'Play mode is on. Press to edit the board'
          : 'Play mode: use the board without changing it by mistake';
    for (const node of [ui.stage, ui.deck]) node.classList.toggle('fixed', on);
    for (const b of [ui.add, ui.zoom.querySelector('[data-act="tidy"]')]) {
      b.classList.toggle('resting', fixed());
      if (fixed()) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    }
    clamping.show();
    setIcon(ui.fix, tight ? 'lock' : on ? 'boardlock' : 'boardunlock', tight ? 'Controls locked' : 'Play mode', says);
    ui.fix.setAttribute('aria-pressed', String(on));
    const worn = on && PHONE.matches; // no room there for a second button beside the board's name: the gear wears the lock, and its menu has it
    setIcon(
      ui.setUp,
      worn ? (tight ? 'lock' : 'boardlock') : 'gear',
      worn ? `Board settings. ${tight ? 'The controls are locked' : 'Play mode is on'}` : 'Board settings',
    );
    ui.setUp.classList.toggle('worn', worn);
    if (!fixed()) for (const field of document.querySelectorAll('[data-held]')) letWrite(field);
    for (const note of document.querySelectorAll('.pane .notes')) note.showHeld?.();
    const spot = `${S.current} ${board().inside || ''}`;
    if (desk.heldOn !== spot) {
      desk.heldOn = spot;
      toldChoice = false;
      desk.holdKeys?.letGo();
    } // another board: what was held was for the last one
    desk.holdKeys?.check();
    desk.showXray();
    desk.fitEdges(); // the borders close where a socket goes away
    closeUp();
    keepRay();
  }
  /** In play mode the sockets in use close up, to the left and up a card's side, where the others are out of sight. */
  const closed = () => (desk.locks.has(here().id) || clamps.has(here().id)) && !PHONE.matches && !stable();
  /** Move them there, or back to where they were, with their cords. */
  const closeUp = () => {
    if (board() && desk.drawnClosed !== closed()) desk.drawCords();
  };
  const clampItem = (id) => {
    const on = clamps.has(id);
    return {
      label: on ? 'Unlock the controls' : 'Lock the controls',
      icon: on ? 'unlock' : 'lock',
      onSelect: () => setClamped(id, !on),
    };
  };
  /** The way in and out of play mode. While the controls are locked, the way out is to unlock them. */
  const lockItem = (id) =>
    clamps.has(id)
      ? clampItem(id)
      : desk.locks.has(id)
        ? { label: 'Edit the board', icon: 'boardunlock', onSelect: () => setFixed(id, false) }
        : { label: 'Play mode', icon: 'boardlock', onSelect: () => setFixed(id, true) };
  /** Both, for a board's own menu. */
  const lockItems = (id) => (clamps.has(id) ? [clampItem(id)] : [lockItem(id), clampItem(id)]);
  /** A menu on a locked board: what would change it is grey, or gone when things may move closer together (stable()), and the way to unlock it is there. end: whether that's still to be added. */
  function asFixed(items, id, end = true) {
    if (!isFixed(id)) return items;
    const all = items.map((x) =>
      x?.fix ? { ...x, disabled: true } : x?.items ? { ...x, items: () => asFixed(x.items(), id, false) } : x,
    );
    return [
      ...(stable() ? all : usable(all)),
      ...(end ? ['sep', desk.xrays.hold(id) ? desk.xrayItem(id) : lockItem(id)] : []),
    ];
  }
  /** Which board stands in the way of changing this card: its own, or the open one that shows it. */
  const shutBy = (id) => (isFixed(homeOf(id)) ? homeOf(id) : here().id);
  /** How a note on a card is held (notes/note-held.js). The pencil goes with play mode only: locked controls and X-ray keep every hand off. */
  const noteHold = (id) => ({
    is: () => fixed(id),
    refuse: () => held(id),
    mayPen: () => fixed(id) && !clamping.clamped(id) && ![here().id, homeOf(id)].some((b) => desk.xrays.hold(b)),
  });
  /** Words in a setting can still be read, scrolled and copied. A tablet's keyboard stays away meanwhile. */
  function holdWords(field) {
    if ('held' in field.dataset) return;
    field.dataset.held = field.getAttribute('inputmode') || '';
    field.setAttribute('inputmode', 'none');
  }
  function letWrite(field) {
    const was = field.dataset.held;
    delete field.dataset.held;
    if (was) field.setAttribute('inputmode', was);
    else field.removeAttribute('inputmode');
  }
  /** The settings on the cards of a locked board take no press and no key. */
  function guardFixed() {
    clamping.guard(held);
    hearTaps();
    const on = (type, hear) =>
      ui.stage.parentNode.addEventListener(
        type,
        (e) => {
          if (e.target.closest?.('.pane') && !e.target.closest('.talk') && fixed(e.target.closest('.pane').dataset.id))
            hear(e, e.target.closest('.pane').dataset.id);
        },
        true,
      );
    const no = (e, id) => {
      e.preventDefault();
      e.stopPropagation();
      held(id);
    };
    // The choices let a press through (desk.css), so no list opens anywhere: what was under it is told by its place.
    on('pointerdown', (e, id) => {
      const words = e.target.closest(WORDS);
      if (words) return holdWords(words);
      const under = (n) => {
        const r = n.getBoundingClientRect();
        return (
          r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
        );
      };
      if (
        !e.target.closest('.pane-bar, .port, button, a, input, textarea') &&
        [...e.target.closest('.pane').querySelectorAll(CHOICES)].some(under)
      )
        held(id);
    });
    on('focusin', (e) => {
      const words = e.target.closest(WORDS);
      if (words) holdWords(words);
    });
    on('click', (e, id) => {
      if (e.target.closest(CHOICES)) return no(e, id);
      const l = e.target.closest('label')?.control;
      if (l?.matches(CHOICES)) {
        e.preventDefault();
        if (!e.target.closest('button')) held(id);
      }
    });
    on('keydown', (e, id) => {
      if (e.target.matches(CHOICES) && !e.metaKey && !e.ctrlKey && !['Tab', 'Escape', 'Shift'].includes(e.key))
        no(e, id);
    });
    for (const type of ['beforeinput', 'paste', 'cut', 'drop'])
      on(type, (e, id) => {
        if (e.target.closest(WORDS) || e.target.matches(CHOICES)) no(e, id);
      });
  }

  return {
    isFixed,
    fixed,
    held,
    refused,
    heldBoard,
    noChoice,
    hearFixed,
    beginFixed,
    showFixed,
    closed,
    closeUp,
    lockItems,
    asFixed,
    shutBy,
    noteHold,
    clamping: {
      clamped: clamping.clamped,
      hear: clamping.hear,
      guard: guardFixed, // both locks' own
      refuse: (id) => clamping.clamped(id) && held(id),
      /** The padlock: it unlocks the controls where they're locked, and else turns play mode on or off. */
      press: () => {
        const id = here().id;
        if (clamps.has(id)) setClamped(id, false);
        else setFixed(id, !desk.locks.has(id));
      },
    },
  };
}
