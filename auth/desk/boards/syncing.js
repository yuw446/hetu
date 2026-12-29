// Saving the boards, and taking in what changed elsewhere: on another device, or by an agent through Hetu's MCP.
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { keepWith } from '../shared/whose.js';
import { friends } from '../friends/friends.js';
import { KEY_IN, STEPS, dropControls, sameNotes } from '../cords/patch.js';
import { merge, joinSaved, startUndone } from './merge.js';
import { coverOf, isFolder, OUT } from './folder.js';
import { api, OPEN, stateWith } from '../shared/api.js';
import { get } from '../shared/parts.js';
import { tellOffline } from './offline.js';
import { heard as hearNewer } from '../custom/newer.js';
import { linking } from './linking.js';
import { inPlace } from '../cards/system-rules.js';
import { LAYOUT_VERSION } from './layout.js';
import { compose, partsOf, isBoardCard, ownId } from './nest.js';
import { safe } from '../settings/safe.js';
import { asSaved } from './sensitive.js';
import { atRest as restOf, onLeaving, savedFirst } from './rest.js';
import { hearing, inTurn, makeSaves } from './hearing.js';
import { aboutToChange, partsOf as changedIn, showChangesOn } from './changed.js';
import { changedAway, changedBy, unshown } from '../cords/lately.js';

export function makeSyncing(desk) {
  const {
    showTheme,
    PHONE,
    S,
    dirty,
    board,
    its,
    behind,
    lookAgainAt,
    hearBehind,
    signedOut,
    watchBehind,
    saved,
    cacheSave,
    renderTabs,
    placeTabs,
    flash,
    redraw,
    hearFixed,
    showHowto,
    keepLive,
    flowSoon,
    showList,
    showCards,
    showInside,
    showSelected,
    fillWithFocused,
    unfocus,
    showWorking,
    hearWishes,
    arrange,
    closeDeckView,
    boardWith,
  } = desk;
  showChangesOn({
    get paneEls() {
      return desk.paneEls;
    },
    stands: (id) => {
      const l = board()?.layout,
        p = l?.panes.find((x) => x.id === id);
      return p ? desk.paneEls.get(coverOf(l, p)?.id || id) : null;
    },
    made: () => desk.made.here,
  });
  // ---------- saving ----------
  /** Do this with the board as it is under a card that fills the window (rest.js). */
  const atRest = (does) =>
    S.focused?.board === board()?.id && board() ? restOf(board().layout, S.focused, does) : does();
  /** The same for what lays the board out again: the card fills the window once more afterwards, in the place it may have been given meanwhile. */
  function drawnAtRest(does) {
    const f = S.focused;
    if (!f || f.board !== board().id) return does();
    const find = () => board().layout.panes.find((p) => p.id === f.id),
      was = find();
    if (was) Object.assign(was, f.rect);
    board().layout.camera = f.cam;
    S.focused = null;
    try {
      return does();
    } finally {
      const p = find();
      f.cam = board().layout.camera;
      if (p) f.rect = { x: p.x, y: p.y, w: p.w, h: p.h };
      S.focused = f;
      if (p || f.id === desk.CODE) fillWithFocused();
      else unfocus(); // taken off the board elsewhere
    }
  }
  /** Something changed: on the page (the open board, or one of those on it), or on a board as it's saved. */
  function touch(b = board()) {
    if (!b) return;
    dropControls(b.layout);
    atRest(() => {
      if (b.parts) gather(b);
      else soil(b.id);
    });
    if (behind.has(b.id)) lookAgainAt(b.id);
    if (S.focused) {
      S.focused.late = true;
      cacheSave();
      flushSoon();
      return;
    } // the page is laid out again on unfocus
    desk.noteStep();
    refresh();
    cacheSave();
    flushSoon();
  }
  const edits = new Map(); // a board's id → how many times it was changed here
  function soil(id) {
    dirty.add(id);
    desk.soiled.add(id);
    edits.set(id, (edits.get(id) || 0) + 1);
  }
  /** Remember how each board on the page is, to tell later which of them changed here. */
  function mark(s) {
    for (const [way, l] of partsOf(s.layout, s.parts, s.inside))
      s.parts.get(way).mark = JSON.stringify({ ...l, camera: null });
  }
  /** Bring what changed on the page to the boards it changed on, the innermost first. moved: also where they're looking. */
  function gather(s, moved = true) {
    for (const [way, l] of [...partsOf(s.layout, s.parts, s.inside)].reverse()) {
      const part = s.parts.get(way),
        now = JSON.stringify({ ...l, camera: null }),
        b = its(part.board);
      if (!moved) l.camera = part.was.camera;
      if (!b || (now === part.mark && JSON.stringify(l.camera) === JSON.stringify(part.was.camera))) continue;
      // Changed meanwhile through another card of the same board, or on another device: both are kept.
      if (b.layout === part.was) {
        b.layout = part.was = l;
        part.mark = now;
      } else b.layout = merge(part.was, l, b.layout); // (refresh lays it out)
      soil(b.id);
    }
  }
  /** Lay the open board out again as its boards are now. Cards that stay are the same objects, since those on the page hold on to
   *  them. Answers what's different: { gone, changed, added, cords, wired }. */
  function relay(s, inside = s.inside) {
    const next = compose(S.boards, s.id, inside),
      l = s.layout,
      had = new Map(l.panes.map((p) => [p.id, p])),
      cords = new Map(l.cables.map((c) => [desk.cordKey(c), c]));
    const changed = [],
      added = [],
      same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
    const panes = next.layout.panes.map((n) => {
      const h = had.get(n.id);
      if (!h) {
        if (n.id !== OUT) added.push(n);
        return n;
      }
      if (n.id === OUT || [...new Set([...Object.keys(h), ...Object.keys(n)])].every((k) => same(h[k], n[k]))) return h;
      const was = structuredClone(h);
      for (const k of Object.keys(h)) if (!(k in n)) delete h[k];
      Object.assign(h, n);
      changed.push([h, was]);
      return h;
    });
    const cables = next.layout.cables.map((c) => {
      const h = cords.get(desk.cordKey(c));
      return h && sameNotes(h, c) ? h : c;
    });
    const now = new Set(panes.map((p) => p.id)),
      other = cables.length !== l.cables.length || cables.some((c) => !l.cables.includes(c)),
      { camera } = l;
    const keys = new Set(cables.map(desk.cordKey)),
      wired = [
        ...cables.filter((c) => !cords.has(desk.cordKey(c))),
        ...l.cables.filter((c) => !keys.has(desk.cordKey(c))),
      ];
    for (const k of ['icon', 'colour']) delete l[k];
    Object.assign(l, next.layout, { panes, cables, camera });
    Object.assign(s, { parts: next.parts, inside: next.inside });
    mark(s);
    return {
      gone: [...had.keys()].filter((id) => id !== OUT && !now.has(id)),
      changed,
      added,
      cords: other,
      wired,
    };
  }
  /** whose: 'theirs' for what changed elsewhere and 'mine' for an undo, which are marked (changed.js).
   *  Show what changed on the boards of the page. Most have no board card, and then a change made here is there already. */
  function refresh(whose = '') {
    const s = desk.stage;
    if (
      !s ||
      s.id !== board()?.id ||
      !desk.ui.world ||
      (s.parts.size === 1 && s.parts.get('').was === its(s.id).layout && !s.layout.panes.some(isBoardCard))
    )
      return;
    const was = s.inside,
      news = relay(s);
    if (news.gone.length || news.changed.length || news.added.length || news.cords) showChanges(news, whose);
    if (s.inside !== was) showInside(was); // the card they were in is gone
  }
  const { flush, flushSoon } = makeSaves(desk, send);
  async function send() {
    desk.unsent = false;
    for (const id of [...dirty]) {
      const b = S.boards.find((x) => x.id === id);
      const n = edits.get(id);
      if (b && !(await push(b))) {
        desk.unsent = true;
        break;
      }
      if (edits.get(id) === n) dirty.delete(id);
      else flushSoon(); // it changed again while it was sent   // in order: a chain card's board goes ahead of the board it's on
    }
    cacheSave();
    setOffline(dirty.size > 0 && !navigator.onLine);
  }
  /** Save now, and answer whether the server has every board as it is here. */
  async function settled() {
    for (let i = 0; dirty.size && i < 3; i++) {
      clearTimeout(desk.saveTimer);
      await flush().catch(() => {});
      if (desk.unsent) break;
    }
    return !dirty.size && !S.boards.some((b) => turnedDown.has(b.id));
  }
  keepWith(() => settled().then((ok) => ok || Promise.reject(new Error('A board isn’t saved yet.'))));
  /** Before a run: the boards on the page, which it goes by, are saved. '' or why it can't start. */
  async function readyToRun() {
    const no = await savedFirst({
      mine: () => [...new Set([...[...(desk.stage?.parts?.values() || [])].map((x) => x.board), board().id])],
      dirty,
      refused: turnedDown,
      flush: async () => {
        clearTimeout(desk.saveTimer);
        try {
          await flush();
        } catch {
          return false;
        }
        return !desk.unsent;
      },
    });
    if (dirty.size) flushSoon();
    return no;
  }
  /** Boards whose last save the server refused for good: it has them as they were. */
  const turnedDown = new Set();
  /** The yeses of cords from Key cards plugged in here and not saved yet: a board's id → [{ via, card, key, stamp }]. They go with the board's next save. */
  const yeses = new Map();
  async function push(b, again = true) {
    const yes = (yeses.get(b.id) || []).filter(
      (y) =>
        b.layout.cables.some((c) => c.in === KEY_IN && c.from === y.via && c.to === y.card) &&
        b.layout.panes.find((p) => p.id === y.via)?.key === y.key,
    );
    try {
      const r = await api(`/desk/api/boards/${encodeURIComponent(b.id)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: atRest(() =>
          JSON.stringify({
            name: b.name,
            position: b.position,
            layout: b.layout,
            version: b.version,
            ...(b.ai ? { ai: b.ai } : {}),
            ...(yes.length ? { keys: yes } : {}),
          }),
        ),
        signal: AbortSignal.timeout(20_000),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        turnedDown.delete(b.id);
        desk.ai.here?.savedAs(b.base, j.board.layout);
        Object.assign(b, { version: j.board.version, updatedAt: j.board.updatedAt, base: j.board.layout });
        b.layout.v = LAYOUT_VERSION;
        if (JSON.stringify(b.ai) !== JSON.stringify(j.board.ai))
          [b.ai] = [j.board.ai, setTimeout(() => desk.ai.here?.refresh())]; // its first such card took up the choice for everywhere
        if (yeses.has(b.id)) saidYes(b, yes, j.nots);
        return true;
      }
      // This board was changed elsewhere since: another device, or an agent through Hetu's MCP. Both changes are kept.
      if (r.status === 409 && again && j.board) return drawnAtRest(() => absorb(b, j.board)) ? push(b, false) : false;
      if (r.status === 401) {
        location.href = '/';
        return false;
      }
      if (j.cancelled && b.base && again) {
        drawnAtRest(() => putSaved(b));
        return push(b, false);
      } // the rest of what changed is saved
      if ((r.status === 507 || r.status === 413) && j.error) flash(j.error); // this browser's storage is full (local.js), or the board or the desk is
      if (r.status === 429 || r.status < 400 || r.status >= 500) return false; // sent again soon
      turnedDown.add(b.id);
      return true; // refused for good: retrying wouldn't help
    } catch {
      return false;
    } // offline: kept, sent when the browser is back online
  }

  /** A change to a sensitive card wasn't confirmed: those cards are again as they're saved. */
  function putSaved(b) {
    if (desk.stage) gather(desk.stage, false);
    const { layout, back } = asSaved(b.base, b.layout, desk.sensitive.all());
    b.layout = layout;
    desk.steps?.know(b);
    refresh();
    for (const p of [...board().layout.panes])
      if (back.includes(ownId(p.id)) && boardWith(p.id) === b && desk.paneEls.has(p.id)) redraw(p);
    desk.drawCords();
    flash('Not changed, since it wasn’t confirmed that it’s you.');
  }
  /** The server kept these yeses, or said why not. One given while the board was on its way goes with the next save. */
  function saidYes(b, sent, nots = []) {
    const left = yeses
      .get(b.id)
      .filter(
        (y) => !sent.includes(y) && b.layout.cables.some((c) => c.in === KEY_IN && c.from === y.via && c.to === y.card),
      );
    if (left.length) yeses.set(b.id, left);
    else yeses.delete(b.id);
    if (nots.length) flash(nots[0].error);
    desk.keysChanged();
  }

  // ---------- changes made elsewhere: another device, or an agent through Hetu's MCP ----------
  /** Take in a board as it was saved elsewhere, beside what's unsaved here, and show it without redrawing the cards that stay. Answers false while something is being dragged or fills the window: it's tried again soon. */
  function absorb(b, theirs) {
    if (S.focused || document.body.classList.contains('dragging')) return false;
    if (desk.stage) {
      gather(desk.stage, false);
      desk.noteStep();
    }
    const mine = b.layout,
      name = b.name;
    b.layout = joinSaved(b.base, mine, theirs.layout);
    if (startUndone(b.base, mine, b.layout))
      flash('This board changed just as you pressed Start. Look at it again, then press Start.');
    if (!dirty.has(b.id)) {
      b.name = theirs.name;
      b.position = theirs.position;
    }
    const ran = JSON.stringify(b.ai);
    b.ai = theirs.ai;
    b.layout.v = LAYOUT_VERSION;
    b.version = theirs.version;
    b.updatedAt = theirs.updatedAt;
    if (desk.stage?.id !== b.id) changedAway(b.id, mine, b.layout);
    b.base = structuredClone(theirs.layout); // of its own: the panes on the page change
    desk.steps?.know(b); // what others did isn't theirs to take back
    if (b.layout.icon !== mine.icon || b.layout.colour !== mine.colour) {
      if (!desk.ui.bar.querySelector('.tab-input') && desk.ui.confirm.hidden) renderTabs();
      refresh('theirs');
      showTheme();
      showCards(b);
    } else {
      refresh('theirs');
      if (b.name !== name) showCards(b);
    }
    if (JSON.stringify(b.ai) !== ran || b.layout.panes.some((p) => STEPS.has(p.app))) desk.ai.here?.refresh(); // an agent may have written a prompt, which the board holds nothing of
    if (behind.has(b.id)) {
      behind.get(b.id).seen = b.version;
      lookAgainAt(b.id);
    }
    return true;
  }
  function showChanges({ gone, changed, added, wired }, whose) {
    const words = Object.fromEntries(
      changed.map(([p, was]) => [p.id, changedIn(p, was)]).flatMap(([id, x]) => (x.any ? [[id, x.words]] : [])),
    );
    changedBy(whose);
    for (const { to: id } of unshown(board().layout, wired, PHONE.matches)) words[id] = [...(words[id] || []), 'Cords'];
    if (whose) aboutToChange(Object.keys(words), { words, mine: whose === 'mine' });
    for (const id of gone) {
      const node = desk.paneEls.get(id);
      if (node) {
        node.classList.add('leaving');
        setTimeout(() => node.remove(), PHONE.matches ? 0 : 200);
        desk.paneEls.delete(id);
      }
    }
    if (gone.includes(S.deckOpen)) closeDeckView();
    if (gone.includes(desk.leaf?.id)) desk.leaf.close(false);
    keepLive();
    showSelected();
    for (const [p, was] of changed) {
      const node = desk.paneEls.get(p.id);
      desk.showTitle(p.id, desk.titleOf(p));
      if (!node) continue;
      if (
        !was.empty !== !p.empty ||
        !was.frozen !== !p.frozen ||
        (p.app === 'part' && p.part !== was.part) ||
        ['app', 'made'].some((k) => p[k] !== was[k])
      ) {
        redraw(p);
        continue;
      } // (a part of a repo, brought up to date; a card swapped for another)
      if (!was.open !== !p.open) desk.showOpen(p);
      if (
        JSON.stringify([p.ports, p.ways, p.blanks, p.blocks, p.picks, p.api, p.by]) !==
        JSON.stringify([was.ports, was.ways, was.blanks, was.blocks, was.picks, was.api, was.by])
      )
        desk.newPorts(p);
      if (p.icon !== was.icon || p.colour !== was.colour) desk.showDress(p);
      if (p.edge !== was.edge || p.edgeColour !== was.edgeColour) desk.giveEdge(node, p);
      desk.settle(node, p);
    }
    for (const p of added) showNew(p);
    if (gone.length || added.length || changed.some(([p, was]) => p.folder !== was.folder))
      for (const p of board().layout.panes) if (isFolder(p)) showList(p);
    desk.settleAll();
    desk.showEmpty();
    desk.drawCords();
    desk.video.refresh();
    flowSoon();
  }
  /** Put a new pane's card on the board. The others keep what they show (an open note, a scrolled app). */
  function showNew(p) {
    const node = desk.paneEl(p);
    desk.paneEls.set(p.id, node);
    if (PHONE.matches) {
      desk.ui.deck.append(node);
      arrange();
    } else {
      node.style.zIndex = String(++desk.zTop);
      desk.ui.world.append(node);
    }
  }

  let clipsAt = 0; // when an agent last changed a Video card
  let looking = null; // the look that's under way: { began, stop }
  /** Take in what changed. One look at a time, and none lasts: a request sent as the computer went to sleep, or into a connection that's
   *  gone, may never be answered. back: they're back, or the connection is, so one that has hung since before is given up. */
  async function look({ back = false } = {}) {
    if (document.hidden && (behind.size || desk.made.here?.hears())) return void watchBehind(); // a microphone doesn't outlast the sign-in, also out of sight
    if (document.hidden || (navigator.onLine === false && !OPEN && !S.home)) return; // the last two need no connection
    if (looking && !(back && performance.now() - looking.began > 2000)) return;
    looking?.stop.abort();
    const known = saved(),
      since = desk.locks.turn(),
      mine = (looking = { began: performance.now(), stop: new AbortController() }),
      late = setTimeout(() => mine.stop.abort(), 15_000);
    try {
      const r = await api(
        `/desk/api/changes${OPEN || !(S.settings.canDev || S.chats) ? '' : `?tests=${safe.on() ? 'safe' : desk.made.sealed() ? 'sealed&joins' : 'open'}`}`,
        // The board in view, so that the app on their computer doesn't tell them what they see (src/agents/pings.js). Not in the address, which is logged.
        { signal: mine.stop.signal, headers: S.current && !OPEN ? { 'X-Hetu-Board': S.current } : {} },
      );
      if (r.status === 401) {
        signedOut();
        return flash('You’re signed out, so nothing new comes in. Reload the page to sign in.');
      }
      if (!r.ok) return;
      const now = await r.json();
      if (looking !== mine) return;
      if (S.offline) setOffline(false); // it was opened while the server was away, or the connection is back
      if (desk.unsent) flushSoon();
      await hearBehind(now, known, !!S.focused || document.body.classList.contains('dragging'));
      if (looking !== mine) return;
      desk.records.versions(now.records);
      hearFixed(now.locked, since, now.clamped);
      desk.hearPins(now.pins, mine.began);
      desk.unopened.heard(now);
      desk.readouts?.heard(now.pinned);
      desk.pins?.news(now.bar);
      desk.ui.routineRow?.heard(now.routines);
      linking.heard(now.linked, { now: lookForChanges, made: () => desk.made.here });
      friends.news(now.friends, dirty, now.wrote, now.stays);
      if (now.shots && now.shots !== clipsAt) {
        clipsAt = now.shots;
        desk.shot.refresh();
      } // an agent filled in a Video card
      Object.assign(S, { back: now.back || [], shared: now.shared || [] });
      if (!S.home) desk.showHome();
      if (S.home && now.home) {
        S.home = now.home;
        desk.showHome();
        if (dirty.size) flushSoon();
        else if (S.boards.some((b) => !now.boards.some((x) => x.id === b.id))) return location.reload();
      } // a board that isn't kept any more is gone
      desk.picking?.heard(now.pick);
      desk.viewing?.heard(now.view, now.carried);
      desk.hearTest(now.test);
      if (now.shrink) get('agents/shrinking.js').then((m) => m.shrink(now.shrink, desk.viewing?.look), console.error);
      if (S.focused || document.body.classList.contains('dragging')) return; // the board itself waits
      desk.hearTour(now.tour, now.looks);
      showWorking(now.working || []);
      hearWishes(now.wishes, now.visitorWishes);
      desk.hearTalks(now.talks);
      const news = now.boards
        .filter((x) => S.boards.find((y) => y.id === x.id)?.version !== x.version)
        .map((x) => x.id);
      const artifacts =
        JSON.stringify(now.made) !== JSON.stringify(Object.fromEntries(S.made.map((m) => [m.id, m.version]))) ||
        S.made.some((m) => (m.howto || '') !== (now.howtos?.[m.id] || ''));
      S.tests = now.tests || {};
      desk.made.offers(desk.waiting((now.offered || []).map((o) => ({ ...o, tests: S.tests[o.id]?.offer }))));
      if (desk.ai.here) desk.ai.show(); // a Job card says that one waits
      desk.redrawTalks();
      const draws = (now.draws || '') !== (S.draws || []).map((d) => `${d.as} ${d.key}`).join(); // in use, or taken back, somewhere else
      if (!news.length && !artifacts && !draws) return void hearNewer(now.newer, lookForChanges);
      const state = await (await stateWith(news, { signal: mine.stop.signal })).json();
      if (looking !== mine || S.focused || document.body.classList.contains('dragging')) return; // a card was filled or picked up meanwhile
      desk.showTrusts(state.trusts);
      S.makers = state.makers || {};
      let fresh = desk.unopened.hear(S.makers);
      S.ours = state.ours || {};
      S.made = state.made || [];
      S.keepers = state.keepers || S.keepers;
      S.library = state.library || null;
      S.packages = state.packages || null;
      const tabsOf = (s) => JSON.stringify([s?.tabs, s?.folded]);
      if (!desk.savingTabs && tabsOf(S.settings) !== tabsOf(state.settings)) {
        S.settings.tabs = state.settings?.tabs;
        S.settings.folded = state.settings?.folded;
        if (!desk.ui.bar.querySelector('.tab-input')) placeTabs();
      } // grouped or folded on another device
      if (JSON.stringify(S.settings.look) !== JSON.stringify(state.settings?.look)) {
        S.settings.look = state.settings?.look;
        desk.showLook();
      }
      S.draws = state.draws || [];
      if (draws) desk.showDraws();
      for (const p of board().layout.panes)
        if (p.app === 'made') {
          desk.showDress(p);
          showHowto(p.id);
        } // an artifact's own icon, colour and how-to may be new
      for (const theirs of state.boards) {
        const b = S.boards.find((x) => x.id === theirs.id);
        // One not here is new elsewhere, or was just deleted here: then it's gone the next time round.
        if (!b) {
          if (!deleted.has(theirs.id)) {
            S.boards.push({ ...theirs, base: structuredClone(theirs.layout) });
            desk.steps?.know(theirs);
            fresh = true;
          }
        } else if (b.version < theirs.version) {
          const name = b.name;
          absorb(b, theirs);
          fresh ||= b.name !== name;
        }
      }
      showWorking(); // again: a card that an agent is working on may only be here now
      if (fresh) {
        refresh();
        S.boards.sort(inPlace);
        if (!desk.ui.bar.querySelector('.tab-input')) renderTabs();
      }
      desk.made.versions(now.made);
      hearNewer(now.newer, lookForChanges); // once the cards have it
      if (artifacts) flowSoon(); // the Mappings card lists what they turn into what
      cacheSave();
    } catch {
    } finally {
      clearTimeout(late);
      if (looking === mine) looking = null;
    } // offline: the next look finds it
  }
  const lookForChanges = inTurn(look);
  setInterval(() => lookForChanges({ idle: true }), 4000);
  document.addEventListener('visibilitychange', () => lookForChanges({ back: true }));
  const deleted = new Set(); // boards deleted on this page
  hearing.begin({ S, deleted, dirty, look: lookForChanges });
  window.addEventListener('online', () => {
    flush();
    lookForChanges({ back: true });
  });
  // The open board has no other copy of what's unsaved, and saves at once: so it does when the page is left or put away.
  if (OPEN) onLeaving(flush);
  window.addEventListener('offline', () => setOffline(true));
  function setOffline(on) {
    tellOffline(S, on, desk.flashing);
  }

  return {
    atRest,
    touch,
    soil,
    mark,
    gather,
    relay,
    refresh,
    flushSoon,
    flush,
    settled,
    readyToRun,
    yeses,
    absorb,
    showNew,
    lookForChanges,
    deleted,
    setOffline,
  };
}
