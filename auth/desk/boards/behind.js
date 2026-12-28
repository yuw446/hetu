// Boards that go on in the background: which do, what they keep running, and hearing what happened there. What may is in switches.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { flowing } from './layers.js';
import { api, OPEN, stateWith } from '../shared/api.js';
import { SYSTEM } from '../cards/system-rules.js';
import { isBoardCard } from './nest.js';
import { goingOn, MOST_BEHIND } from './switches.js';
import { icon } from '../shared/icons.js';
import { openMenu } from '../shared/menu.js';
import { modes } from '../settings/modes.js';

export function makeBehind(desk) {
  const { el, takesItem, PLAIN_BOARD, S, its, relay, flash, keepLive, flowSoon, isSensitive } = desk;
  // ---------- boards that go on in the background (what may is in switches.js) ----------
  /** Those they left with "Run in background" on: a board's id → { stage, whole, panes, cables, cut, els, seen }. The cards that go on stay in the page as they
   *  are, out of sight, since a frame that's moved loads again. whole: the board as it's saved, which says what reaches a card. panes, cables: the part that goes on.
   *  seen: the newest version of it that was looked at. The oldest comes first. Nothing here writes to the board: a card keeps only its own (made.js). */
  const behind = new Map(),
    MOVED = new Set(['x', 'y', 'w', 'h', 'folder', 'collapsed']);
  /** The boards they chose, for them and on this device only: nothing an agent or a file brings can turn it on. */
  const goesAt = () => `hetu-goes-on:${S.email}`,
    goesOn = () => {
      if (modes.on('goOn')) return modes.board() ? [modes.board()] : []; // a mode's one board, in place of those they chose
      try {
        const x = JSON.parse(localStorage.getItem(goesAt()));
        return Array.isArray(x) ? x : [];
      } catch {
        return [];
      }
    };
  function letGoOn(id, on) {
    if (modes.on('goOn')) {
      modes.runs(on ? id : '');
      return drawTabs();
    }
    try {
      localStorage.setItem(
        goesAt(),
        JSON.stringify([...goesOn().filter((x) => x !== id && its(x)), ...(on ? [id] : [])]),
      );
    } catch {}
    if (!on) endBehind([id]);
    drawTabs();
  }
  /** The tabs list what runs (shelf.js). */
  const drawTabs = () => desk.tabs && !desk.ui.bar.querySelector('.tab-input') && desk.tabs.draw();
  modes.hear(() => {
    const stay = goesOn();
    endBehind([...behind.keys()].filter((id) => !stay.includes(id)));
    drawTabs();
  });
  /** Turned off in another tab or window: what runs here stops too, as the switch says. */
  addEventListener('storage', (e) => {
    if (e.key !== goesAt()) return;
    endBehind([...behind.keys()].filter((id) => !goesOn().includes(id)));
    drawTabs();
  });
  const behindOf = (id) => {
    if (behind.size) for (const b of behind.values()) if (b.els.has(id)) return b;
    return null;
  };
  /** Whether both cards run on the same board: one in the background gives nothing to the open one, nor takes from it. */
  const meets = (a, b) => !behind.size || behindOf(a) === behindOf(b);
  /** The boards no agent may see or change, as the server says: they stop when they're left. Until that's known, none goes on. */
  const isShut = (id) => id === SYSTEM || !(OPEN || S.home || (S.shut && !S.shut.includes(id)));
  const goOnItem = (b) =>
    isShut(b.id)
      ? null
      : {
          label: 'Run in background',
          icon: 'keeps',
          stays: true,
          get checked() {
            return goesOn().includes(b.id);
          },
          onSelect: () => letGoOn(b.id, !goesOn().includes(b.id)),
        };
  /** What of a board may go on. runs(p): whether that card does now. */
  const partOf = (l, runs) => {
    const sounds = l.panes.some((p) => p.app === 'volume' && desk.synth.loud(p.id) != null);
    return goingOn(
      l,
      (p) => !isSensitive(p) && !takesItem(p) && runs(p),
      (p) => p.app === 'made' || (p.app === 'volume' && sounds) || (p.app === 'pd' && desk.pd.hasSound(p.id)),
    );
  };
  /** What goes on of the board they're on, were they to leave it now: { whole, panes, … }, or null. */
  function whatGoesOn(s) {
    if (!its(s.id) || !goesOn().includes(s.id) || isShut(s.id) || s.parts.size > 1) return null; // no board cards: their cards go by other names here
    const whole = flowing(s.layout),
      on = partOf(whole, (p) => {
        const node = desk.paneEls.get(p.id);
        return !!node?.isConnected && !node.matches('.recording') && (p.app !== 'made' || !!desk.made.here?.goes(p.id));
      });
    return on && { whole, ...on };
  }
  /** Another board is open now. This one stops, all but what goes on. */
  function stepAway(s) {
    const on = whatGoesOn(s);
    if (!on) return;
    const els = new Map(on.panes.map((p) => [p.id, desk.paneEls.get(p.id)]));
    for (const node of els.values()) {
      if (node.contains(document.activeElement)) document.activeElement.blur();
      node.inert = true;
      node.classList.remove('viewed', 'settling');
      node.classList.add('tucked', 'behind');
    }
    behind.set(s.id, { stage: s, ...on, els, seen: its(s.id).version });
    desk.moves++;
    if (behind.size > MOST_BEHIND) {
      const [first] = behind.keys();
      flash(`“${its(first)?.name || 'A board'}” stopped: ${MOST_BEHIND} boards at most run in the background.`);
      drop(first);
    }
  }
  /** A board in the background may have been changed, here or elsewhere. l: how it's saved now. A card that's gone, is another one now or may no longer go on stops at once. */
  function lookAgainAt(id, l = its(id)?.layout) {
    const b = behind.get(id);
    if (!b) return;
    const had = new Map(b.panes.map((p) => [p.id, p])),
      sameCard = (p, was) =>
        p.app === was.app &&
        p.made === was.made &&
        (p.app !== 'pd' ||
          [...new Set([...Object.keys(p), ...Object.keys(was)])].every(
            (k) => MOVED.has(k) || k === 'value' || JSON.stringify(p[k]) === JSON.stringify(was[k]),
          ));
    const whole = l && flowing(l),
      on =
        whole && !isShut(id)
          ? partOf(whole, (p) => b.els.has(p.id) && had.has(p.id) && sameCard(p, had.get(p.id)))
          : null;
    if (!on) {
      flash(`“${its(id)?.name || 'A board'}” stopped running in the background.`);
      return endBehind([id]);
    }
    const stay = new Set(on.panes.map((p) => p.id)),
      gone = [...b.els.keys()].filter((x) => !stay.has(x));
    for (const x of gone) {
      b.els.get(x).remove();
      b.els.delete(x);
    }
    Object.assign(b, on, { whole });
    desk.moves++;
    if (gone.length) keepLive();
    flowSoon();
  }
  const lookAgainAll = () => {
    for (const id of [...behind.keys()]) lookAgainAt(id);
  };
  /** A custom card in the background was stopped (made.js). Later, since this is said in the middle of its work. */
  const cardEnded = (id) =>
    queueMicrotask(() => {
      const b = behindOf(id);
      if (!b) return;
      b.els.get(id).remove();
      b.els.delete(id);
      lookAgainAt(b.stage.id, b.whole);
    });
  /** What the server says of the boards that go on. known: those it had before it was asked. later: the open board can't take changes in just now, so what's new is looked at by itself. */
  async function hearBehind(now, known, later) {
    desk.made.here?.heardBacks(now.backs || {}); // before anything else can hold it up: what was taken back stops, here and in the background
    desk.made.here?.turned(now.turns || {});
    S.shut = now.shut || [];
    desk.made.here?.trusts(now.trusts || []);
    desk.sensitive.hear(now.sensitive);
    for (const id of [...behind.keys()])
      if (isShut(id) || (known.has(id) && !now.boards.some((x) => x.id === id))) endBehind([id]);
    if (desk.made.here)
      for (const b of [...behind.values()])
        for (const p of b.panes) if (p.app === 'made' && !now.made[p.made]) cardEnded(p.id);
    const newer = now.boards.filter(
      (x) => x.version > Math.max(behind.get(x.id)?.seen ?? Infinity, its(x.id)?.version || 0),
    );
    if (!later || !newer.length) return;
    const r = await stateWith(newer.map((x) => x.id));
    if (!r.ok) return;
    for (const x of (await r.json()).boards) {
      const b = behind.get(x.id);
      if (b && x.version > b.seen) {
        b.seen = x.version;
        lookAgainAt(x.id, x.layout);
      }
    }
  }
  /** This page isn't signed in any more: nothing goes on in the background, and no custom card listens. */
  function signedOut() {
    endBehind([...behind.keys()]);
    desk.made.here?.signedOut();
    desk.clearSteps(); // it may hold words out of cards
  }
  /** While this tab is hidden only what can stop a board is asked for: a tour or a test is for a page they see. */
  async function watchBehind() {
    const known = saved();
    try {
      const r = await api('/desk/api/changes?quiet', { signal: AbortSignal.timeout(15_000) });
      if (r.status === 401) signedOut();
      else if (r.ok) await hearBehind(await r.json(), known, true);
    } catch {} // offline: the next look finds it
  }
  const saved = () => new Set(S.boards.filter((b) => b.version > 0).map((b) => b.id));
  /** They open a board that went on: its cards are the ones that ran, brought up to date with what was changed elsewhere. */
  function fromBehind(b) {
    // Two boards with a card of the same id can't both run in this page.
    for (const [id, x] of [...behind]) if (id !== b.id && b.layout.panes.some((p) => x.els.has(p.id))) drop(id);
    const was = behind.get(b.id);
    if (!was) return null;
    behind.delete(b.id);
    desk.moves++;
    const s = was.stage,
      { changed, gone } = relay(s);
    s.layout.camera = { ...b.layout.camera };
    const other = changed
      .filter(([p, old]) =>
        [...new Set([...Object.keys(p), ...Object.keys(old)])].some(
          (k) => !MOVED.has(k) && JSON.stringify(p[k]) !== JSON.stringify(old[k]),
        ),
      )
      .map(([p]) => p.id);
    for (const id of [...gone, ...other]) {
      was.els.get(id)?.remove();
      was.els.delete(id);
    } // drawn again, as it is now
    desk.returning = { els: was.els, ids: new Set(was.els.keys()) };
    return s;
  }
  /** The element of a card that went on, to be shown again in this place, or null when it has to be drawn. */
  function hadBefore(p, into) {
    const node = desk.returning?.els.get(p.id);
    if (!node) return null;
    if (node.parentNode !== into) {
      node.remove();
      desk.returning.els.delete(p.id);
      desk.returning.ids.delete(p.id);
      return null;
    } // it ran in the phone's column, or the other way round
    node.inert = false;
    node.classList.remove('behind');
    desk.place(node, p);
    desk.giveEdge(node, p);
    return node;
  }
  function allBack() {
    const r = desk.returning;
    desk.returning = null;
    if (r?.ids.size && desk.made.here) desk.made.back(r.ids);
  }
  /** Take a board's cards out of the background: they end, as when a board is left. */
  function drop(id) {
    const b = behind.get(id);
    if (!b) return;
    behind.delete(id);
    desk.moves++;
    for (const node of b.els.values()) node.remove();
  }
  function endBehind(ids) {
    if (!ids.some((id) => behind.has(id))) return;
    ids.forEach(drop);
    keepLive();
    countBehind();
    drawTabs();
  }
  /** The boards that run, in the order they were chosen: those in the background, and the open one when it will go on. That one is among them from
   *  when it's opened, so that nothing moves under their hand as they go to another. */
  function running() {
    const ends = (p) => ['made', 'volume', 'pd'].includes(p.app),
      stays = (b) =>
        !b.layout.panes.some(isBoardCard) && goingOn(flowing(b.layout), (p) => !isSensitive(p) && !takesItem(p), ends);
    return goesOn().filter((id) => behind.has(id) || (id === S.current && its(id) && !isShut(id) && stays(its(id))));
  }
  /** The button that says how many there are. Down the side they're listed at the top in its place (shelf.js). */
  const runsButton = () =>
    (desk.ui.runs = el(
      'button',
      {
        class: 'tab bar-docs bar-runs',
        type: 'button',
        hidden: true,
        'aria-haspopup': 'menu',
        onclick: () => showBehind(),
      },
      icon('keeps'),
      el('span', { class: 'tab-name' }),
    ));
  function countBehind() {
    const n = behind.size,
      says =
        n === 1 ? `“${its([...behind.keys()][0])?.name}” runs in the background` : `${n} boards run in the background`;
    desk.ui.runs.hidden = !n;
    desk.ui.runs.title = says;
    desk.ui.runs.setAttribute('aria-label', says);
    desk.ui.runs.querySelector('.tab-name').textContent = n === 1 ? '1 board running' : `${n} boards running`;
  }
  function showBehind() {
    const r = desk.ui.runs.getBoundingClientRect(),
      all = [...behind.keys()].map(its).filter(Boolean);
    openMenu(
      r.left,
      r.bottom + 4,
      [
        ...all.flatMap((b) => [
          { label: `Go to ${b.name}`, icon: b.layout.icon || PLAIN_BOARD.icon, onSelect: () => desk.switchBoard(b.id) },
          { label: `Stop ${b.name}`, icon: 'stop', onSelect: () => endBehind([b.id]) },
          'sep',
        ]),
        all.length > 1 ? { label: 'Stop all', icon: 'stop', onSelect: () => endBehind([...behind.keys()]) } : null,
      ],
      { title: 'Running in the background', icon: desk.menuIcon, restore: desk.ui.runs },
    );
  }

  /** The board whose cards are laid out now: the open one, or the one they went into. */
  return {
    behind,
    behindOf,
    meets,
    goOnItem,
    whatGoesOn,
    stepAway,
    lookAgainAt,
    lookAgainAll,
    cardEnded,
    hearBehind,
    signedOut,
    watchBehind,
    saved,
    fromBehind,
    hadBefore,
    allBack,
    endBehind,
    countBehind,
    runsButton,
    running,
  };
}
