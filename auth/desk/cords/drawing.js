// Where a card's sockets sit and where cords run, and drawing them.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { whenAtRest } from '../boards/at-rest.js';
import { portsOf, isLive, wideOf } from './patch.js';
import {
  routes,
  byPlace,
  bends,
  roundPath,
  roundPaths,
  portSlots,
  wordSlots,
  closedSlots,
  portWidth,
  bumpWidth,
  portGap,
} from './route.js';
import { makeSideEnds } from './side-ends.js';
import { boxOf, goalOf, sideBox, standingOf } from './boxes.js';
import { makeCordsFit, strands } from './strands.js';
import { keepDrawn, putBumps } from './keep.js';
import { makeLately } from './lately.js';
import { makeSteady } from '../boards/steady.js';
import { roomOf, sockets } from '../boards/space.js';
import { idleIn } from '../boards/layers.js';
import { coverOf, cordsAt } from '../boards/folder.js';
import { isToolCord } from '../agents/uses.js';
import { modes } from '../settings/modes.js';

const STILL = matchMedia('(prefers-reduced-motion: reduce)');

export function makeDrawing(desk) {
  const {
    PHONE,
    S,
    board,
    ui,
    paneEls,
    closed,
    fitEdges,
    paneById,
    unseenCords,
    showTag,
    drawCordsNext,
    followCords,
    showAtHand,
    freshFaces,
    arrange,
    ownerOf,
  } = desk;
  const {
    controlsOf,
    controlOf,
    controlsIn,
    putBumpsOn,
    controlItems,
    freshSides,
    blocksOn,
    blockItems,
    sideEnd,
    sideEnds,
  } = makeSideEnds(desk, () => drawCords());
  const standing = () => standingOf(paneEls.values());
  /** The ports a socket stands for: one, or several that do the same (forms.js). */
  const namesOf = (port) => [port.dataset.port, ...(port.dataset.also?.split(' ') || [])];
  /** Where a port meets its card's edge, in world units. box: by where its card is now, or by where it's going (boxes.js). */
  function portPoint(paneId, side, name, round = false, box = boxOf) {
    const cover = coverOf(board().layout, paneById(paneId)),
      node = paneEls.get(cover?.id || paneId);
    // A tool's cord leaves from the round point, on its outer side, down the lane beside the card.
    if (round) {
      if (!node) return null;
      const { x, y, w, h } = box(node);
      return { x: x + w + 12, y: y + h / 2 };
    }
    const end = !cover && node && sideEnd(node, side, name);
    const r = end && sideBox(node, end, box);
    if (r) return { x: side === 'in' ? r.x : r.x + r.w, y: r.y + r.h / 2, side: true };
    const port = node?.querySelector(
      `.port.${side}${cover ? `[data-card="${paneId}"]` : ''}:is([data-port="${name}"], [data-also~="${name}"])`,
    );
    if (!port) return null;
    const { x, y, h } = box(node);
    return { x: x + node.clientLeft + port.offsetLeft, y: side === 'in' ? y : y + h };
  }
  /**
   * Give each port the room its cords need, and move the ones after it along. A card that gets too narrow for them grows.
   * Answers whether anything moved: the cords then follow while it does.
   */
  function spreadPorts() {
    const l = board().layout,
      close = closed();
    let moved = close !== desk.drawnClosed; // those on a card's side move too (sides.js)
    desk.drawnClosed = close;
    for (const p of l.panes) {
      const node = paneEls.get(p.id);
      if (!node || node.matches('.tucked, .viewed, .opened')) continue;
      let need = 0;
      for (const side of ['in', 'out']) {
        const ports = [...node.querySelectorAll(`:scope > .port.${side}`)],
          counts = ports.map((x) => namesOf(x).reduce((n, name) => n + cordsAt(l, ownerOf(x), side, name), 0)),
          live = ports.map((x) => x.matches('.live')),
          words = !modes.on('marks', S.settings.marks !== false) ? [] : ports.map((x) => Number(x.dataset.word)),
          room = S.focused ? p.w : roomOf(p).w,
          key = `${counts.join(' ')} ${live.join(' ')} ${words.length} ${room}`;
        if (!ports.length) continue;
        const { at, ends, widths } = wordSlots(counts, live, words, room),
          so = `${close} ${key}`,
          to = close ? closedSlots(counts, live, at, widths) : { at, ends };
        need = Math.max(need, portSlots(counts, live).width);
        if (ports[0].dataset.spread === so) continue; // the card's width goes by all its ports, so it doesn't change with play mode
        const names = node.querySelectorAll(`:scope > .port-row.${side} > span`);
        ports.forEach((x, i) => {
          moved ||= x.style.getPropertyValue('--c') !== `${to.at[i]}px`;
          x.style.setProperty('--c', `${to.at[i]}px`);
          x.style.setProperty('--w', `${Math.max(widths[i], portWidth(counts[i], live[i]))}px`);
          delete x.dataset.bumps;
          x.classList.toggle('worded', widths[i] > 0);
          names[i]?.classList.toggle('said', widths[i] > 0); // its name is in it, so the row under it has none
          // A name stays centred on its port, also when it has more room on one side.
          const last = i + Number(names[i]?.dataset.more || 0),
            from = to.ends[i - 1] || 0,
            off = to.at[i] + to.at[last] - from - to.ends[last],
            pad = Math.max(2, 6 - from, 6 - room + to.ends[last]); // clear of the ends of what they stand on (--in in sockets.css)
          if (names[i])
            Object.assign(
              names[i].style,
              'under' in names[i].dataset || (close && !counts.slice(i, last + 1).some(Boolean))
                ? { width: '0px', paddingLeft: '0px', paddingRight: '0px' }
                : {
                    width: `${to.ends[last] - from}px`,
                    paddingLeft: `${pad + Math.max(0, off)}px`,
                    paddingRight: `${pad + Math.max(0, -off)}px`,
                  },
            );
        });
        ports[0].dataset.spread = so;
        names[0]?.parentNode.classList.toggle('all-said', widths.every(Boolean));
      }
      // Also when nothing was plugged in just now: a card that filled the window comes back at the width it had.
      if (S.focused) continue;
      const narrow = need > p.w,
        bar = p.collapsed && roomOf(p).w;
      sockets.set(p.id, need);
      if (narrow) p.w = need;
      if (narrow || (bar && roomOf(p).w !== bar)) {
        desk.settle(node, p);
        moved = true;
      }
    }
    return moved;
  }
  /** Every cord that can be drawn, with its two ends, in the order they're drawn in. */
  function cordEnds(box = boxOf) {
    const l = board().layout,
      stands = (id) => coverOf(l, paneById(id))?.id || id;
    return l.cables
      .map((cable, i) => ({
        cable,
        i,
        key: cordKey(cable),
        from: cable.from,
        to: cable.to,
        live: liveCord(cable),
        wide: wideOf(outletOf(cable)),
        a: portPoint(cable.from, 'out', cable.out, isToolCord(l, cable), box),
        b: portPoint(cable.to, 'in', cable.in, false, box),
      }))
      .filter((c) => c.a && c.b && stands(c.from) !== stands(c.to) && (!c.cable.wireless || desk.litness(c.cable) > 0))
      .sort(byPlace); // one folded away with both its cards isn't drawn, nor a wireless one until it's looked at
  }
  const cordKey = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;
  const cordSteady = makeSteady(),
    pullSteady = makeSteady(), // steady.js: cords that don't jump about while cards move
    looks = []; // strands.js: how each cord was cut last
  /** What wayPaths asks steady.js for, once the cards that glide have arrived. */
  function goalOfAll(ends) {
    const cards = standingOf(paneEls.values(), goalOf),
      list = cordEnds(goalOf);
    return { cards, cords: ends(list), find: () => routes(cards, list) };
  }
  /** Where each cord runs now. d: the path to draw. outAt, inAt: how far from the middle of its ports it plugs in. */
  function wayPaths() {
    const list = cordEnds(),
      cards = standing();
    const ends = (l) => l.map(({ key, a, b }) => ({ key, a, b })),
      gliding = desk.cordsMoving === 'glide' && !S.focused;
    const ways = cordSteady.step({
      cords: ends(list),
      cards,
      find: () => routes(cards, list),
      now: performance.now(),
      moving: !!desk.cordsMoving,
      goal: gliding ? goalOfAll(ends) : null,
    });
    const drawn = ways.map((w) => w.points),
      round = bends(drawn),
      look = strands(
        drawn,
        list,
        list.map((c) => !!desk.lit?.cords.has(c.cable)),
        round,
        looks,
      );
    return list.map((c, k) => ({
      ...c,
      points: ways[k].points,
      look: look[k],
      round: round[k],
      d: roundPath(ways[k].points, round[k]),
      alpha: ways[k].alpha,
      old: ways[k].old,
      outAt: tenth(c.a.side ? ways[k].points[0].y - c.a.y : ways[k].points[0].x - c.a.x),
      inAt: tenth(c.b.side ? ways[k].points.at(-1).y - c.b.y : ways[k].points.at(-1).x - c.b.x),
    }));
  }
  const farReady = whenAtRest(() => !PHONE.matches && !desk.cordsMoving && desk.far.ready());
  const tenth = (v) => Math.round(v * 10) / 10;
  const kindOf = (c) => portsOf(paneById(c.from)).out.find((x) => x.name === c.out)?.type;
  /** A cord that streams is drawn as a tube, two thin lines side by side; one that carries a thing at a time is a single line. */
  const outletOf = (c) => portsOf(paneById(c.from)).out.find((x) => x.name === c.out);
  const liveCord = (c) => isLive(outletOf(c));
  const fitCords = makeCordsFit(() => ui.cords);
  const look = (c) => ({ live: liveCord(c), wide: wideOf(outletOf(c)) }),
    lately = makeLately(desk, { portPoint, standing, cordEnds, look });
  const thick = (look) => ({ '--wide': `${look.width}px`, '--core': `${look.core}px` });
  const lines = (d) => ['cord-line', 'cord-core'].map((name) => ({ tag: 'path', attrs: { class: name, d } }));
  /** How long a cord that's plugged in or pulled fades: not while cards move, nor as a board opens. */
  let drewOn = null;
  function fades() {
    const same = drewOn === board().id;
    drewOn = board().id;
    return same && !desk.cordsMoving && !STILL.matches ? 300 : 0;
  }
  function drawCords() {
    lately.look();
    if (PHONE.matches) {
      desk.showPast();
      return arrange();
    }
    if (desk.far.on()) {
      desk.showTrace();
      desk.far.fresh();
      if (desk.xrays()) desk.xrayNumbers();
      return;
    } // the cords are drawn when they're near again
    if (!desk.cordsMoving) {
      freshFaces();
      desk.showTrace();
    }
    freshSides();
    if (spreadPorts()) followCords();
    if (!desk.cordsMoving) desk.showPast();
    const cables = board().layout.cables,
      idle = idleIn(board().layout);
    const pressed = desk.tracedCord();
    const paths = (desk.drawnPaths = wayPaths()),
      fading = desk.fadeCords(cables),
      leaving = paths.filter((c) => c.old),
      left = roundPaths(leaving.map((c) => c.old.points));
    const fresh = lately.drawn(paths);
    fitCords([...paths, ...fresh.ways]);
    const stacked = paths.toSorted((a, b) => (a.key === desk.atHand) - (b.key === desk.atHand)); // the one under the mouse stays on top (showAtHand)
    // The ways cords are leaving lie underneath, fading, and can't be pressed.
    keepDrawn(
      ui.cords,
      [
        ...leaving.map(({ key, cable, old, look }, k) => ({
          key: `${key} left`,
          tag: 'g',
          attrs: { class: liveCord(cable) ? 'live' : '', opacity: (old.alpha * desk.litness(cable)).toFixed(3) },
          style: thick(look),
          kids: lines(left[k]),
        })),
        ...fresh.list,
        ...stacked.map(({ key, cable, i, d, alpha, look }) => {
          const side = desk.lit?.cords.get(cable),
            seen = alpha * desk.litness(cable),
            [line, core] = lines(d);
          // The part that's pressed stays whole. A cord nothing cuts has these too, unused, so that it keeps its nodes when something does.
          const clips = [
            [line, look.clip],
            [core, look.coreClip],
          ].map(([x, d], n) => {
            const id = `cord-left-${i}-${n}`;
            if (d) x.attrs['clip-path'] = `url(#${id})`;
            return { tag: 'clipPath', attrs: { id }, kids: [{ tag: 'path', attrs: { d: d || '' } }] };
          });
          return {
            key,
            tag: 'g',
            attrs: {
              class: `cord${cable === pressed ? ' open' : ''}${liveCord(cable) ? ' live' : ''}${idle.has(cable) ? ' idle' : ''}${side && side !== 'self' ? ` ${side}` : ''}${lately.classOf(key)}`,
              'data-i': `${i}`,
              ...(seen < 1 ? { opacity: seen.toFixed(3) } : {}),
            },
            style: thick(look),
            kids: [...clips, { tag: 'path', attrs: { class: 'cord-hit', d } }, line, core],
          };
        }),
      ],
      fades(),
      !!desk.cordsMoving,
    );
    showAtHand();
    desk.wished?.show();
    desk.showTalks();
    if (desk.xrays()) desk.xrayNumbers();
    if (cordSteady.busy() || fading) drawCordsNext();
    else if (!desk.cordsMoving) farReady();
    const unseen = unseenCords(),
      toTag = [],
      spare = new Set();
    for (const x of ui.world.querySelectorAll('.air')) if (!x.port.isConnected) x.remove(); // its port was drawn again
    for (const [id, node] of paneEls)
      if (!node.matches('.tucked, .viewed'))
        for (const { end, mine, off } of sideEnds(node, id)) {
          const at = paths.filter(({ cable }) => mine(cable)).map((c) => c[off]),
            away = unseen.filter(mine),
            stub = !away.length ? null : at.length ? Math.max(...at) + portGap(true) : 0;
          putBumpsOn(end, away.length ? [...at, stub] : at);
          toTag.push([end, away, stub]);
        }
    for (const node of paneEls.values())
      for (const port of node.matches('.tucked, .viewed') ? [] : node.querySelectorAll('.port:not(.side)')) {
        const { side } = port.dataset,
          names = namesOf(port),
          id = ownerOf(port);
        // A bump for each cord, where it plugs in; the port is as wide as they need, which is less where the bundle is close together.
        const mine = ({ cable: c }) =>
            side === 'in' ? c.to === id && names.includes(c.in) : c.from === id && names.includes(c.out),
          at = paths.filter(mine).map((c) => (side === 'in' ? c.inAt : c.outAt));
        // Its wireless cords share one stub, beside the cords that are drawn, with a tag that says where they go.
        const live = port.matches('.live'),
          away = unseen.filter((cable) => mine({ cable })),
          stub = !away.length ? null : at.length ? Math.max(...at) + portGap(live) : 0;
        if (away.length) at.push(stub);
        toTag.push([port, away, stub]);
        const key = at.join(' ');
        if (port.dataset.bumps === key) continue;
        port.dataset.bumps = key;
        port.classList.toggle('plugged', at.length > 0);
        const says = node.querySelector(`:scope > .port-row.${side}`)?.children[
          [...node.querySelectorAll(`:scope > .port.${side}`)].indexOf(port)
        ];
        if (says) {
          says.classList.toggle('idle', !at.length);
          if ('under' in says.dataset || says.dataset.more) spare.add(says.parentNode);
        }
        // Cords of a wide port right across from this one can push its own aside. It stays where it is, and widens to reach them.
        const reach = Math.max(0, ...at.map(Math.abs));
        port.style.setProperty(
          '--w',
          `${Math.max(port.matches('.worded') ? Number(port.dataset.word) : 0, portWidth(1), Math.ceil(2 * reach) + 14)}px`,
        );
        port.style.setProperty('--bump', `${tenth(bumpWidth(at))}px`);
        putBumps(port, '--x', at.map(tenth));
      }
    // A name that stands for several sockets shows while one of them has a cord.
    for (const row of spare)
      for (const head of row.querySelectorAll('[data-more]')) {
        const all = [...row.children],
          i = all.indexOf(head);
        head.classList.toggle(
          'unused',
          all.slice(i, i + 1 + Number(head.dataset.more)).every((x) => x.matches('.idle')),
        );
      }
    for (const x of toTag) showTag(...x); // once every port knows whether something is plugged in: a tag has the room up to the next
    fitEdges();
  }
  return {
    controlsOf,
    controlOf,
    controlsIn,
    sideEnd,
    controlItems,
    blocksOn,
    blockItems,
    standing,
    boxOf,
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
  };
}
