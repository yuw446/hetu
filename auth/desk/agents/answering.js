// The parts of the desk that ask an AI, and what goes with them: usage, faults, who's here, keys, styles, pictures and trust.
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { fit } from '../boards/camera.js';
import { makeWrongDesk } from '../boards/wrong-desk.js';
import {
  KEY_IN,
  boxedShape,
  boxesInto,
  portsOf,
  picturesInto,
  picturesThrough,
  setOff,
  eventFor,
  METERS,
  reaches,
  onward,
} from '../cords/patch.js';
import { makeSwitchCords } from '../cords/switch-cords.js';
import { wayNumber } from '../cords/switch-rules.js';
import { GRID, roomOf } from '../boards/space.js';
import { awake } from '../cards/frozen-rules.js';
import { isFolder, coverOf, cardsOf, frameOf, roomsOf } from '../boards/folder.js';
import { OPEN } from '../shared/api.js';
import { reaching } from './uses.js';
import { grows } from '../boards/growing.js';
import { aiKind, asRun } from './board-ai.js';
import { forGate } from './gate-desk.js';
import { wayOf, joined } from '../boards/nest.js';
import { openMenu } from '../shared/menu.js';
import { cameIntoView } from '../shared/late.js';
import { givesSeveral } from '../cords/passed.js';
import { get } from '../shared/parts.js';

export function makeAnswering(desk) {
  const switchCords = makeSwitchCords();
  const {
    VIDEO_W,
    VIDEO_H,
    AIS_W,
    AIS_H,
    iconOf,
    accentOf,
    chooseAi,
    labelFor,
    PHONE,
    el,
    iconButton,
    S,
    board,
    here,
    touch,
    flush,
    readyToRun,
    yeses,
    ui,
    setAsking,
    switchBoard,
    apiKeys,
    settings,
    installBoard,
    edgeOn,
    wrote,
    pinNote,
    openMade,
    flash,
    addPane,
    paneEls,
    helpers,
    parts,
    openPart,
    held,
    refused,
    titleOf,
    showTitle,
    lift,
    showStarts,
    paneById,
    titleFor,
    TOOLS,
    cordInto,
    flows,
    numbers,
    soundFrom,
    soundMaker,
    soundInto,
    sounding,
    video,
    lights,
    missed,
    sayFell,
    flowSoon,
    runFlow,
    seen,
    openFolder,
    goIn,
    unfocus,
    showWorking,
    workingNow,
    sfx,
    closeDeckView,
    boardWith,
  } = desk;
  /** The picture a card gives out now, as a canvas, or null. */
  const stillOf = (id) => (paneById(id)?.app === 'browser' ? desk.page.here?.stillOf(id) || null : video.stillOf(id));
  const ai = parts.part(
    async () =>
      (await get('agents/ai.js')).bringAi(helpers, {
        fell: sayFell,
        wrote,
        shown: () => {
          const l = board()?.layout;
          if (l) desk.glow(l);
          showWrong();
        },
        placeOf: (id) => (ais.here ? ais.placeOf(id) : ''),
        jobOf: (id) => (ais.here ? ais.jobOf(id) : undefined),
        ran: sfx,
        usualOf: (id) => boardWith(id)?.ai || null,
        change: {
          on: (id) => (desk.made.here ? desk.made.offerOn(id) : null),
          answer: async (it, method) => {
            const r = await desk.made.answerTo(it, method);
            return r.ok ? '' : r.error || 'That didn’t work. Try again.';
          },
          look: (id) => desk.made.here.seeChange(id),
        },
        forBoard: OPEN || S.home ? null : (p) => chooseAi(boardWith(p.id), aiKind(p), p),
        asked: setAsking,
        counted: (r) => {
          usage.show(r);
          showStarts();
          const now = JSON.stringify(r.cards.map((c) => c.answeredAt));
          if (now !== ranLast) {
            ranLast = now;
            keyUsed();
          }
        },
        addKey: (service = 'anthropic', card, saved, its) => apiKeys(service, { asked: { card, saved, ...its } }),
        boardId: () => board().id,
        saved: () => board().version > 0,
        pane: paneById,
        eventOf: (id) => eventFor(board().layout, id),
        flush,
        ready: readyToRun,
        changed: (now) => (now ? runFlow() : flowSoon()),
        boards: () =>
          S.boards
            .filter((b) => b.id !== S.current && b.layout.panes.some((p) => p.app === 'enter'))
            .map((b) => ({ id: b.id, name: b.name })),
        open: switchBoard,
        panes: () => board().layout.panes,
        starters: () => board().layout.panes.some((p) => p.on || p.app === 'usage'),
        freeze: async (id, outlet = null) => {
          const caught = board().layout.cables.filter(
            (c) => c.from === id && c.in === 'freeze' && (!outlet || c.out === outlet),
          );
          missed.clear();
          await Promise.all(
            caught.map(async (c) => {
              if (!(await video.freeze(c.to))) missed.add(c.to);
            }),
          );
          return caught.length > 0;
        },
        // Not those that look at a Picture or Style card's: the server has those itself.
        pictured: (id) => {
          const l = board().layout;
          return l.panes
            .filter(
              (p) =>
                ['ai', 'paint'].includes(p.app) &&
                cordInto(p.id, 'image') &&
                (id === null ||
                  id === p.id ||
                  reaches(
                    onward(l).filter((c) => c.in !== 'prompt'),
                    id,
                    p.id,
                  )),
            )
            .flatMap((p) =>
              picturesThrough(l, p.id)
                .filter((c) => !['paint', 'style'].includes(paneById(c.from)?.app))
                .map((c) => ({ card: p.id, from: c.from })),
            );
        },
        // Copies of an answer's blocks go on the board as cards (take-out.js).
        takeOut: desk.takeOut,
        still: (from) => (missed.has(from) ? null : stillOf(from)),
        // The pictures a Picture card joins, in their order: what each is called there, and which card it's from. refs: a Style card's, by one cord.
        joined: (id) =>
          picturesThrough(board().layout, id).map((c) => {
            const p = paneById(c.from);
            return {
              from: c.from,
              as: c.as || '',
              style: !!c.style,
              title: titleFor(c.from),
              icon: iconOf(p),
              drawn: p?.app === 'paint',
              ...(givesSeveral(p) ? { refs: passedBy(p.id) } : {}),
            };
          }),
        /** Put them in this order, [{ from, as, style }], each with its name, and whether only its style counts. */
        arrange: (id, list) => {
          if (held(id)) return;
          const cords = picturesThrough(board().layout, id);
          list.forEach(({ from, as, style }, i) => {
            const c = cords.find((x) => x.from === from);
            if (!c) return;
            c.nth = i + 1;
            if (as) c.as = as;
            else delete c.as;
            if (style) c.style = true;
            else delete c.style;
          });
          // Those that come through Picture boxes stand together, where the first of them is.
          for (const c of picturesInto(board().layout, id))
            if (!cords.includes(c)) c.nth = Math.min(...picturesInto(board().layout, c.from).map((x) => x.nth || 1));
          touch();
        },
        /** The Picture boxes that go into it, { title, some: how many there are, shape: the picture's }, or null. */
        boxesOf: (id) => {
          const p = boxesInto(board().layout, id);
          return p ? { title: titleFor(p.id), some: p.boxes?.length || 0, shape: boxedShape(board().layout, p) } : null;
        },
        // The Style card it follows, { id, title }, or null; and a menu to choose one, or to start one. None where there are no Style cards.
        styleOf: (id) => {
          const from = cordInto(id, 'style')?.from;
          return from
            ? {
                id: from,
                title: titleFor(from),
                refs: passedBy(from),
                text: style.here ? style.textOf(from) : undefined,
              }
            : null;
        },
        // The pictures of its style put in words, for a maker that can't see them: a Semantic card that looks at them, and a Style card for its words,
        // which this card then follows. A second one, since cords may not go in a circle. Nothing runs before they press Run.
        styleWords:
          !S.styles || OPEN || S.home
            ? null
            : async (id) => {
                const from = paneById(cordInto(id, 'style')?.from);
                if (!from || held(id)) return;
                const { DESCRIBE } = (await openPart('cards/style-rules.js', (m) => m)) || {};
                if (!DESCRIBE || !paneById(id) || !paneById(from.id)) return;
                if (!(await grows(2)) || !paneById(id) || !paneById(from.id)) return;
                const beside = (p, w, h) => ({
                  w,
                  h,
                  at: { x: p.x + p.w + GRID + w / 2, y: p.y + h / 2, free: roomsOf(board().layout) },
                });
                const reads = addPane('ai', ai.eyes(id), beside(from, 360, 288)),
                  words = addPane('style', {}, beside(reads, 480, 384));
                ai.write(reads.id, DESCRIBE);
                for (const [a, out, b, into] of [
                  [from.id, 'style', reads.id, 'style'],
                  [reads.id, 'text', words.id, 'text'],
                ])
                  desk.plug({ from: a, out, to: b, in: into });
                flash(
                  'Press Run on the new Semantic card, then “Use these” on the new Style card. This card keeps its style until you choose the new one, by the style’s name.',
                );
              },
        pickStyle:
          !S.styles || OPEN || S.home
            ? null
            : (id, at) => {
                const now = cordInto(id, 'style'),
                  r = at.getBoundingClientRect(),
                  follow = (from) => desk.plug({ from, out: 'style', to: id, in: 'style' });
                if (held(id)) return;
                openMenu(
                  r.left,
                  r.bottom + 4,
                  [
                    ...board()
                      .layout.panes.filter((p) => p.app === 'style')
                      .map((p) =>
                        p.id === now?.from
                          ? {
                              label: `Stop following ${titleFor(p.id)}`,
                              icon: 'close',
                              onSelect: () => desk.unplug(now),
                            }
                          : { label: `Follow ${titleFor(p.id)}`, icon: 'palette', onSelect: () => follow(p.id) },
                      ),
                    {
                      label: 'Start a new Style card',
                      icon: 'plus',
                      onSelect: async () => (await grows()) && follow(addPane('style', {}, { w: 672, h: 504 }).id),
                    },
                  ],
                  { title: 'Style', icon: desk.menuIcon, size: desk.menuSize(), restore: at },
                );
              },
        reaches: (id, outlet = null) => setOff(awake(board().layout), id, outlet).length > 0,
        plugged: (id, port) => !!cordInto(id, port),
        toolsOf: (id) => (TOOLS() ? desk.tool?.toolsFor(id) || [] : []),
        openTool: (card, caller) => desk.tool?.open(card, caller),
        fired: (id) =>
          [desk.made.fire(id), desk.pd.fire(id), desk.synth.fire(id), lights.fire(id)].some(Boolean) &&
          !setOff(awake(board().layout), id).length,
        // without: the way taken off a Switch, whose cords go too; the ways after it move up one, with theirs.
        set: (id, change, without) => {
          const p = paneById(id);
          if (!p || refused(p, change)) return;
          const were = board().layout.cables;
          if (without !== undefined)
            board().layout.cables = board()
              .layout.cables.filter((c) => c.from !== id || c.out !== `r${without + 1}`)
              .map((c) => {
                const n = c.from === id ? wayNumber(c.out) : 0;
                return n > without + 1 ? { ...c, out: `r${n - 1}` } : c;
              });
          Object.assign(p, change);
          for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
          if (p.app === 'route' && ('by' in change || 'ways' in change)) {
            const cables = (board().layout.cables = switchCords(board().layout, p));
            desk.newPorts(p, cables.length !== were.length || cables.some((c, i) => c !== were[i]));
            if ('by' in change) {
              desk.settle(paneEls.get(id), p);
              key.show();
            }
          }
          if ('blanks' in change || 'picks' in change) {
            // a placeholder or a part of an answer that's gone takes its cords along
            const l = board().layout,
              [ins, outs] = ['in', 'out'].map((k) => new Set(portsOf(p)[k].map((x) => x.name)));
            l.cables = l.cables.filter(
              (c) =>
                (c.to !== id || !('blanks' in change) || ins.has(c.in)) &&
                (c.from !== id || !('picks' in change) || outs.has(c.out)),
            );
            desk.newPorts(p);
            desk.settle(paneEls.get(id), p);
          }
          touch();
          if (['title', 'ways', 'board', 'blanks', 'picks', 'repo'].some((k) => k in change)) {
            showTitle(id, titleOf(p));
            flowSoon();
          }
        },
        known: () => desk.guideKnows?.(),
        routers: () => S.owner,
        keep: !S.notes
          ? null
          : async (note) => {
              if (held() || !(await grows())) return;
              const r = await openPart('notes/notes.js', (m) => m.makeNote(note));
              if (!r) return;
              if (r.id) pinNote(r.id);
              else flash(r.error);
            },
      }),
    ['start', 'write'],
  );
  /** A pane as these two see it: one that waits for Start isn't on yet, so it doesn't look or listen. */
  const offWhileWaiting = (id) => {
    const p = paneById(id);
    return p?.wait && p.on ? { ...p, on: undefined } : p;
  };
  /** Cards that look for an object in video, and start a chain when it appears (spot.js). */
  const spot = parts.part(async () => {
    const [{ makeSpot }] = await Promise.all([get('video/spot.js'), ai.come(), video.come()]);
    return makeSpot(helpers, {
      base: '/desk/seeing/1',
      watchView: video.watchView,
      pane: offWhileWaiting,
      start: ai.start,
      busyRow: ai.busyRow,
      power: ai.power,
      tell: ai.tell,
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        if (!p.on) delete p.on;
        touch();
        showTitle(id, titleOf(p));
        flowSoon();
      },
    });
  });
  /** Cards that turn speech into text, and start a chain with it (listen.js). */
  const listen = parts.part(async () => {
    const [{ makeListen }] = await Promise.all([get('sound/listen.js'), ai.come()]);
    return makeListen(helpers, {
      pane: offWhileWaiting,
      start: ai.start,
      busyRow: ai.busyRow,
      power: ai.power,
      tell: ai.tell,
      last: (id) => ai.textOf(id, 'text'),
      plugged: (id) => !!cordInto(id, 'sound'),
      source: soundFrom,
      soundInto,
      sounding,
      loud: (id) =>
        (soundMaker(soundFrom(id)) !== numbers
          ? soundMaker(soundFrom(id)).loud(soundFrom(id))
          : numbers.read(soundFrom(id), 'level')) ?? 0,
      leads: (id) => board().layout.cables.some((c) => c.from === id),
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        if (!p.on) delete p.on;
        touch();
      },
    });
  });
  /** What the AIs used, on the cards and for the board, and the Usage card (usage.js). */
  const usage = parts.part(async () => {
    const [{ makeUsage }] = await Promise.all([get('agents/usage.js'), ai.come()]);
    return makeUsage(helpers, {
      owner: () => S.owner && !S.home,
      pane: paneById,
      flush,
      refresh: ai.refresh,
      allow: ai.allowRuns,
      tell: ai.tell,
      power: ai.power,
      button: () => ui.spent,
      panel: () => ui.spend,
      taken: () => !!S.bar?.out.tokens,
      pin: () => desk.pins?.button('tokens'),
      boardName: () => board().name,
      cards: () =>
        board().layout.panes.map((p) => ({
          id: p.id,
          title: titleOf(p),
          accent: accentOf(p),
          node: paneEls.get(p.id),
          inside: isFolder(p) ? cardsOf(board().layout, p.id).map((c) => c.id) : null,
        })),
      addCard: () =>
        held() ? null : addPane('usage', { what: 'cost', limit: METERS.cost.limit }, { w: VIDEO_W, h: VIDEO_H }),
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        showTitle(id, titleOf(p));
      },
    });
  });
  /** What's wrong on the board: the list, its button and what menus have of it. */
  const { wrong, looksForWrong, showWrong, wrongItem } = makeWrongDesk(desk, ai, (id) => whoDesk.go(S.current, id));
  /** What the icons of who's here need of the desk (who.js). */
  const whoDesk = {
    bar: () => ui.who,
    card: () => ui.whoCard,
    tabs: () => ui.tabs,
    here: () => S.current,
    shown: () => here().id,
    on: edgeOn,
    title: titleFor,
    changed: () => showWorking(),
    marks: () => workingNow(),
    lined: () => {
      if (ai.here) ai.show();
    },
    nameOf: (id) => {
      const p = paneById(id) || S.boards.flatMap((b) => b.layout.panes).find((q) => q.id === id);
      return p ? titleOf(p) : 'A closed card';
    },
    board: (id) => S.boards.find((b) => b.id === id)?.name || '',
    has: (id) => !!paneById(id),
    ...forGate(desk),
    boardOf: (card) => S.boards.find((b) => b.layout.panes.some((p) => p.id === card))?.id || '',
    node: (id) => {
      const p = paneById(id);
      return p ? paneEls.get(coverOf(seen(), p)?.id || id) : null;
    },
    uses: (computer) =>
      board().layout.panes.some((p) =>
        ((x) => x.who === 'client' && (x.model || '').startsWith(`${computer}/`))(asRun(p, boardWith(p.id)?.ai)),
      ),
    go: (id, card) => {
      if (S.focused) unfocus();
      if (S.deckOpen) closeDeckView();
      if (id !== S.current) switchBoard(id);
      if (card && paneById(card)) showCard(card);
    },
  };
  /** Bring a card into view, opening the folders round it. */
  function showCard(id) {
    cameIntoView();
    goIn(wayOf(id));
    for (let f; (f = coverOf(seen(), paneById(id))) && !f.board;) openFolder(f.id, true);
    const at = coverOf(seen(), paneById(id))?.id || id,
      node = paneEls.get(at);
    if (!node) return;
    if (PHONE.matches) return desk.phoneList.goTo(at, true);
    const p = paneById(at),
      r = ui.stage.getBoundingClientRect();
    lift(p);
    desk.glide(new Map(), () => fit([p.open ? frameOf(board().layout, p.id) : roomOf(p)], r.width, r.height));
  }
  /** What the AIs connected over the MCP are doing, in the top bar and on a card (ais.js). */
  const ais = parts.part(async () => {
    const { makeAis } = await get('agents/ais.js');
    return makeAis(helpers, {
      who: whoDesk,
      panel: () => ui.aiList,
      addCard: () => (held() ? null : addPane('ais', {}, { w: AIS_W, h: AIS_H })),
      connect: connectAi,
      pane: paneById,
      titleOf: (id) => (paneById(id) ? titleOf(paneById(id)) : ''),
      plugged: (id) => board().layout.cables.some((c) => c.from === id),
      cards: () => (board()?.layout.panes || []).filter((p) => p.app === 'ais').map((p) => p.id),
      changed: () => flowSoon(),
      went: () => usedSoon(),
      halted: (at) => {
        ui.held.hidden = !at;
      },
      pill: (b) => ui.held.before(b),
      flash,
      howThey: S.owner && !OPEN && !S.home ? async () => (await agentSteps.come()).open() : null,
      allowed: S.profile !== 'work' && {
        nameOf: (kind, id) =>
          kind === 'ticks' ? (paneById(id) ? titleOf(paneById(id)) : '') : S.made?.find((m) => m.id === id)?.name || '',
        settings: (at) => {
          ui.aiList.hidden = true;
          settings({ at });
        },
        // What runs by it stops now, and not at the next look at the server.
        ended({ backs, trusts }) {
          showTrusts(trusts);
          keysChanged();
          if (!desk.made.here) return;
          if (backs) desk.made.heardBacks(backs);
          desk.made.sitesChanged();
        },
      },
      wroteNote: (id) => S.notes && openPart('notes/notes.js', (m) => m.freshNote(id)),
      openSent: (id) => {
        ui.aiList.hidden = true;
        installBoard(id);
      },
      // The chains of Semantic cards are the server's; the cards this page runs hear of it here.
      off: (id, outlet) => {
        desk.made.fire(id, outlet);
        desk.pd.fire(id, outlet);
        lights.fire(id, outlet);
        for (const c of flows().cables) if (c.from === id && c.in === 'freeze' && c.out === outlet) video.freeze(c.to);
      },
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
      },
    });
  });
  /** The board that says how agents work, and its Step cards (steps.js). */
  const agentSteps = parts.part(async () =>
    (await get('agents/steps.js')).makeSteps(helpers, {
      pane: paneById,
      layout: () => board().layout,
      current: () => S.current,
      open: openMade,
      flush,
      boards: () => S.boards.filter((b) => b.id !== S.current).map((b) => ({ id: b.id, name: b.name })),
      go: (id) => whoDesk.go(S.current, id),
      who: (conn) => ais.here?.nameOf(conn) || '',
      save: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
      },
    }),
  );
  /** The steps to connect an AI. restore: what has the focus after. */
  const connectAi = (restore) =>
    openPart('settings/connect.js', (m) =>
      m.openConnect({ el, iconButton, labelFor, connectors: S.connectors, email: S.person || S.email, restore }),
    );
  /** Key cards: a saved key, and which cards may use it (key.js). */
  const key = parts.part(async () => {
    const { makeKey } = await get('cards/key.js');
    return makeKey(helpers, {
      pane: paneById,
      layout: () => board().layout,
      boardId: () => board().id,
      titleOf,
      flush,
      settings: apiKeys,
      codeOf: (id) => desk.made.codeOf(id),
      reaches: (id) => reaching(joined(S.boards), [id]),
      changed: keysChanged,
      named: () => {
        for (const p of board().layout.panes) if (p.app === 'key') showTitle(p.id, titleOf(p));
      },
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        touch();
        showTitle(id, titleOf(p));
      },
    });
  }, ['sole']);
  /** The ids of the pictures a Style card gives on, or null until they're known: then the cords are gone through again. */
  function passedBy(id) {
    if (style.here) return style.picturesOf(id);
    style.come().then(flowSoon, () => {});
    return null;
  }
  /** Style cards: how pictures should look (style.js). */
  const style = parts.part(async () =>
    (await get('cards/style.js')).makeStyle(helpers, {
      wrote,
      flush,
      changed: () => {
        flowSoon();
        if (ai.here) ai.show();
      },
      kept: () => ai.here && ai.refresh(), // what the cards' AIs get of it may be another now
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        if (!p.title) delete p.title;
        touch();
        showTitle(id, titleOf(p));
      },
      users: (id) => board().layout.cables.filter((c) => c.from === id && c.out === 'style').length,
    }),
  );
  /** Video cards: clips made by Google (shot.js). */
  const shot = parts.part(async () =>
    (await get('cards/shot.js')).makeShot(helpers, {
      wrote,
      still: (from) => stillOf(from),
      changed: flowSoon,
      pane: paneById,
      flush,
      addKey: (card) => apiKeys('gemini', { asked: { card, saved: () => shot.refresh() } }),
      used: () => {
        keyUsed();
        if (S.ai) ai.refresh();
      },
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        showTitle(id, titleOf(p));
      },
    }),
  );
  /** A card used a key: the Key cards count again, once for several in a row. */
  let keyTimer = 0,
    ranLast = '';
  function keyUsed() {
    clearTimeout(keyTimer);
    keyTimer = setTimeout(() => key.refresh(), 800);
  }
  /** What may use a key is different now: the cards that need one look again. */
  function keysChanged() {
    if (S.ai) ai.refresh();
    desk.made.keysChanged();
    key.refresh();
    shot.refresh();
  }
  /** Someone plugged a Key card in: that's a yes for that card, sent with the board. For code they didn't write, or a card not ready to say whose it is, the Key card asks. */
  function keyYes(cord) {
    const via = paneById(cord.from),
      to = paneById(cord.to),
      code = to.app === 'made' ? desk.made.codeOf(to.id) : null,
      b = board();
    if (!via.key) return;
    yeses.set(b.id, yeses.get(b.id) || []); // once the cord is saved, the cards look again, also where it waits for Allow
    if (to.app === 'made' && (!code || code.by !== 'you' || code.given || code.held))
      return flash(`Press Allow on the Key card to let “${titleOf(to)}” use the key.`);
    yeses.set(b.id, [
      ...(yeses.get(b.id) || []).filter((y) => y.via !== via.id || y.card !== to.id),
      { via: via.id, card: to.id, key: via.key, ...(code ? { stamp: code.stamp } : {}) },
    ]);
    if (key.here && !key.only(via.id))
      flash('To keep this key from every other card, tick “Only where plugged in” on it.');
  }
  /** Cords from a Key card were taken away. Without the switch the saved key still works for these cards, so say so. */
  function keyOff(cords) {
    if (cords.some((x) => x.in === KEY_IN)) {
      const id = board().id;
      yeses.set(id, yeses.get(id) || []);
    } // once that's saved, the cards look again
    const c = cords.find((x) => x.in === KEY_IN && ['ai', 'paint', 'route'].includes(paneById(x.to)?.app));
    if (c && key.here && paneById(c.from)?.key && !key.only(c.from))
      flash(
        `“${titleOf(paneById(c.to))}” can still use the key saved in Settings. “Only where plugged in” stops that.`,
      );
  }
  /** A custom card asked Claude something itself: look at what it used, once for several in a row. */
  let usedTimer = 0;
  const usedSoon = () => {
    clearTimeout(usedTimer);
    if (S.ai) usedTimer = setTimeout(ai.refresh, 600);
  };
  /** The agents they trust, and the shield in the top bar (trust.js). It comes with the custom cards, or when somebody is trusted. */
  const trust = parts.part(async () => {
    const t = (await get('agents/trust.js')).makeTrust(helpers, {
      button: () => ui.trusted,
      panel: () => ui.trusts,
      taken: () => S.bar?.out.trust || [],
      pin: () => desk.pins?.button('trust'),
      told: (ids, list) => {
        S.trusts = list;
        desk.made.here?.trusts(ids);
      },
      ended: () => desk.made.here?.untrusted(),
    });
    t.show(S.trusts);
    await t.resume();
    return t;
  });
  const showTrusts = (list) => {
    if (!list) return;
    S.trusts = list;
    if (trust.here) trust.show(S.trusts);
    else if (S.trusts.length) parts.also(trust);
  };
  return {
    ai,
    spot,
    listen,
    usage,
    wrong,
    looksForWrong,
    showWrong,
    wrongItem,
    whoDesk,
    showCard,
    ais,
    agentSteps,
    connectAi,
    key,
    style,
    shot,
    keyUsed,
    keysChanged,
    keyYes,
    keyOff,
    usedSoon,
    trust,
    showTrusts,
  };
}
