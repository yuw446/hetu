// X-ray on the desk: turning it on and off, what a press does while it's on, and the marks and numbers on the cards and cords an answer names. Its
// panel, where they ask, is xray.js, which comes when it's first turned on.
// The desk hands over what it needs, by its names there (makeXraying's call in desk.js). What's made later there is read as desk.name.
import { cameraTransform, centred, fit, READS } from '../boards/camera.js';
import { portsOf, wordOf, useOf, sameCord } from '../cords/patch.js';
import { leave, marksLeave, numberOn, ringOn } from './xray-rings.js';
import { roomOf } from '../boards/space.js';
import { isFolder, coverOf, frameOf, OUT } from '../boards/folder.js';
import { litOf } from '../cords/pointing.js';
import { icon, setIcon, THINGS } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';
import { isBoardCard, isUnder, wayOf } from '../boards/nest.js';
import { get } from '../shared/parts.js';
import { openMenu } from '../shared/menu.js';
import { settle } from '../shared/settle.js';
import { drawWay } from './xray-way.js';
import { cardPicture } from './xray-picture.js';
import { layBelow } from './xray-below.js';
import { boardTalk, framedBy } from './board-talk.js';
import { wirePress } from './xray-press.js';
const STILL = matchMedia('(prefers-reduced-motion: reduce)');
const CLOSE = 0.7; // the least at which a control in a card is pointed at itself
export function makeXraying(desk) {
  const {
      madeOf,
      iconOf,
      accentOf,
      PHONE,
      S,
      dirty,
      board,
      its,
      here,
      flush,
      ui,
      toggleMenu,
      kinds,
      togglePanel,
      endUndo,
      flash,
      paneEls,
      helpers,
      missing,
      showFixed,
      hasHowto,
      nameOn,
      nameOnFor,
      svgEl,
      paneById,
      whoDesk,
      made,
      nameSockets,
      controlsOf,
      controlsIn,
      drawCordsNext,
      clearSelected,
      endTrace,
      showTrace,
      slideBy,
      glide,
      lookInside,
      closeInside,
      unfocus,
      theTalks,
      canTalk,
      closeDeckView,
      menuIcon,
      menuSize,
    } = desk,
    { el } = helpers;
  // ---------- X-ray: asking what's on the board (xray.js) ----------
  let xray = null,
    xrayOn = '',
    xrayTurn = 0,
    instead = false, // another AI answers in the place of the board's chat
    joined = false; // xrayOn: the board it's on for, also while its file is on its way. joined: it's the board's panel, with its chat (board-panel.js)
  const canXray = () => !OPEN && !S.home && S.owner && !!S.ai;
  /** Whether X-ray is on: for this board, or at all. */
  const xrays = (id = null) => !!xrayOn && (id === null || xrayOn === id);
  /** Whether a press points and the board is held still. Beside the board's chat it's only while they point, on the map or on the tour. */
  const holds = (id = null) => xrays(id) && (!joined || !!xray?.holds());
  xrays.hold = holds;
  xrays.rest = () => (joined ? xray?.rest() : endXray());
  const xrayItem = (id) =>
    !canXray() || id !== here().id
      ? null
      : xrays()
        ? { label: 'Turn off X-ray', icon: 'xray', onSelect: () => xrays.rest() }
        : { label: 'X-ray', icon: 'xray', disabled: S.offline, onSelect: (by) => startXray('', by === 'mode') };
  /** The card that one of its own ids stands for on the board as it's laid out, and the other way round: a card of a board that's shown as a card is that board's card. */
  const xrayPane = (id) => {
    const way = board().inside;
    return paneById(way ? `${way}.${id}` : id);
  };
  const xrayOwn = (id) => {
    const way = board().inside,
      rest = way ? id.slice(way.length + 1) : id;
    return rest.split('.')[0];
  };
  const xrayCord = (c) => {
    const way = board().inside,
      x = (id) => (way ? `${way}.${id}` : id);
    return board().layout.cables.find((y) => sameCord(y, { ...c, from: x(c.from), to: x(c.to) }));
  };
  /** X-ray on, pointing at one card, with the question ready to send. It isn't sent by itself, since an answer can cost something. Answers whether X-ray can be used. */
  function explainCard(id) {
    if (!canXray()) return false;
    if (xrays()) xray?.about(xrayOwn(id), EXPLAIN);
    else startXray(xrayOwn(id));
    return true;
  }
  const EXPLAIN = 'What does this card do, and how do I use it?';
  /** A cord they pressed while it's on, by its cards' own ids. */
  const xrayPoint = (cord) => xray?.pointCord(cord),
    xrayBack = () => !!xray?.back(); // one step back in its panel: whether there was one
  /** The board is held from now on: nothing is chosen or open on it. */
  function still() {
    endUndo();
    clearSelected();
    endTrace();
    togglePanel(false);
    toggleMenu(false);
    closeDeckView();
    nameSockets();
    showFixed();
  }
  addEventListener('hetu:computers', () => xray?.look()); // who can answer is another list now (ais.js)
  let held = false;
  /** The board's panel, with its chat in it. Answers whether it's there. */
  async function openPanel(chat) {
    if (xrays()) endXray();
    const mine = ++xrayTurn;
    xrayOn = here().id;
    joined = true;
    togglePanel(false);
    let m;
    try {
      m = await get('agents/board-panel.js');
    } catch (e) {
      if (mine === xrayTurn) endXray();
      missing(e);
      return false;
    }
    if (mine !== xrayTurn) return false;
    held = false;
    xray = m.makeBoardPanel(
      helpers,
      {
        ...forPanel(),
        held: () => {
          const now = holds();
          if (now !== held) {
            held = now;
            if (now) still();
            else if (ui.undo.dataset.fixed) endUndo();
            nameSockets();
            showFixed();
          }
          showXray();
        },
      },
      chat,
    );
    document.body.append(xray.root);
    showXray();
    return true;
  }
  framedBy({ open: openPanel, close: endXray, end: () => joined && endXray(), show: () => board() && showXray() });
  async function startXray(about = '', quiet = false) {
    // about: a card to have explained. quiet: a mode opened it, so what has the keyboard keeps it
    if (!canXray() || xrays()) return;
    if (S.offline) return flash('X-ray needs the connection. Try again when you’re back online.');
    const at = here().id;
    await boardTalk.known();
    if (at !== here().id || xrays()) return;
    if (boardTalk.can()) {
      await boardTalk.start(quiet);
      if (!joined || !xray) return;
      if (about) xray.about(about);
      else xray.aim();
      return;
    }
    return openXray(about, quiet);
  }
  /** who: another AI in place of the board's chat, with a way back to it. */
  async function openXray(about = '', quiet = false, who = '') {
    if (S.focused) unfocus();
    if (!quiet) document.activeElement?.blur?.();
    const mine = ++xrayTurn;
    xrayOn = here().id;
    still();
    let m;
    try {
      m = await get('agents/xray.js');
    } catch (e) {
      if (mine === xrayTurn) endXray();
      return missing(e);
    }
    if (mine !== xrayTurn) return;
    instead = !!who;
    const back = () => {
      endXray();
      boardTalk.start();
    };
    xray = m.makeXray(helpers, who ? { ...forPanel(), who, back } : forPanel());
    document.body.append(xray.root);
    showXray();
    if (about) xray.about(about, EXPLAIN);
    if (!quiet) xray.focus();
  }
  /** What a panel can ask of the desk, and do on it (xray.js, board-panel.js). */
  const forPanel = () => ({
    api,
    board: () => ({ id: xrayOn, name: its(xrayOn)?.name || 'this board' }),
    ended: () => endXray(),
    other: (who) => {
      boardTalk.close();
      openXray('', false, who);
    },
    saved: async () => {
      if (dirty.size) await flush().catch(() => {});
      return dirty.size ? 'The board isn’t saved yet. Try again in a moment.' : '';
    },
    texts: () => made.here?.keepTexts().catch(() => {}), // what the cards give out by now, saved
    card: (id) => {
      const p = xrayPane(id);
      return p
        ? {
            name: nameOn(p),
            icon: iconOf(p),
            accent: accentOf(p),
            thing: isFolder(p) ? 'stack' : isBoardCard(p) ? 'board' : 'card',
          }
        : null;
    },
    cord: (c) => {
      const x = xrayCord(c);
      return x ? `${nameOnFor(x.from)} to ${nameOnFor(x.to)}` : null;
    },
    inside: (id) => {
      const p = xrayPane(id);
      return p
        ? [...controlsOf(p), ...(p.app === 'made' ? made.here?.fields(p.id) || [] : [])]
            .map((c) => ({ is: 'control', name: c.name, label: c.label, type: c.type }))
            .concat(((p.app === 'made' && made.here?.displays(p.id)) || []).map((d) => ({ is: 'display', ...d })))
        : [];
    },
    light: () => {
      made.here?.where();
      showXray();
      if (!board()) return;
      showTrace();
      drawCordsNext();
    },
    show: (ids, close) => xrayShow(ids.map(xrayPane).filter(Boolean), close ? CLOSE : READS),
    /** One card in the middle of the board's room, as near as it's read, with what's round it still in sight. */
    near: (id) => xrayShow([xrayPane(id)].filter(Boolean), READS, true),
    below: (root) => !PHONE.matches && layBelow(root),
    shut: closeInside,
    cards: () => [...new Set(board().layout.panes.map((p) => xrayOwn(p.id)))],
    talks: (id) => {
      const p = xrayPane(id);
      return !!p && canTalk(p);
    },
    menu: (at, items, title = 'Give this to', { over, ...more } = {}) => {
      const r = at.getBoundingClientRect();
      openMenu(r.left, over ? over.getBoundingClientRect().top - 4 : r.bottom + 4, items, {
        title,
        icon: menuIcon,
        size: menuSize(),
        restore: at,
        up: !!over,
        by: over || at,
        ...more,
      });
    },
    chats: theTalks,
    look: (id) => {
      const p = xrayPane(id);
      endXray();
      if (p)
        theTalks()
          .then((t) => t.start(p.id))
          .then((no) => no && flash(no), missing);
    },
    open: (id, top) => {
      const p = xrayPane(id);
      if (p) lookInside(p.id, top);
    },
    map: () => get('agents/xray-map.js'),
    tour: () => get('agents/xray-tour.js'),
    mapped: xrayMapped,
    picture: (id) => cardPicture(desk, xrayPane(id)),
    go: (b, c) => whoDesk.go(b, c),
    cover: (root) => {
      document.body.classList.toggle('xray-mapped', !!root);
      if (root) ui.stage.after(root);
    },
    howto: async (id) => {
      const p = xrayPane(id);
      if (!p) return { error: 'That card isn’t here any more.' };
      if (p.app !== 'made') return { text: (await get('cards/howto.js')).howtoFor(p) || '' };
      const r = await made.howto(p.made);
      return r.ok ? r : { error: r.error || 'That didn’t work. Try again.' };
    },
  });
  /** The open board for X-ray's map: its cards with what each says it does, in the words it has already, and what flows along its cords. A stack isn't a card here, and a board shown as a card is one. */
  function xrayMapped() {
    const way = board().inside,
      l = board().layout,
      all = kinds(),
      mine = l.panes.filter((p) => p.id !== OUT && wayOf(p.id) === way && (!isFolder(p) || isBoardCard(p)));
    const does = (p) => {
      if (p.empty) return 'An empty card, for you to fill';
      if (p.app === 'made') return madeOf(p)?.about || '';
      if (isBoardCard(p)) {
        const n = its(p.board)?.layout.panes.length;
        return n === undefined ? 'A board' : `A board of ${n} card${n === 1 ? '' : 's'}`;
      }
      const same = all.filter((k) => k.app === (p.app === 'away' ? p.was : p.app) && !k.saved);
      return (same.find((k) => k.pane?.ways && k.pane.ways.length === p.ways?.length) || same[0])?.about || '';
    };
    const flows = (c) => {
      const p = paneById(c.from),
        port = p && portsOf(p).out.find((x) => x.name === c.out);
      return port ? useOf(port, p) || wordOf(port, p) : '';
    };
    return {
      cards: mine
        .toSorted((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1))
        .map((p) => ({
          id: xrayOwn(p.id),
          name: nameOn(p),
          icon: iconOf(p),
          accent: accentOf(p),
          says: does(p),
          made: p.app === 'made',
          page: p.app === 'site',
          howto: hasHowto(p),
        })),
      cords: l.cables
        .filter((c) => isUnder(c.from, way) && isUnder(c.to, way))
        .map((c) => ({ from: xrayOwn(c.from), to: xrayOwn(c.to), says: flows(c) }))
        .filter((c) => c.from !== c.to),
    };
  }
  /** Turn it off: the talk goes, and the board is as it was. */
  function endXray() {
    if (!xrayOn) return;
    xrayTurn++;
    const x = xray;
    xray = null;
    xrayOn = '';
    joined = instead = false;
    x?.stop();
    if (ui.undo.dataset.fixed) endUndo();
    showFixed();
    if (board()) {
      showTrace();
      drawCordsNext();
    }
    if (!ui.xray.hidden && !PHONE.matches) ui.xray.focus({ preventScroll: true });
  }
  /** Its button, and the marks on the cards that are pointed at or named in the answer. */
  function showXray() {
    if (xrays() && (here().id !== xrayOn || !canXray())) return endXray(); // another board: this talk was about the last one
    const on = xrays(),
      can = canXray();
    ui.xray.hidden = !can || (boardTalk.can() && (!on || joined || instead));
    boardTalk.held(instead); // the board's own button has it too
    document.body.classList.toggle('can-xray', !ui.xray.hidden);
    document.body.classList.toggle('xraying', on);
    document.body.classList.toggle('xray-holds', holds());
    setIcon(
      ui.xray,
      'xray',
      'X-ray',
      on ? 'X-ray is on. Press to turn it off' : 'X-ray: ask what these cards are and how they work',
    );
    ui.xray.setAttribute('aria-pressed', String(on));
    ui.xray.disabled = !on && S.offline;
    const l = board().layout,
      stands = (id) => {
        const p = xrayPane(id);
        return p && (coverOf(l, p)?.id || p.id);
      },
      aimed = new Set((xray?.pointed().cards || []).map(stands));
    for (const [id, node] of paneEls) node.classList.toggle('xray-on', aimed.has(id));
    xrayNumbers();
    for (const node of paneEls.values()) ringOn(node, el);
    if (on) xray?.sync();
  }
  /** The numbers an answer gives: a card's in its bar, or on its corner where the bar is too small to read, and a cord's on the cord itself, as large as ever at any zoom.
   *  On a phone, where a card says what feeds it, a cord's is there. What's folded away in a stack has its number on the stack. */
  function xrayNumbers() {
    const told = xray?.lit(),
      now = told?.now,
      l = board()?.layout,
      phone = PHONE.matches;
    let layer = ui.stage.querySelector(':scope > .xray-marks:not(.leaving)');
    if (!told && !layer && !document.querySelector('.pane .xray-n')) return; // a phone has no layer
    const stands = (id) => {
        const p = xrayPane(id);
        return p && (coverOf(l, p) || p).id;
      },
      onCard = new Map(),
      onCord = [],
      put = (id, n) => {
        if (id && n) onCard.set(id, [...(onCard.get(id) || []), n]);
      };
    for (const [id, n] of told?.cards || []) put(stands(id), n);
    let nowOn = now?.card ? stands(now.card) : ''; // the card it points at just now
    let box = null; // where a part of a card is that it points at
    const within = []; // the controls and displays that show, each with its place on the board
    for (const x of told?.inside || []) {
      const p = xrayPane(x.card),
        node = p && paneEls.get(p.id),
        r =
          node &&
          !phone &&
          stands(x.card) === p.id &&
          l.camera.scale >= CLOSE &&
          !desk.far.on() &&
          controlsIn(p, x.is === 'display').get(x.name);
      const its = now?.within && x.card === now.within.card && x.is === now.within.is && x.name === now.within.name;
      if (r)
        within.push({
          n: String(x.n),
          key: [x.card, x.is, x.name].join(' '),
          its,
          is: x.is,
          sign: THINGS[x.is].sign,
          ring: {
            x: node.offsetLeft + node.clientLeft + r.x,
            y: node.offsetTop + node.clientTop + r.y,
            w: r.w,
            h: r.h,
            round: r.round,
          },
        });
      else if (x.n) put(stands(x.card), x.n);
      if (its && r) box = within.at(-1).ring;
      else if (its && p) nowOn = stands(x.card); // too small to see, or on a phone: its card
    }
    if (nowOn) box = roomOf(paneById(nowOn));
    for (const c of told?.cords || []) {
      const cord = xrayCord(c),
        from = stands(c.from),
        to = stands(c.to);
      if (cord && from === to) put(from, c.n);
      else if (cord && c.n) onCord.push({ cord, from, to, n: c.n, its: !!now?.cord && sameCord(c, now.cord) });
    }
    const scale = l.camera.scale,
      small = !phone && scale < CLOSE,
      says = (all) => [...all].sort((a, b) => a - b).join(', ');
    for (const [id, node] of paneEls) {
      node.classList.toggle('xray-now', id === nowOn);
      ringOn(node, el);
      const n = !small && onCard.get(id);
      numberOn(node, n ? says(n) : '', el);
      const from = phone && node.querySelector('.pane-from');
      if (!from) continue;
      const into = onCord.filter((c) => c.to === id).map((c) => c.n);
      for (const x of from.querySelectorAll('.xray-n')) x.remove();
      if (into.length) from.prepend(el('b', { class: 'xray-n' }, icon('cord'), says(into)));
    }
    if (!told || phone) {
      drawWay(helpers, ui.stage, null);
      return leave(layer);
    }
    if (!layer) {
      layer = el('div', { class: 'xray-marks', 'aria-hidden': 'true' });
      ui.stage.append(layer);
    }
    const run = ({ cord, from, to }) => {
      if (!desk.far.on()) return desk.drawnPaths.find((x) => sameCord(x.cable, cord))?.points;
      const d = desk.far.way(from, to);
      if (!d) return null;
      const line = svgEl('path', { d }),
        long = line.getTotalLength();
      return Array.from({ length: 11 }, (_, i) => line.getPointAtLength((long * i) / 10));
    };
    const items = [
      ...(small
        ? [...onCard].map(([id, n]) => {
            const b = roomOf(paneById(id));
            return { n: says(n), its: id === nowOn, at: { x: b.x, y: b.y } };
          })
        : []),
      ...within.map((x) => ({ ...x, at: { x: x.ring.x + 22 / scale, y: x.ring.y } })),
      ...onCord
        .map((c) => ({ n: String(c.n), its: c.its, sign: 'cord', points: run(c) }))
        .filter((x) => x.points?.length),
    ];
    const spots = xray.spots(items, { w: 40 / scale, h: 24 / scale });
    layer.style.transform = cameraTransform(l.camera);
    layer.style.setProperty('--back', String(1 / scale));
    layer.classList.toggle('has-now', !!now);
    const marks = items.flatMap((x, i) => [
      x.ring
        ? el('i', {
            class: `xray-ring is-${x.is}${x.its ? ' is-now' : ''}`,
            'data-key': `ring ${x.key}`,
            style: {
              left: `${x.ring.x}px`,
              top: `${x.ring.y}px`,
              width: `${x.ring.w}px`,
              height: `${x.ring.h}px`,
              'border-radius': `${Math.max(4, x.ring.round)}px`,
            },
          })
        : null,
      el(
        'b',
        {
          class: `xray-n${x.its ? ' is-now' : ''}`,
          'data-key': x.n,
          style: { left: `${spots[i].x}px`, top: `${spots[i].y}px` },
        },
        x.sign ? icon(x.sign) : null,
        x.n,
      ),
    ]);
    marksLeave(layer, () => settle(layer, marks));
    const cordAt = items.findIndex((x) => x.its && x.points);
    if (cordAt >= 0) box = { ...spots[cordAt], w: 0, h: 0 };
    drawWay(helpers, ui.stage, box && { box, name: now.name, of: now.of, go: xray.goNow }, l.camera);
  }
  /** What an answer names, as the board fades back round it (showTrace), or null. A cord that's pointed at is lit with its cards. */
  function xrayLit(l) {
    if (!xray || !l || xray.fades?.() === false) return null; // beside its chat the board stays as it is, with the numbers on it
    const told = xray.lit(),
      aimed = xray.pointed();
    if (!told && !aimed.cords.length) return null;
    const cords = (told ? told.cords : aimed.cords).map(xrayCord).filter(Boolean),
      panes = [...(told ? [...told.cards.keys(), ...told.inside.map((x) => x.card)] : aimed.cards)]
        .map(xrayPane)
        .filter(Boolean);
    return cords.length || panes.length ? litOf(l, panes, cords) : null;
  }
  /** When the view last moved by itself. For a moment after that a question on a card takes no press: it may have come under the pointer just then. */
  let movedAt = -Infinity;
  const moving = () => (PHONE.matches ? 1600 : 1100); // ms: the move, and 600 after it
  /** Bring cards into view, no closer than they are now unless they're drawn smaller than least. */
  function xrayShow(panes, least, near = false) {
    movedAt = performance.now();
    const l = board().layout,
      all = [...new Set(panes.map((p) => coverOf(l, p) || p))];
    if (!all.length) return;
    if (PHONE.matches)
      return void paneEls
        .get(all[0].id)
        ?.scrollIntoView({ block: 'start', behavior: STILL.matches ? 'auto' : 'smooth' });
    const r = ui.stage.getBoundingClientRect(),
      cam = l.camera,
      boxes = all.map((p) => (p.open ? frameOf(l, p.id) : roomOf(p)));
    if (near)
      return void glide(new Map(), () => {
        const round = boxes.map((b) => ({ x: b.x - b.w * 0.6, y: b.y - b.h * 0.6, w: b.w * 2.2, h: b.h * 2.2 }));
        return fit(round, r.width, r.height, 24);
      });
    const seen =
      cam.scale >= least &&
      boxes.every(
        (b) =>
          b.x * cam.scale + cam.x >= 0 &&
          b.y * cam.scale + cam.y >= 56 &&
          (b.x + b.w) * cam.scale + cam.x <= r.width &&
          (b.y + b.h) * cam.scale + cam.y <= r.height,
      );
    if (!seen)
      glide(new Map(), () => {
        const c = fit(boxes, r.width, r.height, 72);
        return c.scale <= cam.scale || cam.scale < least ? c : centred(boxes, cam.scale, r);
      });
  }
  const wireXray = () =>
    wirePress(
      { ui, slideBy, paneById, desk },
      {
        holds,
        moving: () => performance.now() - movedAt < moving(),
        point: (id, part) => xray?.point(xrayOwn(id), part),
      },
    );
  return {
    canXray,
    xrays,
    xrayItem,
    explainCard,
    xrayPoint,
    xrayBack,
    startXray,
    endXray,
    showXray,
    xrayNumbers,
    xrayLit,
    wireXray,
  };
}
