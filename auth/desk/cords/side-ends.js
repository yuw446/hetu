// The sockets on a card's two sides, for the board's cards (sides.js draws them): its controls on the left, which cords go into, and on the right the blocks of a
// Semantic card's answer (agents/answer-blocks.js), which cords leave from, or the parts taken out of an API call card's (out-sides.js).
//
// The desk hands over what it needs, by the names it has there.
import { CONTROLS, controlAt, isLive } from './patch.js';
import { blockAt, blockPort, isOutput, outputsOf, portFor } from './block-ports.js';
import { makeSides } from './sides.js';
import { makeOutSides } from './out-sides.js';
import { isFolder } from '../boards/folder.js';
import { icon, kindMark } from '../shared/icons.js';
import { openMenu } from '../shared/menu.js';

/** Whether a port may be on a card's side without being plugged in: a control's inlet, or a block's outlet. */
export const onSide = (side, name) => (side === 'in' ? !!controlAt(name) : blockAt(name));
const MARKS = { table: 'table', list: 'bullets', code: 'code', section: 'text' },
  GIVEN = { table: 'table', list: 'bullets', text: 'text', yesno: 'check', choice: 'branch' }; // a number has the mark of its type

export function makeSideEnds(desk, drawCords) {
  const {
    el,
    board,
    touch,
    paneEls,
    closed,
    barOnly,
    paneById,
    made,
    synth,
    drawCordsNext,
    portItems,
    showPortMenu,
    sfx,
  } = desk;
  /** The sliders and pads in a card that a cord can go into: those it has now, and those with a cord. */
  const controlsOf = (p) => {
    if (!p || isFolder(p) || p.empty) return [];
    const now =
      (p.app === 'made'
        ? made.here?.controls(p.id)
        : p.app === 'pads'
          ? CONTROLS.pads.map((c, i) => ({ ...c, label: synth.here?.padNames(p.id)[i + 1] || c.label }))
          : Object.hasOwn(CONTROLS, p.app)
            ? CONTROLS[p.app]
            : null) || [];
    return [...now, ...(p.controls || []).filter((c) => !now.some((x) => x.name === c.name))];
  };
  const controlOf = (id, name) => (controlAt(name) ? controlsOf(paneById(id)).find((c) => c.name === name) : null);
  /** Where the controls in a card are, by the name of their inlet, from its top left corner. A synth card's Cutoff has one on top. */
  function controlsIn(p, shows = false) {
    // shows: its displays instead, which only a custom card names
    const node = paneEls.get(p.id),
      found = new Map();
    if (!node || barOnly(p)) return found;
    const box = node.getBoundingClientRect(),
      k = box.width / node.offsetWidth || 1,
      off = (r) => ({ x: (r.x - box.x) / k - node.clientLeft, y: (r.y - box.y) / k - node.clientTop });
    if (p.app === 'made') {
      const its = shows ? made.here?.displayPlaces(p.id) : made.here?.places(p.id),
        at = its && off(its.frame.getBoundingClientRect()),
        full = its?.frame;
      for (const [name, r] of its?.places || []) {
        // never more than its frame, whatever its code says
        const x = Math.max(0, r.x),
          y = Math.max(0, r.y),
          w = Math.min(full.offsetWidth, r.x + r.w) - x,
          h = Math.min(full.offsetHeight, r.y + r.h) - y;
        if (w > 0 && h > 0) found.set(name, { ...r, x: at.x + x, y: at.y + y, w, h });
      }
      return found;
    }
    if (shows) return found;
    for (const e of node.querySelectorAll('[data-control]')) {
      const r = e.getBoundingClientRect(),
        out = e.matches('.card-row') ? 6 : 0,
        o = off(r);
      if (r.width)
        found.set(e.dataset.control, {
          x: o.x - out,
          y: o.y,
          w: r.width / k + 2 * out,
          h: r.height / k,
          round: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0,
        });
    }
    if (!found.size && Object.hasOwn(CONTROLS, p.app)) setTimeout(drawCordsNext, 250); // its files are still on their way
    return found;
  }
  /** What a card always gives (its outputs), then the blocks of its answer, in its order, then those that are plugged in and that this answer lacks: [{ name: the outlet, type, label,
   *  shown: that, as short as it can be, mark, kind, missing? }]. */
  function blocksOn(p) {
    if (p?.app !== 'ai' || p.empty) return [];
    const outputs = outputsOf(p),
      its = new Set(outputs.map((o) => o.port)),
      now = desk.blocksOf(p.id).filter((b) => !its.has(b.port) && !its.has(portFor(b.under))), // an output stands under a heading of its name
      cords = board().layout.cables,
      answered = desk.answered(p.id);
    const given = outputs.map((o) => ({
      ...blockPort(o),
      shown: o.name,
      kind: 'output',
      ...(GIVEN[o.is] ? { mark: GIVEN[o.is] } : {}),
      ...(answered && !desk.outputFits(p.id, o) ? { missing: true } : {}),
    }));
    const others = [
      ...now,
      ...(p.blocks || []).filter(
        (b) =>
          !isOutput(b) && !now.some((x) => x.port === b.port) && cords.some((c) => c.from === p.id && c.out === b.port),
      ),
    ].map((b) => ({
      name: b.port,
      type: 'text',
      label: b.name,
      short: b.name,
      shown: b.kind === 'section' ? b.name : b.name.replace(/, (table|list|code)$/, ''), // its mark says the kind
      kind: b.kind,
      mark: MARKS[b.kind],
      ...(now.includes(b) || !answered ? {} : { missing: true }),
    }));
    return [...given, ...others];
  }
  /** Show the sockets of a side, or put them away: both sides of a card go by the same field, and no card has both. */
  const press = (p) => {
    const it = paneById(p.id);
    if (!it) return;
    if (it.sockets) delete it.sockets;
    else it.sockets = true;
    sfx(it.sockets ? 'unfold' : 'fold');
    touch();
    drawCords();
    paneEls.get(p.id)?.querySelector('.side-tab.slim')?.focus({ preventScroll: true });
  };
  const list = (items, title) => (p, button) => {
    const r = button.getBoundingClientRect();
    openMenu(r.left, r.bottom + 4, items(p), {
      title,
      icon: desk.menuIcon,
      size: desk.menuSize(),
      restore: button,
    });
  };
  const layout = () => board().layout,
    kit = { el, icon, kindMark, isLive },
    of = { layout, bar: barOnly, closed: () => closed(), press, menu: (port) => showPortMenu(port) };
  const sides = makeSides(kit, {
    ...of,
    controls: controlsOf,
    inside: controlsIn,
    list: list((p) => controlItems(p), 'Its controls'),
  });
  const blockSides = makeSides(kit, {
    ...of,
    right: true,
    controls: blocksOn,
    inside: () => new Map(),
    list: list((p) => blockItems(p), 'What its answer gives'),
    add: (p) => desk.addOutput(p.id),
    point: (id, name) => desk.pointBlock?.(id, name),
  });
  const outSides = makeOutSides(desk),
    rightOf = (p) => (p?.app === 'ai' ? blockSides : outSides);
  /** Every control of a card, each with what it can be plugged into. */
  const controlItems = (p) =>
    controlsOf(p).map((c) => ({
      label: c.label,
      icon: board().layout.cables.some((x) => x.to === p.id && x.in === c.name) ? 'check' : `kind:${c.type}`,
      items: () => portItems(p.id, 'in', c.name),
    }));
  /** And every output and block of its answer, each with where it can go, and a line that makes an output. */
  const blockItems = (p) => [
    ...blocksOn(p).map((b) => ({
      label: b.missing ? `${b.label} (not in this answer)` : b.label,
      icon: board().layout.cables.some((x) => x.from === p.id && x.out === b.name)
        ? 'check'
        : b.mark || `kind:${b.type}`,
      items: () => portItems(p.id, 'out', b.name),
    })),
    ...addItems(p),
  ];
  const addItems = (p) => {
    const add = p.app === 'ai' && !p.empty && desk.addOutput(p.id);
    return add ? [{ fix: true, label: 'Add an output…', icon: 'plus', onSelect: () => add() }] : [];
  };
  /** Draw the sockets that changed. Answers whether some did. */
  function freshSides() {
    let any = false;
    for (const p of board().layout.panes) {
      const node = paneEls.get(p.id);
      if (node && !isFolder(p) && !node.matches('.tucked, .viewed'))
        for (const x of [sides, rightOf(p)]) any = x.show(node, p) || any;
    }
    return any;
  }
  /** The socket on a card's side that a cord ends at, or the tab that stands for it. */
  const sideEnd = (node, side, name) =>
    side === 'in' ? sides.end(node, name) : blockSides.end(node, name) || outSides.end(node, name);
  /** Every place a cord can end on a card's sides: [{ end, mine(cord), off }], off: which end of a drawn cord says how far from the middle it is. */
  const sideEnds = (node, id) => [
    ...sides.ends(node).map((end) => ({ end, mine: (c) => c.to === id && sides.end(node, c.in) === end, off: 'inAt' })),
    ...[blockSides, outSides].flatMap((x) =>
      x.ends(node).map((end) => ({ end, mine: (c) => c.from === id && x.end(node, c.out) === end, off: 'outAt' })),
    ),
  ];
  return {
    controlsOf,
    controlOf,
    controlsIn,
    controlItems,
    blocksOn,
    blockItems,
    freshSides,
    sideEnd,
    sideEnds,
    putBumpsOn: sides.bumps,
  };
}
