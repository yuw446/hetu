// One card and what it's joined to, or one cord and its two cards: what fades, what's marked, and the ways from there. Also the glow of cards at work.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { screenToWorld, fit, READS } from '../boards/camera.js';
import { dueOf } from '../boards/due.js';
import { busyIn, glowing } from '../boards/busy.js';
import { placeIn } from '../boards/order.js';
import { failedNow } from '../agents/why.js';
import { sameCord, STEPS } from './patch.js';
import { GRID, snap, roomOf } from '../boards/space.js';
import { pointed } from './pointing.js';
import { isFolder, parentOf, coverOf, insideOf, joinedBy, joinedTo, frameOf, framesIt, OUT } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { fillBar, firstOf } from '../boards/movable.js';
import { adds } from '../boards/tabs.js';
import { ownId, wayOf } from '../boards/nest.js';
import { openMenu } from '../shared/menu.js';
import { keyboard } from '../settings/safe.js';

export function makeTracing(desk) {
  const {
    iconOf,
    PHONE,
    el,
    iconButton,
    S,
    board,
    touch,
    ui,
    visits,
    paneEls,
    selected,
    fixed,
    nameOn,
    nameOnFor,
    place,
    lift,
    paneById,
    titleFor,
    ai,
    wrong,
    looksForWrong,
    drawCords,
    drawCordsNext,
    drawCordsSoon,
    flowSoon,
    placeFrames,
    settleFrames,
    putFrame,
    shift,
    clearSelected,
    showSelected,
    putInOrder,
    showNumber,
    showHalt,
    showGlow,
    showDue,
    applyCamera,
    cameraMoved,
    unfocus,
    sfx,
  } = desk;
  // ---------- one card and what it's joined to: press its bar, or F. One cord and its two cards: press the cord ----------
  // Everything else fades back, and nothing moves. A press on the empty board, on the bar again, or Escape ends it.
  const FAINT = 0.22,
    FADE = 200,
    STILL = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hasCords = (id) => joinedTo(board().layout, id).cords.size > 0;
  function trace(id, whole = false) {
    if (fixed(id)) return;
    clearSelected();
    desk.traced = { id, whole, keyed: true };
    drawCords();
  }
  /** The cord being looked at, as it is on the board now: a change from another device brings new ones. */
  const tracedCord = () =>
    (desk.traced?.cord && board()?.layout.cables.find((c) => sameCord(c, desk.traced.cord))) || null;
  function pressCord(cord) {
    if (desk.xrays.hold()) return desk.xrayPoint({ ...cord, from: ownId(cord.from), to: ownId(cord.to) });
    if (fixed(cord.to)) return;
    if (desk.traced?.cord && sameCord(desk.traced.cord, cord)) {
      if (performance.now() - desk.traced.at > 400) endTrace();
      return;
    } // not the second press of a double-click
    clearSelected();
    desk.traced = { cord, at: performance.now(), keyed: true };
    drawCords();
  }
  function endTrace() {
    if (!desk.traced) return;
    desk.traced = null;
    showTrace();
    drawCordsNext();
  }
  /** The keys are the board's from now on. A press that may become a drag leaves them where they were, such as in a custom card's page, which keeps them all. */
  function boardKeys() {
    if (document.activeElement !== document.body) document.activeElement?.blur?.();
  }
  /** What Delete closes: the chosen cards, or else the one whose bar was pressed last. Never one that's only under the mouse. */
  const toClose = () =>
    selected.size
      ? [...selected].filter(paneById)
      : desk.traced?.keyed && desk.traced.id && paneById(desk.traced.id)
        ? [desk.traced.id]
        : [];
  /** A press on a card's bar that didn't drag it. A card without cords has no connections to show, so it's chosen, and let go of by the next press. */
  function pressBar(id) {
    if (fixed(id)) return; // in play mode no card or cord is singled out
    boardKeys();
    if (desk.choosing) {
      if (!selected.delete(id)) selected.add(id);
      return showSelected();
    }
    if (selected.size === 1 && selected.has(id)) return clearSelected();
    if (selected.has(id)) return;
    if (hasCords(id) || desk.traced?.id === id) return pressTrace(id);
    endTrace();
    selected.add(id);
    showSelected();
  }
  /** A press on the empty part of a card's foot (foot.js) chooses it as its title bar does, and with Shift or ⌘ along with the others. In a closed stack
   *  it's the stack's. frame: the custom card it was in. When the press ended typing, someone may go on typing, so the first Delete only asks. */
  function pressFoot(at, how, frame = null) {
    const id = paneById(at) && (coverOf(board().layout, paneById(at))?.id || at),
      more = how.shiftKey || adds(how);
    if (
      !id ||
      fixed(id) ||
      S.focused ||
      PHONE.matches ||
      desk.xrays.hold() ||
      desk.beside?.on() ||
      (how.ctrlKey && !more)
    )
      return;
    if (frame) {
      if (desk.traced && desk.traced.id !== id) desk.traced.keyed = false;
      keyboard.leave(frame);
    }
    if (more) {
      boardKeys();
      if (desk.traced?.id && desk.traced.id !== id && !selected.size) selected.add(desk.traced.id);
      if (!selected.delete(id)) selected.add(id);
      showSelected();
    } else {
      if (!desk.choosing && !selected.has(id)) clearSelected();
      pressBar(id);
    }
    desk.endedTyping = !!how.typing;
  }
  /** Choosing several cards without a keyboard, on a screen that takes fingers. It goes on until none is chosen, so the board can be moved meanwhile. */
  const chooseItems = (p) =>
    PHONE.matches || desk.choosing || !navigator.maxTouchPoints
      ? null
      : {
          fix: true,
          label: 'Choose several cards',
          icon: 'checklist',
          onSelect: () => {
            desk.choosing = true;
            if (!selected.has(p.id)) {
              selected.clear();
              selected.add(p.id);
            }
            showSelected();
          },
        };
  function pressTrace(id) {
    if (desk.traced?.id === id) endTrace();
    else if (hasCords(id)) trace(id);
    else endTrace();
  }
  /** The cards that feed it and those it feeds, told apart by an arrow, and by a colour that no card or state has to itself. */
  const WAYS = { up: 'Upstream: feeds what you’re looking at', down: 'Downstream: fed by what you’re looking at' };
  const wayMark = (side, title = null) =>
    el(
      'span',
      { class: `way ${side}`, title, ...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': 'true' }) },
      icon(side),
    );
  function showTrace() {
    const l = board()?.layout,
      cord = l && tracedCord(),
      p = desk.traced && l && paneById(desk.traced.id),
      by = cord && joinedBy(l, cord);
    if (desk.traced && !p && !by) desk.traced = null;
    const seenBy = desk.xrayLit(l) || pointed(l);
    if (!desk.traced && !desk.lit && !seenBy) return;
    desk.lit = seenBy || (desk.traced && (by || joinedTo(l, desk.traced.id, desk.traced.whole)));
    for (const [id, node] of paneEls) {
      const x = paneById(id),
        stands = x && (coverOf(l, x)?.id || id);
      const side = desk.lit?.cards.get(stands);
      node.classList.toggle('away', !!desk.lit && !side && !desk.lit.frames.has(stands));
      node.classList.toggle('traced', !!desk.lit && !!p && stands === (coverOf(l, p)?.id || p.id));
      for (const s of ['up', 'down']) {
        const on = side === s || side === 'both';
        node.classList.toggle(s, on);
        if (on && !node.querySelector(`:scope > .pane-bar .way.${s}`))
          node.querySelector(':scope > .pane-bar .title').before(wayMark(s, WAYS[s]));
      }
    }
    ui.traced.hidden = !desk.lit || !!seenBy;
    if (!desk.lit || seenBy) return;
    ui.tidied.hidden = true;
    if (by) return showCord(cord);
    const count = (s) => [...desk.lit.cards.values()].filter((x) => x === s || x === 'both').length,
      up = count('up'),
      down = count('down'),
      key = [
        desk.traced.id,
        nameOn(p),
        up,
        down,
        desk.traced.whole,
        ...['up', 'down'].map((s) => goesTo(s).map(nameOnFor)),
      ].join('|');
    if (ui.traced.dataset.key === key) return;
    ui.traced.dataset.key = key;
    const { id, whole } = desk.traced,
      typing = ui.traced.contains(document.activeElement),
      on = document.activeElement?.dataset.way;
    fillBar(
      ui.traced,
      el('span', { class: 'picked-name', role: 'status' }, nameOn(p)),
      wayButton('up', `${up} upstream`),
      wayButton('down', `${down} downstream`),
      el(
        'button',
        {
          type: 'button',
          class: 'picked-fold',
          'aria-pressed': String(whole),
          title: whole ? 'Show only what it’s plugged into' : 'Show all that feeds it, and all it feeds',
          onclick: () => trace(id, !whole),
        },
        icon('cord'),
        'Whole chain',
      ),
      iconButton('close', 'Show the whole board again', endTrace),
    );
    if (typing) (ui.traced.querySelector(`[data-way="${on}"]:enabled`) || firstOf(ui.traced)).focus(); // the same button, to go on along the chain
  }
  /** The cards on one side of what's looked at, as they lie on the board: row by row. A folded stack stands for the cards in it. */
  const goesTo = (side) =>
    [...(desk.lit?.cards || [])]
      .filter(([, x]) => x === side || x === 'both')
      .map(([id]) => paneById(id))
      .filter(Boolean)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((p) => p.id);
  /** Goes to the card on that side. With several there, a menu asks which. */
  function wayButton(side, says, name = null) {
    const ids = goesTo(side),
      one = ids.length === 1 ? nameOnFor(ids[0]) : '',
      title = !ids.length
        ? null
        : !one
          ? `Choose which of these ${ids.length} to go to`
          : name && name !== one
            ? `Go to ${name}, in ${one}`
            : `Go to ${one}`;
    return el(
      'button',
      {
        type: 'button',
        class: 'picked-way',
        'data-way': side,
        title,
        'aria-label': title && `${says}. ${title}`,
        'aria-haspopup': ids.length > 1 ? 'menu' : null,
        disabled: !ids.length || null,
        onclick: (e) => {
          const all = goesTo(side),
            b = e.currentTarget,
            r = b.getBoundingClientRect();
          if (all.length < 2) return all.length ? goAlong(all[0]) : null;
          const up = r.top > innerHeight / 2; // away from the side of the board that the bar is at
          openMenu(
            r.left,
            up ? r.top - 8 : r.bottom + 8,
            all.map((id) => ({ label: nameOnFor(id), icon: iconOf(paneById(id)), onSelect: () => goAlong(id) })),
            { title: side === 'up' ? 'Go upstream to' : 'Go downstream to', icon: desk.menuIcon, restore: b, up },
          );
        },
      },
      wayMark(side),
      el('span', { class: name ? 'picked-name' : null }, says),
    );
  }
  /** Go to a card that what's looked at is joined to. From a card, that one is looked at next, so a chain can be walked; a cord stays the one looked at.
   *  The zoom stays while cards can be read at it. Back leads to where they were (places.js). */
  function goAlong(id) {
    if (!paneById(id) || visits.busy()) return;
    visits.note(true);
    if (S.focused) unfocus();
    if (desk.beside?.on()) desk.beside.leave();
    const r = ui.stage.getBoundingClientRect(),
      box = roomOf(paneById(id)),
      now = board().layout.camera.scale;
    if (desk.traced && !desk.traced.cord) trace(id, desk.traced.whole);
    visits.at(id);
    lift(paneById(id));
    desk.picking?.use(id);
    desk.glide(new Map(), () => {
      const scale =
        now < READS
          ? fit([box], r.width, r.height).scale
          : Math.min(now, (r.width - 96) / box.w, (r.height - 96) / box.h);
      return { scale, x: r.width / 2 - (box.x + box.w / 2) * scale, y: r.height / 2 - (box.y + box.h / 2) * scale };
    });
    visits.point(id);
    visits.note(true);
  }
  /** The bar for a cord: the card it comes from, and the one it goes to. */
  function showCord({ from, to }) {
    const names = [nameOnFor(from), nameOnFor(to)],
      key = ['cord', from, to, ...names, ...goesTo('up'), ...goesTo('down')].join('|');
    if (ui.traced.dataset.key === key) return;
    ui.traced.dataset.key = key;
    const typing = ui.traced.contains(document.activeElement),
      on = document.activeElement?.dataset.way;
    fillBar(
      ui.traced,
      el('span', { class: 'sr-only', role: 'status' }, `From ${names[0]} to ${names[1]}`),
      wayButton('up', names[0], names[0]),
      wayButton('down', names[1], names[1]),
      iconButton('close', 'Show the whole board again', endTrace),
    );
    if (typing) (ui.traced.querySelector(`[data-way="${on}"]:enabled`) || firstOf(ui.traced)).focus();
  }
  /** Cords are drawn anew each time, so their fading is kept here: how lit each one is, a step nearer on every drawing. */
  const litOf = new WeakMap();
  const litness = (cable) => litOf.get(cable) ?? (cable.wireless ? 0 : 1);
  let fadedAt = 0,
    fading = false;
  function fadeCords(cables) {
    const now = performance.now(),
      // By the clock, also when frames come late, so that cords are done when the cards are. The first step can't know when the last drawing was.
      step = STILL.matches ? 1 : ((fading ? now - fadedAt : 16) / FADE) * (1 - FAINT);
    let busy = false;
    fadedAt = now;
    for (const c of cables) {
      const goal = desk.lit?.cords.has(c) ? 1 : c.wireless ? 0 : desk.lit ? FAINT : 1,
        from = litOf.get(c) ?? (c.wireless ? 0 : goal),
        to = from < goal ? Math.min(goal, from + step) : Math.max(goal, from - step);
      litOf.set(c, to);
      busy ||= to !== goal || (!!c.wireless && to !== from); // a wireless one is only drawn once it has begun to show
    }
    return (fading = busy);
  }

  /** On a locked board a card's bar moves the board, like the empty board does. A press on it only opens a stack, by the second one. */
  function slideBy(e, press) {
    const cam = board().layout.camera,
      c0 = { ...cam },
      pressed = performance.now();
    let moved = false;
    desk.drag(
      e,
      (dx, dy) => {
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        ui.stage.classList.add('panning');
        cam.x = c0.x + dx;
        cam.y = c0.y + dy;
        applyCamera();
      },
      (dx, dy, cancelled) => {
        ui.stage.classList.remove('panning');
        if (moved) cameraMoved();
        else if (!cancelled && !e.ctrlKey && performance.now() - pressed < 400) press();
      },
      { stays: true },
    );
  }
  /** Drag a card by its bar: with the others chosen, or with what's in it when it's a folder. Let go on a folder, or in an
   *  open one's frame, it goes in; dragged clear of its own folder's frame, it comes out. Far away it's held by its shape: press is
   *  what a press without a drag does there, slack how far a drag goes before it's one. */
  function moveCards(e, p, node, { press = () => pressBar(p.id), slack = 3 } = {}) {
    const b = board(),
      l = b.layout,
      cam = l.camera,
      r = ui.stage.getBoundingClientRect();
    const lead = selected.has(p.id) ? l.panes.filter((x) => selected.has(x.id) && !insideOf(l, x.id).includes(p)) : [p];
    const all = [
        ...new Set(
          lead.flatMap((x) => [
            x,
            ...(isFolder(x) ? insideOf(l, x.id).filter((q) => wayOf(q.id) === wayOf(x.id)) : []),
          ]),
        ),
      ],
      from = all.map((x) => ({ p: x, x: x.x, y: x.y }));
    // Where it can be let go: the folders as they are now, the innermost first, and folded ones before frames.
    const goals = l.panes
      .filter((f) => isFolder(f) && !f.board && f.id !== OUT && !all.includes(f) && !coverOf(l, f))
      .map((f) => ({ f, box: f.open ? frameOf(l, f.id) : roomOf(f) }))
      .sort((x, y) => !!x.f.open - !!y.f.open || insideOf(l, y.f.id).includes(x.f) - insideOf(l, x.f.id).includes(y.f));
    const wears = lead.length === 1 ? l.panes.filter((x) => framesIt(l, p.id, x.id)) : [];
    let wear = null; // the cards this one can go around, as a frame
    let goal = null,
      moved = false;
    const pressed = performance.now(),
      passing = desk.sounds?.over(p.x, p.y, GRID); // one card's ticks, however many come along
    node.classList.add('lifted');
    desk.drag(
      e,
      (dx, dy) => {
        if (!moved && Math.hypot(dx, dy) < slack) return;
        if (!moved) sfx('pick');
        moved = true;
        ui.tidied.hidden = true;
        for (const x of from) {
          x.p.x = x.x + dx / cam.scale;
          x.p.y = x.y + dy / cam.scale;
          const n = paneEls.get(x.p.id);
          if (n) place(n, x.p);
        }
        passing?.(p.x, p.y);
        const at = screenToWorld(e.clientX + dx - r.left, e.clientY + dy - r.top, cam);
        goal =
          goals.find(({ box }) => at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h)
            ?.f || null;
        wear = wears.find((x) => at.x >= x.x && at.x <= x.x + x.w && at.y >= x.y && at.y <= x.y + x.h) || null;
        if (wear) goal = null;
        for (const x of wears) paneEls.get(x.id)?.classList.toggle('taking', x === wear);
        for (const { f } of goals)
          paneEls.get(f.id)?.classList.toggle('taking', f === goal && lead.some((x) => parentOf(l, x) !== f));
        desk.leaving = lead.filter((x) => parentOf(l, x) && parentOf(l, x) !== goal).map((x) => x.id);
        placeFrames();
        drawCordsSoon();
      },
      (dx, dy, cancelled) => {
        node.classList.remove('lifted');
        desk.leaving = [];
        for (const { f } of goals) paneEls.get(f.id)?.classList.remove('taking');
        if (!moved) {
          if (!cancelled && !e.ctrlKey && performance.now() - pressed < 400) press();
          return;
        } // a longer press opens its menu
        for (const x of all) {
          x.x = snap(x.x);
          x.y = snap(x.y);
          const n = paneEls.get(x.id);
          if (n) desk.settle(n, x);
        }
        if (!cancelled) sfx('drop');
        for (const x of wears) paneEls.get(x.id)?.classList.remove('taking');
        if (!cancelled && !(wear && putFrame(p.id, wear.id)))
          shift(
            lead.map((x) => x.id),
            goal?.id || null,
          );
        settleFrames();
        touch(b);
        flowSoon();
      },
    );
  }

  /** The cords that come into a card, or into a folder that's folded, from outside it. */
  function cordsInto(layout, id) {
    const p = layout.panes.find((x) => x.id === id),
      cords = layout.cables.filter((c) => paneById(c.from));
    if (!isFolder(p)) return coverOf(layout, p) ? [] : cords.filter((c) => c.to === id);
    if (p.open) return [];
    const ids = new Set(insideOf(layout, id).map((x) => x.id));
    return cords.filter((c) => ids.has(c.to) && !ids.has(c.from));
  }
  /** What a card inside says by its look (working, asking, recording), its folder says too, so nothing waits unseen. */
  function watchInside() {
    const SAYS = ['working', 'asking', 'recording'];
    new MutationObserver(() => {
      const l = board()?.layout;
      if (!l) return;
      for (const f of l.panes) {
        const node = isFolder(f) && paneEls.get(f.id);
        if (!node) continue;
        const inside = f.open
          ? []
          : insideOf(l, f.id)
              .map((p) => paneEls.get(p.id))
              .filter(Boolean);
        for (const s of SAYS) {
          const on = inside.some((n) => n.classList.contains(s));
          if (on !== node.classList.contains(s)) node.classList.toggle(s, on);
        }
      }
      glow(l);
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  /** A card at work gives off a faint glow that comes and goes (desk.css), whatever kind it is, and so does a folded folder with one in it.
   *  One that waits has a calmer one, and a tag that says what for (due.js): a steady light in a line for its turn, and a slower, fainter one
   *  when it will change once a card before it is done. One whose computer or app isn't there has no light: nothing moves until someone sees to it. These say "working" for as long as they're on, for days maybe, so they don't glow. */
  function glow(l) {
    const at = new Set(glowing(l, (id) => paneEls.get(id)).map((p) => p.id)),
      due = ai.here ? dueOf(l, ai.doing()) : new Map(),
      quiet = wrong.here?.quiet() || new Set();
    putInOrder(l);
    // Steps only: a note that will change isn't something to stop. A video isn't a step, but it's stopped with the rest.
    desk.runs = new Set(
      [...[...due].filter(([, d]) => d.is !== 'failed').map(([id]) => id), ...at].filter((id) => {
        const p = l.panes.find((x) => x.id === id);
        return STEPS.has(p.app) || p.app === 'shot';
      }),
    );
    if (ai.here && looksForWrong())
      for (const c of ai.states())
        if (!due.has(c.id) && failedNow(c) && !quiet.has(c.id)) due.set(c.id, { is: 'failed', says: 'Didn’t finish' });
    for (const p of l.panes) {
      const node = paneEls.get(p.id);
      if (!node) continue;
      const mine = !isFolder(p) ? [p.id] : p.open ? [] : insideOf(l, p.id).map((x) => x.id);
      if (isFolder(p)) {
        const b = node.querySelector(':scope > .pane-bar [data-act="halt"]'),
          on = insideOf(l, p.id).some((x) => desk.runs.has(x.id));
        if (b && b.hidden === on) b.hidden = !on;
      }
      const waits = mine.some((id) => at.has(id))
        ? null
        : ['asks', 'stuck', 'failed', 'queued', 'next']
            .map((s) => mine.map((id) => due.has(id) && { ...due.get(id), id }).find((d) => d?.is === s))
            .find(Boolean);
      showGlow(
        node,
        waits
          ? waits.is === 'failed' || waits.is === 'asks'
            ? ''
            : waits.is
          : mine.some((id) => at.has(id))
            ? 'working'
            : '',
      );
      // A closed stack says which of its cards is at work, and how far the chain is.
      const place = !waits && isFolder(p) && mine.length ? placeIn(desk.order.chains, mine, (id) => at.has(id)) : null;
      const stage = ai.here && !isFolder(p) ? ai.stage(p.id) : null;
      showDue(
        node,
        place
          ? { is: 'working', id: place.id, says: `${place.i} of ${place.of}: ${titleFor(place.id)}` }
          : stage ||
              (waits && {
                is: waits.is,
                id: waits.id,
                at: waits.at,
                says: waits.says || `After ${titleFor(waits.after)}`,
                on: waits.is === 'queued' && !isFolder(p) ? ai.onOf(p.id) : '',
              }),
      );
      showNumber(node, p, at.has(p.id));
    }
    showHalt(desk.runs.size, { layout: l, due, ...busyIn(l, (id) => paneEls.get(id)) });
  }
  return {
    FADE,
    STILL,
    hasCords,
    trace,
    tracedCord,
    pressCord,
    endTrace,
    boardKeys,
    toClose,
    pressBar,
    pressFoot,
    chooseItems,
    pressTrace,
    showTrace,
    litness,
    fadeCords,
    slideBy,
    moveCards,
    cordsInto,
    watchInside,
    glow,
    goAlong,
  };
}
