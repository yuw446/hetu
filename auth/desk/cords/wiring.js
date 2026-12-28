// Working with cords: plugging in, pulling one out, wireless ones and their tags, and the menus of cords and ports.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { screenToWorld } from '../boards/camera.js';
import {
  CONTROLS,
  KEY_IN,
  MAX_JOIN,
  controlAt,
  withControl,
  portsOf,
  isLive,
  wideOf,
  shortOf,
  wordOf,
  refusal,
  plugged,
  picturesInto,
  sameCord,
} from './patch.js';
import { schemaAt } from './text-kinds.js';
import { gathered } from './forms.js';
import { between, picked } from './picking.js';
import { makeGoesAs } from './goes-as.js';
import { makeAnother } from './another.js';
import { makeDrives } from './drives.js';
import { get } from '../shared/parts.js';
import { routes, roundPath } from './route.js';
import { boxOf } from './boxes.js';
import { alongWay, closestTo, tubeOf } from './strands.js';
import { build, makeFollowing } from './keep.js';
import { freeSpot } from '../boards/space.js';
import { whyNotBy } from '../boards/layers.js';
import { isFolder, coverOf, roomsOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { isSocket, isToolCord } from '../agents/uses.js';
import { needsYes } from '../agents/ais-out.js';
import { AWAY, isUnder, ownId, joined } from '../boards/nest.js';
import { openMenu } from '../shared/menu.js';

export function makeWiring(desk) {
  const {
    VIDEO_W,
    VIDEO_H,
    iconOf,
    accentOf,
    labelFor,
    fill,
    el,
    S,
    board,
    cardId,
    touch,
    showNew,
    ui,
    kinds,
    toBoard,
    openFinder,
    fitsIn,
    flash,
    cordsNow,
    showOnce,
    paneEls,
    fixed,
    held,
    asFixed,
    shutBy,
    titleOf,
    nameOn,
    nameOnFor,
    showEmpty,
    svgEl,
    paneById,
    titleFor,
    endsOf,
    portsHere,
    cordInto,
    video,
    ais,
    key,
    keyYes,
    keyOff,
    made,
    aboutPort,
    nameSockets,
    peek,
    onTop,
    controlsOf,
    controlOf,
    controlsIn,
    sides,
    controlItems,
    standing,
    portPoint,
    cordEnds,
    cordKey,
    cordSteady,
    pullSteady,
    kindOf,
    liveCord,
    thick,
    lines,
    drawCords,
    flowSoon,
    shownFaces,
    wishItem,
    sfx,
    ownerOf,
    cardAt,
    placeOf,
    numberInto,
    toCard,
  } = desk;
  // ---------- wireless cords: the line is hidden, and a tag at each end says where it goes, like Pd's send and receive ----------
  /** The wireless cords that aren't being shown just now. */
  const leaves = (c) => {
    const { inside } = board();
    return !!inside && isUnder(c.from, inside) !== isUnder(c.to, inside);
  };
  function unseenCords() {
    const l = board().layout,
      stands = (id) => coverOf(l, paneById(id))?.id || id;
    // Nor can one that goes out of the board they went into: its other end isn't on the page.
    return l.cables.filter(
      (c) =>
        (leaves(c) || (c.wireless && !desk.lit?.cords.has(c))) &&
        paneById(c.from) &&
        paneById(c.to) &&
        stands(c.from) !== stands(c.to),
    );
  }
  const tags = new WeakMap(); // a port → its tag
  /** cords: the port's wireless ones. stub: how far from the port's middle they leave it. */
  function showTag(port, cords, stub) {
    let tag = tags.get(port);
    if (!cords.length) {
      tag?.classList.add('gone');
      return;
    } // it fades, and waits there in case they come back
    const beside = port.matches('.side, .side-tab'),
      side = port.dataset.side || 'in',
      right = beside && side === 'out',
      others = cords.map((c) => paneById(side === 'out' ? c.to : c.from)),
      one = others.length === 1 ? others[0] : null;
    const text = one ? nameOn(one) : `${others.length} cards`,
      x = beside
        ? port.offsetLeft + (right ? port.offsetWidth : 0)
        : parseFloat(port.style.getPropertyValue('--c')) + stub,
      y = beside ? port.offsetTop + port.offsetHeight / 2 + stub : 0;
    // Its name has the room up to the next port that something is plugged into, or to the card's edge.
    const node = port.closest('.pane'),
      next = [...node.querySelectorAll(`:scope > .port.${side}`)]
        .filter((p) => p !== port && p.matches('.plugged'))
        .map((p) => parseFloat(p.style.getPropertyValue('--c')) - 20)
        .filter((v) => v > x);
    const room = beside ? 144 : Math.round(Math.min(...next, node.offsetWidth) - x + 10);
    const key = [
      text,
      x,
      y,
      room,
      one ? [iconOf(one), accentOf(one)] : '',
      others.map((p) => p.id),
      liveCord(cords[0]),
    ].join('|');
    if (!tag) {
      tag = el('div', {});
      tag.port = port;
      tags.set(port, tag);
      port.after(tag);
    }
    tag.className = `air ${right ? 'right' : beside ? 'left' : side}${liveCord(cords[0]) ? ' live' : ''}${room < 60 ? ' tight' : ''}${stub ? ' beside' : ''}`;
    tag.cords = cords;
    if (tag.dataset.key === key) return;
    tag.dataset.key = key;
    Object.assign(tag.style, { left: `${beside ? x : x - 1}px`, top: beside ? `${y}px` : '' });
    const names = `${side === 'out' ? 'Goes to' : 'Comes from'} ${others.map(nameOn).join(', ')}, without a line`;
    fill(
      tag,
      el(
        'button',
        {
          type: 'button',
          title: names,
          'aria-label': names,
          ...(one ? {} : { 'aria-haspopup': 'menu' }),
          style: { '--of': one ? accentOf(one) : 'var(--dim)', maxWidth: `${Math.max(22, Math.min(144, room))}px` },
          onclick: (e) => {
            if (tag.cords.length === 1) return desk.pressCord(tag.cords[0]);
            const r = e.currentTarget.getBoundingClientRect(),
              m = tagMenu(tag);
            openMenu(r.left, r.bottom + 4, m.items, {
              title: m.title,
              icon: desk.menuIcon,
              size: desk.menuSize(),
              restore: e.currentTarget,
            });
          },
        },
        one ? icon(iconOf(one)) : icon('wireless'),
        room < 60 && one ? null : el('span', {}, room < 60 ? String(others.length) : text),
      ),
    );
  }
  const formItem = makeGoesAs(desk),
    anotherItems = makeAnother(desk, (cord) => plug(cord));
  function setWireless(cord, on) {
    if (held(cord.to)) return;
    const c = board().layout.cables.find((x) => sameCord(x, cord));
    if (!c) return;
    if (on) c.wireless = true;
    else delete c.wireless;
    if (on && desk.traced?.cord && sameCord(desk.traced.cord, c)) desk.endTrace();
    touch();
    drawCords();
  }
  /** What can be done with a cord, from its line or its tag. */
  const cordItemsOf = (cord) =>
    asFixed(
      [
        fixed(cord.to)
          ? null
          : {
              label: desk.tracedCord() === cord ? 'Show the whole board again' : 'Show only the cards it joins',
              icon: 'cord',
              onSelect: () => desk.pressCord(cord),
            },
        addItem(cord),
        formItem(cord),
        wishItem('Make a wish here…', () => ({ cord: { from: cord.from, out: cord.out, to: cord.to, in: cord.in } })),
        leaves(cord)
          ? null
          : cord.wireless
            ? { fix: true, label: 'Show its line', icon: 'cord', onSelect: () => setWireless(cord, false) }
            : { fix: true, label: 'Make wireless', icon: 'wireless', onSelect: () => setWireless(cord, true) },
        {
          fix: true,
          label: `Unplug ${nameOnFor(cord.from)} from ${nameOnFor(cord.to)}`,
          icon: 'close',
          onSelect: () => unplug(cord),
        },
      ].filter(Boolean),
      shutBy(cord.to),
    );
  /** Not for a key's cord, a tool's or one between a map's parts, which nothing runs through, nor for one whose other end isn't on the page. */
  function addItem(cord) {
    if (leaves(cord) || ['key', 'link', undefined].includes(kindOf(cord))) return null;
    return kinds().some((k) => fitsIn(cord, k))
      ? { fix: true, label: 'Add a card in between…', icon: 'plus', onSelect: () => openFinder(null, null, cord) }
      : { label: 'No card fits in between', icon: 'plus', disabled: true };
  }
  function tagMenu({ cords, port }) {
    const out = port.dataset.side === 'out',
      other = (c) => paneById(out ? c.to : c.from);
    if (cords.length === 1) return { title: 'Wireless cord', items: cordItemsOf(cords[0]) };
    const items = [
      ...cords.map((c) => ({ label: placeOf(other(c)), icon: iconOf(other(c)), items: () => cordItemsOf(c) })),
      'sep',
      cords.every(leaves)
        ? null
        : {
            fix: true,
            label: 'Show all their lines',
            icon: 'cord',
            onSelect: () => {
              for (const c of cords) setWireless(c, false);
            },
          },
    ];
    return {
      title: out ? 'Goes to' : 'Comes from',
      items: fixed(cords[0].to) ? asFixed(items, shutBy(cords[0].to), false) : items,
    };
  }
  const { followCords, isFollowing } = makeFollowing(desk, () => drawCords());
  /** Once a frame is enough while a card is dragged: a mouse can report more often than that. */
  let cordFrame = 0;
  function drawCordsNext() {
    if (isFollowing()) return; // followCords draws them in each frame as it is
    cordFrame ||= requestAnimationFrame(() => {
      cordFrame = 0;
      drawCords();
    });
  }
  function drawCordsSoon() {
    desk.cordsMoving = true;
    drawCordsNext();
  }
  /** The cord a press or a menu is for: of those side by side, the one closest to where the pointer went last. */
  const cordAt = (target) =>
    target.closest?.('.cord')
      ? desk.drawnPaths.find((c) => c.key === desk.aimed)?.cable ||
        board().layout.cables[Number(target.closest('.cord').dataset.i)]
      : null;
  function aimCord(e) {
    desk.aimed = e.target.closest?.('.cord')
      ? (desk.drawnPaths[
          closestTo(
            toBoard({ x: e.clientX, y: e.clientY }),
            desk.drawnPaths.map((c) => c.points),
          )
        ]?.key ?? null)
      : null;
    const finger = e.pointerType === 'touch';
    // While a button is down it stays as it was, so that a press doesn't make it blink. After a quick press the stage still holds the pointer for a moment, and all goes to it.
    if (e.type === 'contextmenu' || (!finger && (e.buttons || ui.stage.hasPointerCapture(e.pointerId)))) return;
    const now = finger ? null : desk.aimed;
    if (now !== desk.atHand) {
      desk.atHand = now;
      showAtHand();
    }
  }
  const blendColours = ({ cable }) =>
    [cable.from, cable.to].map((id) => {
      const p = paneById(id);
      return p && accentOf(coverOf(board().layout, p) || p);
    });
  /** A cord's line in the colour of the card it leaves, turning into that of the card it goes to. */
  function blendOf(cord) {
    const { points, round } = cord,
      [a, b] = blendColours(cord),
      g = svgEl('g', { class: 'cord-blend' });
    if (!a || !b) return null;
    const stop = (offset, t) => {
      const x = svgEl('stop', { offset });
      x.style.stopColor = `color-mix(in oklab, ${b} ${(t * 100).toFixed(1)}%, ${a})`;
      return x;
    };
    alongWay(points, round).forEach(({ d, from, to, start, end }, k) => {
      const id = `cord-blend-${k}`,
        shade = svgEl('linearGradient', {
          id,
          gradientUnits: 'userSpaceOnUse',
          x1: from.x,
          y1: from.y,
          x2: to.x,
          y2: to.y,
        }),
        many = Math.max(1, Math.ceil((end - start) * 8));
      for (let n = 0; n <= many; n++) shade.append(stop(n / many, start + ((end - start) * n) / many));
      g.append(shade, svgEl('path', { d, stroke: `url(#${id})` }));
    });
    return g;
  }
  /** The cord under the mouse is whole, lies on top of the others, and shows the colours of its two cards. */
  let blended = { g: null, as: '', blend: null }; // what's shown now: made again only when it's another cord, or runs or looks different
  function showAtHand() {
    const cord = desk.atHand && desk.drawnPaths.find((c) => c.key === desk.atHand),
      g = (cord && ui.cords.querySelector(`.cord[data-i="${cord.i}"]`)) || null,
      as = g ? [cord.d, ...blendColours(cord)].join('|') : '';
    if (g !== blended.g || as !== blended.as || (g && blended.blend && blended.blend.parentNode !== g)) {
      blended.blend?.remove();
      if (g !== blended.g) blended.g?.classList.remove('at-hand', 'blended');
      blended = { g, as, blend: g && blendOf(cord) };
      if (blended.blend) g.querySelector('.cord-line').after(blended.blend);
    }
    if (!g) return;
    g.classList.add('at-hand'); // a drawing that changed its class took these off
    g.classList.toggle('blended', !!blended.blend);
    if (g.nextElementSibling?.matches('.cord')) ui.cords.append(g);
  }

  /** A card the server runs reads the board as it's saved, so what comes out of a board card doesn't get to it yet. */
  const outOfReach = (layout, c) =>
    AWAY.has(layout.panes.find((p) => p.id === c.to)?.app) && c.from.includes('.') && !c.to.includes('.');
  const asksSite = (p) => !!made.here?.codeOf(p.id)?.hosts.length;
  function plug(cord) {
    if (held(cord.to)) return;
    const b = board(),
      control = controlOf(cord.to, cord.in),
      to = control && paneById(cord.to);
    const no =
      refusal(control ? withControl(b.layout, cord.to, control) : b.layout, cord, asksSite) ||
      (outOfReach(b.layout, cord)
        ? `${labelFor(paneById(cord.to).app)} cards can’t take anything from inside a board’s card yet.`
        : '');
    const past =
      !no &&
      b.layout.panes.find(
        (p) => p.off && !whyNotBy(b.layout, p.id) && whyNotBy({ ...b.layout, cables: plugged(b.layout, cord) }, p.id),
      );
    if (past) {
      sfx('refuse');
      flash(
        `${nameOn(past)} is passed by, and that card runs on Hetu’s server, which can’t go past it yet. Put it back first.`,
      );
      return;
    }
    if (no) {
      sfx('refuse');
      flash(no);
      return;
    }
    const was = cordsNow();
    sfx('plug', portsOf(paneById(cord.from)).out.find((x) => x.name === cord.out)?.type);
    if (control && !to.controls?.some((c) => c.name === control.name))
      to.controls = [...(to.controls || []), { name: control.name, type: control.type, label: control.label }];
    b.layout.cables = plugged(b.layout, cord);
    if (cord.in === KEY_IN) keyYes(cord);
    const out = paneById(cord.from)?.app === 'ais';
    if (out) aisOn(cord);
    showOnce(was);
    touch(b);
    if (out) aisOut(cord);
    drawCords();
    flowSoon();
    key.show();
    if (isToolCord(b.layout, cord)) desk.tool?.open(cord.from, cord.to); // the cord is no yes: that's a press on this panel
    otherKind(cord);
  }
  /** Say so when what the cord brings isn't the kind of text that socket is for. It stays plugged in: that's theirs to judge. */
  async function otherKind(cord) {
    const past = desk.numberTold(cord, nameOnFor(cord.to));
    if (past) return flash(past);
    const to = paneById(cord.to),
      port = (p, side, name) => ({
        ...(p && portsOf(p)[side].find((x) => x.name === name)),
        schema:
          p?.made &&
          schemaAt(
            S.made?.find((m) => m.id === p.made),
            side,
            name,
          ),
      }),
      into = port(to, 'in', cord.in);
    if (!into.kind && !into.schema) return;
    const text = desk.textInto(cord.to, cord.in).find((x) => x.id === cord.from)?.text,
      from = port(paneById(cord.from), 'out', cord.out);
    const { toldOf } = await get('cords/matching.js').catch(() => ({})), // offline, before it ever came: nothing to say
      told = toldOf?.(from, into, text, nameOnFor(cord.to));
    if (told) flash(told);
  }
  /** The first card plugged into the Connected AIs card turns it on. */
  function aisOn(cord) {
    const p = paneById(cord.from),
      l = board().layout;
    if (cord.out !== 'busy' && l.cables.filter((c) => c.from === p.id && c.out !== 'busy').length === 1) p.on = true;
  }
  /** And it says what leaves with it, on whatever board that ends. */
  function aisOut(cord) {
    const need = needsYes(
        joined(S.boards),
        ownId(cord.from),
        [cord.out],
        (x) => (x.app === 'made' && x.api ? ['?'] : []),
        () => false,
      ),
      leaves = need.some((n) => n.why === 'ai' || n.why === 'sends');
    if (cord.out === 'busy' && need.length)
      flash('The Busy number isn’t given to cards that could run an AI, send something out or change rows.');
    else if (leaves)
      flash('Names of your AIs, their tools and times would leave Hetu with this. It asks you each time.');
    else if (need.length) flash('It asks you each time before this runs.');
    setTimeout(() => ais.refresh());
  }
  function unplug(cord) {
    if (held(cord.to)) return;
    const b = board(),
      was = cordsNow();
    keyOff([cord]);
    sfx('unplug');
    b.layout.cables = b.layout.cables.filter((c) => !sameCord(c, cord));
    showOnce(was);
    touch(b);
    drawCords();
    flowSoon();
    key.show();
    if (paneById(cord.from)?.app === 'ais') ais.refresh();
  }
  /** The cord between a port and another card: from its outlet to that card's inlet, or the other way round. */
  function cordFrom(paneId, side, name, otherId, otherName) {
    return side === 'out'
      ? { from: paneId, out: name, to: otherId, in: otherName }
      : { from: otherId, out: otherName, to: paneId, in: name };
  }

  /** Drag from a port to a card to plug a cord in. A press without a drag opens the port's menu. */
  // Live video can't go into a Semantic card, which looks at one picture at a time: a Capture card goes in between.
  const VIA = '+capture';
  const viaCapture = (id, side, name, p) =>
    side === 'out' &&
    ['ai', 'paint'].includes(p.app) &&
    p.id !== id &&
    portsOf(paneById(id)).out.some((o) => o.name === name && o.type === 'video') &&
    (p.app === 'paint' ? picturesInto(board().layout, p.id).length < MAX_JOIN : !cordInto(p.id, 'image'));
  const isFile = (id) => paneById(id)?.app === 'file'; // it has an outlet for a still picture too
  function throughCapture(id, name, to) {
    if (held(to)) return;
    if (isFile(id)) return plug({ from: id, out: 'image', to, in: 'image' });
    const b = board(),
      from = paneById(id),
      into = paneById(to),
      a = coverOf(b.layout, from) || from,
      z = coverOf(b.layout, into) || into,
      w = VIDEO_W,
      h = VIDEO_H;
    const was = cordsNow(),
      spot = freeSpot(roomsOf(b.layout), (a.x + a.w + z.x) / 2, (a.y + z.y) / 2 + h / 2, w, h),
      c = { id: cardId(), app: 'capture', ...spot, w, h };
    b.layout.panes.push(c);
    b.layout.deck.push(c.id);
    b.layout.cables = [
      ...b.layout.cables,
      { from: id, out: name, to: c.id, in: 'video' },
      { from: c.id, out: 'image', to, in: 'image' },
    ];
    showOnce(was);
    touch(b);
    showNew(c);
    showEmpty();
    drawCords();
    flowSoon();
    video.refresh();
    sfx('plug', 'video');
    flash(
      into.app === 'paint'
        ? 'A Picture card works from still pictures, so a Capture card is in between now.'
        : 'A Semantic card looks at one picture at a time, so a Capture card is in between now.',
    );
  }
  function pullCord(e, port) {
    if (fixed(ownerOf(port))) {
      // a press still says what it's joined to
      let told = false;
      return desk.drag(
        e,
        (dx, dy) => {
          if (!told && Math.hypot(dx, dy) >= 5) {
            told = true;
            held(ownerOf(port));
          }
        },
        (dx, dy, cancelled) => {
          if (told || cancelled) return;
          if (port.matches('.agent-point')) desk.tool.open(ownerOf(port));
          else showPortMenu(port);
        },
      );
    }
    const id = ownerOf(port),
      { side, port: name } = port.dataset,
      own = controlOf(id, name);
    const layout = own ? withControl(board().layout, id, own) : board().layout,
      cam = layout.camera,
      other = side === 'out' ? 'in' : 'out';
    const point = port.matches('.agent-point'),
      asTool = point || (side === 'in' && isSocket(layout, id, name)),
      start = portPoint(id, side, name, point);
    // Every card this cord could go to, and by which port of which card: a folded folder stands for the cards in it.
    const open = new Map(),
      takes = (p, x) => !refusal(layout, picked(layout, cordFrom(id, side, name, p.id, x.name)));
    for (const p of layout.panes) {
      if (coverOf(layout, p)) continue;
      if (asTool) {
        const to = endsOf(p, other, true).filter((x) => takes(p, x));
        if (to.length)
          open.set(
            p.id,
            to.map((x) => ({ card: p.id, port: x.name })),
          );
        continue;
      }
      if (isFolder(p) && !p.open) {
        const faces = shownFaces(p)[other].map((f) => ({ f, card: paneById(f.card) }));
        const ways = faces
          .filter(({ f, card }) => takes(card, f))
          .map(({ f }) => ({ card: f.card, port: f.name }))
          .concat(
            faces
              .filter(({ f, card }) => f.name === 'image' && viaCapture(id, side, name, card))
              .map(({ f }) => ({ card: f.card, port: VIA })),
          );
        if (ways.length) open.set(p.id, ways);
        continue;
      }
      const to = gathered(endsOf(p, other, false)).filter((x) => takes(p, x));
      if (side === 'out') for (const c of fitting(id, name, p)) if (!to.some((x) => x.name === c.name)) to.push(c);
      if (to.length)
        open.set(
          p.id,
          to.map((x) => ({ card: p.id, port: x.name })),
        );
      else if (viaCapture(id, side, name, p)) open.set(p.id, [{ card: p.id, port: VIA }]);
    }
    // The controls that could take it light up where they are, and the cord can be let go right on one.
    const spots = new Map(); // a card → its lit controls, by name
    const lightUp = () => {
      for (const list of spots.values()) for (const s of list.values()) s.node.remove();
      spots.clear();
      if (side === 'out')
        for (const [pid, ways] of open) {
          const p = paneById(pid),
            at =
              p &&
              !isFolder(p) &&
              ways.some((w) => controlAt(w.port) || Object.hasOwn(CONTROLS, p.app) || p.app === 'volume')
                ? controlsIn(p)
                : new Map(),
            list = new Map();
          for (const w of ways)
            if (at.has(w.port)) {
              const r = at.get(w.port),
                node = el('div', {
                  class: 'control-spot',
                  'data-name':
                    controlOf(pid, w.port)?.label ||
                    shortOf(
                      portsOf(p).in.find((x) => x.name === w.port),
                      p,
                    ),
                  style: {
                    left: `${r.x}px`,
                    top: `${r.y}px`,
                    width: `${r.w}px`,
                    height: `${r.h}px`,
                    'border-radius': `${r.round || 6}px`,
                  },
                });
              paneEls.get(pid).append(node);
              list.set(w.port, { ...r, node });
            }
          if (list.size) spots.set(pid, list);
        }
    };
    const spotAt = (pid, at) => {
      const node = paneEls.get(pid),
        box = node && boxOf(node),
        x = at.x - box?.x - node?.clientLeft,
        y = at.y - box?.y - node?.clientTop;
      for (const [port, r] of spots.get(pid) || [])
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return port;
      return null;
    };
    const pointAt = (way) => {
      const r = way.spot && spots.get(way.card)?.get(way.port),
        node = r && paneEls.get(way.card),
        box = r && boxOf(node);
      return r
        ? {
            x: box.x + node.clientLeft + r.x + r.w / 2,
            y: box.y + node.clientTop + r.y + r.h / 2,
            side: true,
          }
        : portPoint(way.card, other, way.port === VIA ? 'image' : way.port, asTool && other === 'out');
    };
    let way = null; // the port of the card it's over
    const portOf = (pid, w) =>
      w.spot && spots.get(pid)?.has(w.port)
        ? spots.get(pid).get(w.port).node
        : (paneEls.get(pid) && !isFolder(paneById(pid)) && sides.end(paneEls.get(pid), other, w.port)) ||
          (asTool && other === 'out'
            ? paneEls.get(pid)?.querySelector(':scope > .agent-point')
            : [...(paneEls.get(pid)?.querySelectorAll(`.port.${other}`) || [])].find(
                (x) => x.dataset.port === (w.port === VIA ? 'image' : w.port) && ownerOf(x) === w.card,
              ));
    let aimed = null;
    const aimAt = (x) => {
      if (x === aimed) return;
      aimed?.classList.remove('aimed');
      aimed = x;
      aimed?.classList.add('aimed');
    };
    const linked = (card) =>
      layout.cables.some((c) =>
        side === 'out'
          ? c.from === id && c.out === name && c.to === card
          : c.to === id && c.in === name && c.from === card,
      );
    // On a folder, the port nearest the pointer. On a card, the one it's let go on, or else the first; but a card it already
    // goes to takes it again only right on a port, so a second try at the same cord doesn't end up somewhere else.
    const aim = (hit, at, port) => {
      const ways = open.get(hit);
      if (!ways) return null;
      if (isFolder(paneById(hit)) && !asTool)
        return ways.reduce((a, b) => (Math.abs(pointAt(b).x - at.x) < Math.abs(pointAt(a).x - at.x) ? b : a));
      const spot = !port && spotAt(hit, at);
      if (spot) return { ...ways.find((w) => w.port === spot), spot: true };
      return ways.find((w) => w.port === port) || (linked(hit) ? null : ways.find((w) => !controlAt(w.port)) || null);
    };
    const from = portsOf(paneById(id))[side].find((x) => x.name === name),
      live = isLive(from),
      wide = wideOf(from);
    const strand = () =>
      build({ tag: 'g', attrs: live ? { class: 'live' } : {}, style: thick(tubeOf({ live, wide })), kids: lines('') });
    const line = strand(),
      leaving = strand(),
      along = (g, d, alpha) => {
        for (const s of g.children) s.setAttribute('d', d);
        g.setAttribute('opacity', alpha);
      };
    // The dot at the loose end is the bump the cord will have in a socket. Over one it sits where that bump goes, in the socket's colour, and the cord stops there.
    const dot = svgEl('circle', { class: 'cord-tip', r: 5 }),
      tipOf = (points) => (side === 'out' ? points.at(-1) : points[0]);
    const SUNK = 8,
      short = (points) => {
        const w = points.map((p) => ({ ...p }));
        if (way && !(asTool && other === 'out') && !pointAt(way)?.side) tipOf(w).y += other === 'in' ? -SUNK : SUNK;
        return w;
      };
    let over = null,
      moved = false,
      pulled = null;
    const drawPulled = () => {
      if (!pulled) return;
      const { a, b } = pulled,
        cards = standing();
      const [run] = pullSteady.step({
        cords: [{ key: 'pulled', a, b }],
        cards,
        find: () => [routes(cards, [...cordEnds(), pulled]).at(-1)],
        now: performance.now(),
        moving: true,
      });
      const points = short(run.points),
        tip = tipOf(points);
      along(line, roundPath(points), run.alpha);
      along(leaving, run.old ? roundPath(short(run.old.points)) : '', run.old?.alpha ?? 0);
      dot.setAttribute('cx', tip.x);
      dot.setAttribute('cy', tip.y);
      dot.style.fill = aimed ? getComputedStyle(aimed).getPropertyValue('--accent') : '';
      requestAnimationFrame(drawPulled);
    };
    const show = (on) => {
      port.closest('.pane').classList.toggle('pulling', on);
      if (on) {
        nameSockets();
        peek();
      }
      for (const pid of open.keys()) {
        const node = paneEls.get(pid);
        if (node) {
          node.classList.toggle('takes', on);
          node.dataset.takes = other;
        }
      }
      // The ports it could go into stand out, and the rest fade back.
      ui.stage.classList.toggle('cording', on);
      port.classList.toggle('fits', on);
      for (const [pid, ways] of open) for (const w of ways) portOf(pid, w)?.classList.toggle('fits', on);
      if (on) {
        made.here?.where();
        lightUp();
        setTimeout(() => {
          if (pulled) lightUp();
        }, 120);
      } // a custom card says where its controls are
      else {
        for (const list of spots.values()) for (const s of list.values()) s.node.remove();
        spots.clear();
      }
    };
    desk.drag(
      e,
      (dx, dy) => {
        if (!moved) {
          if (Math.hypot(dx, dy) < 5) return;
          moved = true;
          sfx('pull');
          ui.drawing.append(leaving, line, dot);
          show(true);
          pullSteady.forget();
          requestAnimationFrame(drawPulled);
        }
        const x = e.clientX + dx,
          y = e.clientY + dy,
          r = ui.stage.getBoundingClientRect();
        const hit = cardAt(x, y),
          here = screenToWorld(x - r.left, y - r.top, cam);
        way = aim(hit, here, document.elementFromPoint(x, y)?.closest('.port')?.dataset.port);
        over = way && hit;
        for (const pid of open.keys()) paneEls.get(pid)?.classList.toggle('taking', pid === over);
        aimAt(way ? portOf(hit, way) : null);
        const end = (way && pointAt(way)) || here;
        pulled =
          side === 'out'
            ? { from: id, to: way?.card || null, a: start, b: end, live, wide }
            : { from: way?.card || null, to: id, a: end, b: start, live, wide };
      },
      (dx, dy, cancelled) => {
        pulled = null;
        line.remove();
        leaving.remove();
        dot.remove();
        show(false);
        aimAt(null);
        for (const pid of open.keys()) paneEls.get(pid)?.classList.remove('taking');
        if (cancelled) return;
        if (!moved) {
          if (point) desk.tool.open(id);
          else showPortMenu(port);
        } else if (way?.port === VIA) throughCapture(id, name, way.card);
        else if (way) {
          const cord = picked(layout, cordFrom(id, side, name, way.card, way.port));
          cordSteady.adopt(cordKey(cord), pullSteady, 'pulled');
          plug(cord);
        } else {
          // Let go on a card that can't take it: say why.
          const hit = cardAt(e.clientX + dx, e.clientY + dy),
            into = hit && hit !== id && side === 'out' && paneById(hit),
            fit = into && !isFolder(into) ? fitting(id, name, into) : [];
          // On a card whose controls take it, but beside them, or too small to hit one: choose from a list.
          if (fit.length)
            return openMenu(
              e.clientX + dx,
              e.clientY + dy,
              fit.map((c) => intoControl(id, name, into, c)),
              { title: `Plug into ${titleOf(into)}`, icon: desk.menuIcon, size: desk.menuSize(), restore: port },
            );
          if (hit && hit !== id) sfx('refuse');
          if (hit && isFolder(paneById(hit)))
            flash(`Nothing on ${titleFor(hit)} takes that. Open it to plug into a card inside.`);
          else if (hit && hit !== id) {
            const to = portsOf(paneById(hit))[other][0];
            flash(
              to
                ? refusal(layout, cordFrom(id, side, name, hit, to.name))
                : `${labelFor(paneById(hit).app)} has nothing to plug into yet.`,
            );
          }
        }
      },
    );
  }

  /** The controls of a card that a cord from this outlet could go into, but for those it's in. */
  const fitting = (id, name, p) =>
    p.id === id
      ? []
      : controlsOf(p).filter(
          (c) => !refusal(withControl(board().layout, p.id, c), { from: id, out: name, to: p.id, in: c.name }),
        );
  const intoControl = (id, name, p, c) => ({
    label: c.label,
    icon: `kind:${c.type}`,
    onSelect: () => plug({ from: id, out: name, to: p.id, in: c.name }),
  });
  /** The cards one port is, or could be, connected to. Choosing one plugs or unplugs it. */
  function portItems(id, side, name) {
    const mine = side === 'in' ? controlOf(id, name) : null,
      layout = mine ? withControl(board().layout, id, mine) : board().layout,
      items = [];
    const type = mine?.type || portsOf(paneById(id))[side].find((x) => x.name === name)?.type;
    for (const p of layout.panes)
      for (const to of gathered(
        endsOf(p, side === 'out' ? 'in' : 'out', side === 'in' && isSocket(layout, id, name)),
      )) {
        const would = cordFrom(id, side, name, p.id, to.name),
          [had] = between(layout, would),
          on = !!had,
          cord = had || picked(layout, would);
        if (on || (isUnder(p.id, board().inside) && !refusal(layout, cord)))
          items.push({
            label:
              portsOf(p)[side === 'out' ? 'in' : 'out'].filter((x) => x.type === type).length > 1
                ? `${placeOf(p)}: ${shortOf(to, p)}`
                : placeOf(p),
            checked: on,
            icon: on ? 'check' : null,
            onSelect: () => (on ? unplug(cord) : plug(cord)),
          });
      }
    if (side === 'out')
      for (const p of layout.panes) {
        const fit = isUnder(p.id, board().inside) ? fitting(id, name, p) : [];
        if (fit.length)
          items.push({
            label: `${placeOf(p)}: one of its controls`,
            icon: null,
            items: () => fit.map((c) => intoControl(id, name, p, c)),
          });
      }
    for (const p of layout.panes)
      if (isUnder(p.id, board().inside) && viaCapture(id, side, name, p))
        items.push({
          label: `${titleOf(p)}, ${isFile(id) ? 'one picture' : 'by a Capture card'}`,
          icon: null,
          onSelect: () => throughCapture(id, name, p.id),
        });
    return items.length ? items : [{ label: 'Nothing else here to connect', disabled: true }];
  }
  function portMenu(port) {
    const { side, port: name } = port.dataset;
    const its = controlOf(ownerOf(port), name);
    const p = paneById(ownerOf(port)),
      more = side === 'out' && p?.app === 'made' && made.here ? desk.readouts?.items(p.id, name, iconOf(p)) || [] : [];
    const it = !its && aboutPort(port),
      add = its || side === 'out' ? [] : anotherItems(ownerOf(port), name),
      says = it
        ? [
            {
              hint: true,
              label: [
                `${it.word}: ${it.use[0].toLowerCase() === it.use[0] || /^[A-Z]{2}/.test(it.use) ? it.use : it.use[0].toLowerCase() + it.use.slice(1)}`,
                it.kind,
                it.takes,
                it.cords,
              ]
                .filter(Boolean)
                .join('. '),
            },
          ]
        : [];
    return {
      title: its ? `Move ${its.label} with` : side === 'out' ? `Send ${name} to` : `Take ${name} from`,
      items: [
        ...says,
        ...(add.length ? [...asFixed(add, shutBy(ownerOf(port))), 'sep'] : []),
        ...asFixed(
          portItems(ownerOf(port), side, name).map((x) => ({ ...x, fix: true })),
          shutBy(ownerOf(port)),
        ),
        ...more,
      ],
      restore: port,
    };
  }
  function showPortMenu(port) {
    const m = portMenu(port),
      r = port.getBoundingClientRect();
    openMenu(r.left, r.bottom + 4, m.items, {
      title: m.title,
      icon: desk.menuIcon,
      size: desk.menuSize(),
      restore: port,
    });
  }
  /** The same choices in a card's own menu: behind one line, when there are more than two. */
  function cordItems(p) {
    const { in: ins, out: outs } = onTop(portsHere(p)),
      of = (x) => (x.card ? ` (${nameOnFor(x.card)})` : '');
    const items = [
      ...outs.map((o) => ({
        fix: true,
        label: `Send its “${wordOf(o, paneById(o.card || p.id))}” to${of(o)}`,
        icon: `kind:${o.type}`,
        items: () => portItems(o.card || p.id, 'out', o.name),
      })),
      ...ins.map((i) => ({
        fix: true,
        label: `Take “${wordOf(i, paneById(i.card || p.id))}” from${of(i)}`,
        icon: `kind:${i.type}`,
        items: () => portItems(i.card || p.id, 'in', i.name),
      })),
      ...(controlsOf(p).length
        ? [{ fix: true, label: 'Its controls', icon: 'tune', items: () => controlItems(p) }]
        : []),
    ];
    return items;
  }

  const drives = makeDrives({
    cordInto,
    number: numberInto,
    pane: paneById,
    title: nameOnFor,
    colour: (id) => (paneById(id) ? accentOf(paneById(id)) : ''),
    mark: iconOf,
    go: toCard,
    unplug,
    fixed: (items, id) => asFixed(items, shutBy(id)),
    menu: () => ({ icon: desk.menuIcon, size: desk.menuSize() }),
  });
  drives.listen(document);

  return {
    unseenCords,
    showTag,
    cordItemsOf,
    tagMenu,
    drawCordsNext,
    drawCordsSoon,
    followCords,
    cordAt,
    aimCord,
    showAtHand,
    outOfReach,
    plug,
    aisOut,
    unplug,
    pullCord,
    portItems,
    portMenu,
    showPortMenu,
    cordItems,
    drives,
  };
}
