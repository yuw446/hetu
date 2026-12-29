import crypto from 'node:crypto';
import { holdsFile } from '../../desk/cards/open-rules.js';
import { KINDS, NOT_FOR_AGENTS, setOf, setsOf, spotOf, FAR } from './kinds.js';
import {
  KEY_IN,
  carried,
  portsOf,
  refusal,
  plugged,
  sameCord,
  setOff,
  controlAt,
  cordNotes,
} from '../../desk/cords/patch.js';
import { changesRows, isSocket } from '../../desk/agents/uses.js';
import { GRID, freeSpot, nearSpot, roomOf } from '../../desk/boards/space.js';
import { roomsOf, coverOf } from '../../desk/boards/folder.js';
import { isItemCard } from '../../desk/cards/items-rules.js';
import { isDeskCard } from '../../desk/cards/happen-rules.js';
import { screenToWorld } from '../../desk/boards/camera.js';
import { TOP, mostOf, roomFor } from '../../desk/boards/grow-rules.js';
import { unread, UNREAD } from '../boards/unread.js';
import { withSide } from '../agents/access.js';
import { pinBlock } from './made-blocks.js';
import { blockAt } from '../../desk/cords/block-ports.js';
// Putting a card on a board for an agent, and plugging it in.

export function makePlaces(kit) {
  const {
    sizeTo,
    calledOf,
    WATCHABLE,
    CHAIN,
    both,
    No,
    desk,
    rowsIn,
    takesItem,
    wished,
    onAdded,
    access,
    paneOf,
    boardFor,
    done,
    waiting,
    clipped,
    chains,
    closed,
  } = kit;
  /** The free room nearest to where an agent wants a card, or just there when nothing is in the way. Never on another card: an agent's
   *  could lie over a Start or a yes as Fran presses it. */
  function nearFree(layout, pane, { x, y }) {
    const rooms = roomsOf(layout),
      clear = rooms
        .map(roomOf)
        .every(
          (r) => x >= r.x + r.w + GRID || x + pane.w + GRID <= r.x || y >= r.y + r.h + GRID || y + pane.h + GRID <= r.y,
        );
    return clear ? { x, y } : nearSpot(rooms, x + pane.w / 2, y + pane.h / 2, pane.w, pane.h);
  }
  /** Put a new pane on a layout: by the spot the agent gave, where Fran wished for it, near a card it's plugged into, or else in the middle of the view as it was saved. */
  function place(layout, pane, near, wish = null, spot = null) {
    const card = near && layout.panes.find((p) => p.id === near),
      by = card && (coverOf(layout, card) || card),
      cam = layout.camera;
    const at = by ? { x: by.x + by.w / 2, y: by.y + by.h / 2 } : screenToWorld(640, 360, cam);
    Object.assign(
      pane,
      spot
        ? nearFree(layout, pane, spot)
        : wish
          ? nearSpot(roomsOf(layout), wish.x, wish.y, pane.w, pane.h)
          : freeSpot(roomsOf(layout), at.x, at.y, pane.w, pane.h),
    );
    layout.panes.push(pane);
    layout.deck.push(pane.id);
  }
  /** Plug cords in. self: the id that "this" stands for. Without cords it still checks where Fran's things would go, so every change of an
   *  agent's to a board's cards goes through here: which board a Chain card holds decides that too. beside: boards ({ id, layout }) that would come with it.
   *  allowed: Fran said yes to this one cord (access.js), so what an agent may ask for isn't refused again. All the rest is. */
  function plugIn(e, board, layout, cords, self = null, most = 40, beside = [], allowed = false) {
    cords ??= [];
    if (!Array.isArray(cords) || cords.length > most) throw new No('Cords are a list of { from, out, to, in }.');
    const { cards: marked } = unread(desk, e);
    for (const c of cords) {
      const cord = cordOf(c, self),
        side = !!controlAt(cord.in);
      if ([cord.from, cord.to].some((end) => end.split('.').some((id) => marked.has(id)))) throw new No(UNREAD); // before anything says what its sockets are called
      if (side && allowed) Object.assign(layout, withSide(layout, cord));
      if (blockAt(cord.out) && !closed(e).has(cord.from))
        // a hidden card's blocks are words of its answer
        pinBlock(
          layout,
          cord,
          () =>
            chains()
              ?.state(e, board)
              .cards?.find((c) => c.card === cord.from)?.answer,
        );
      const no = [cord.from, cord.to].some((id) => isDeskCard(layout.panes.find((p) => p.id === id)))
        ? 'Only Fran plugs in a Desk event or a Desk action, on the desk.'
        : layout.panes.some((p) => p.app === 'system' && [cord.from, cord.to].includes(p.id))
          ? 'Only Fran plugs in a System card, on the desk.' // its Mappings names the cards of all boards
          : isSocket(layout, cord.to, cord.in)
            ? 'Only Fran gives a card tools, on the desk.'
            : cord.in === KEY_IN
              ? 'Only Fran plugs in a key, on the desk.'
              : side && !allowed
                ? 'Only Fran plugs something into a control, on the desk.'
                : refusal(layout, cord);
      if (no) throw new No(`${JSON.stringify(c)}: ${no} ${portsLine(layout, cord)}`, '', side);
      layout.cables = plugged(layout, cord);
      waitFrom(layout, cord.to);
      // Power goes back along its cord too, so what the giving card can set off waits as well.
      if (carried(layout).some((x) => x.back && x.from === cord.to && x.to === cord.from)) waitFrom(layout, cord.from);
    }
    // On every board: a Chain card takes things to another one and back.
    const made = [
      ...desk
        .list(e)
        .filter((b) => b.id !== board)
        .flatMap((b) => b.layout.panes),
      ...beside.flatMap((b) => b.layout.panes),
      ...layout.panes,
    ].filter((p) => p.app === 'made');
    // An agent's card doesn't get feedback from an agent: only Fran may plug that in.
    const had = desk.privateCards(e),
      next = desk.privateCards(e, [...beside, { id: board, layout }]);
    if (made.some((p) => next.has(p.id) && !had.has(p.id)))
      throw new No(
        'That would bring people’s feedback, or what the connected AIs do, to a custom card. Only Fran can plug that in, on the desk.',
      );
    // Nor their things: which cards get those is theirs to choose too.
    // A card of a type that takes an item counts before it has one too, or the cord would be there when the item comes.
    const holds = (p) => isItemCard(p) || (p?.app === 'made' && takesItem(e, p.made));
    if (
      !allowed &&
      cords.some((x) => {
        const p = layout.panes.find((q) => q.id === cordOf(x, self).from);
        return holds(p);
      })
    )
      throw new No('Only Fran can plug in Fran’s items, on the desk.', '', true);
    // Nor what's in their files, which an agent has no other way to read.
    if (!allowed && cords.some((x) => holdsFile(layout.panes.find((p) => p.id === cordOf(x, self).from))))
      throw new No('Only Fran can plug in a File card, on the desk.', '', true);
    // Nor their rows, nor a way to change them. A Records card that's still empty can be plugged in, for an app that's being made.
    for (const c of cords.map((x) => cordOf(x, self))) {
      const full = (id) => layout.panes.some((p) => p.id === id && p.app === 'records') && rowsIn(e, id) > 0;
      if ((full(c.from) && !allowed) || full(c.to) || changesRows(layout, [c.to]).some(full))
        throw new No(
          'There are rows in that Records card, so only Fran can plug something in that reads or changes them, on the desk.',
          '',
          true,
        );
    }
    // What came to a card by a cord that Fran allowed an agent stays on the desk, as they were told: also when it's plugged on later, or the first cord is out.
    const kept = allowed || !cords.length ? new Set() : desk.byYes(e, [...beside, { id: board, layout }]);
    for (const c of kept.size ? cords.map((x) => cordOf(x, self)) : []) {
      const from = kept.has(c.from) && layout.panes.find((p) => p.id === c.from);
      if (!from || portsOf(from).out.find((p) => p.name === c.out)?.type === 'trigger') continue; // a trigger carries nothing
      if (!access()?.stays(e, board, layout, c))
        throw new No(
          `${JSON.stringify(c)}: Fran’s rows, items or files got to card ${c.from} by a cord that Fran allowed, for as long as they stay on the desk. This one could take them further, so only Fran can plug it in, on the desk.`,
        );
    }
    // Nor any of them by a detour, through a card or a board that they reach already.
    // With a yes that's what they were asked about, and access.js looked at every card it gets to.
    const one = allowed && cordOf(cords[0], self),
      but = one ? { ...layout, cables: layout.cables.filter((c) => !sameCord(c, one)) } : layout;
    const brought = desk.rowsBrought(e, [...beside, { id: board, layout: but }], holds);
    if (made.some((p) => brought.has(p.id)))
      throw new No(
        'That would bring rows of a Records card, or items from Invento, or what a Source card read, or what was sent to a Webhook card, or the guests of an Invite page, or a file’s words, to a custom card. Only Fran can plug that in, on the desk.',
      );
  }
  /** Whether an agent may bring these boards ({ id, name, layout }) in a file (boardfile.js): '' or why not. The rules are those for a board it makes with
   *  its tools, cord by cord, so a file can't get it what they refuse. */
  function mayBring(e, boards) {
    try {
      for (const b of boards) {
        const { panes } = b.layout,
          called = (p) => `card ${p.id} (${p.title || calledOf(p.app)}) on “${b.name}”`;
        for (const p of panes) {
          if (p.app !== 'folder' && !Object.hasOwn(KINDS, p.app))
            throw new No(
              `${called(p)}: ${Object.hasOwn(NOT_FOR_AGENTS, p.app) ? `only Fran adds that card, on the desk: ${NOT_FOR_AGENTS[p.app]}.` : 'agents can’t put that app on a board.'}`,
            );
          if (p.empty && p.app !== 'note') throw new No(`${called(p)}: an empty place for an app is Fran’s to make.`);
          if (p.watch !== undefined && !WATCHABLE.includes(p.watch))
            throw new No(`${called(p)}: watch is one of: ${WATCHABLE.join(', ')}.`);
          if (spotOf({ x: Math.round(p.x), y: Math.round(p.y) }).why)
            throw new No(`${called(p)}: it lies too far out. x and y go from -${FAR} to ${FAR}.`);
          const { why } = setsOf(p.app, setOf(p) || undefined);
          if (why) throw new No(`${called(p)}: ${why}`);
        }
        // Nor a card over another one, as with at.
        const rooms = roomsOf(b.layout).map(roomOf);
        for (const [i, r] of rooms.entries())
          for (const o of rooms.slice(i + 1))
            if (r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h)
              throw new No(`${called(r)} lies over card ${o.id}. Move them apart.`);
        plugIn(
          e,
          b.id,
          { ...structuredClone(b.layout), cables: [] },
          b.layout.cables,
          null,
          Infinity,
          boards.filter((x) => x !== b),
        );
      }
      return '';
    } catch (err) {
      if (err instanceof No) return err.message;
      throw err;
    }
  }
  /** A cord an agent plugs in could set off a chain that was already started: what it goes to waits for Start again. */
  function waitFrom(layout, id) {
    const p = layout.panes.find((x) => x.id === id);
    if (CHAIN(p.app)) p.wait = true;
    else for (const x of setOff(layout, id)) layout.panes.find((y) => y.id === x).wait = true;
  }
  const cordOf = (c, self) => ({
    from: c?.from === 'this' && self ? self : String(c?.from ?? ''),
    out: String(c?.out ?? ''),
    to: c?.to === 'this' && self ? self : String(c?.to ?? ''),
    in: String(c?.in ?? ''),
    ...asOf(c),
  });
  /** A cord by its ends alone. */
  const bare = (c) => {
    const { from, out, to, in: into } = cordOf(c);
    return { from, out, to, in: into };
  };
  /** What an agent says of a picture that goes into a Picture card. */
  const asOf = (c) => cordNotes({ in: c?.in, as: c?.as, style: c?.style });
  const names = (ports) => ports.map((p) => `${p.name} (${p.type})`).join(', ') || 'none';
  function portsLine(layout, cord) {
    const a = layout.panes.find((p) => p.id === cord.from),
      b = layout.panes.find((p) => p.id === cord.to);
    return `${a ? `Outlets of ${a.id}: ${names(portsOf(a).out)}.` : `There’s no card ${cord.from}.`} ${b ? `Inlets of ${b.id}: ${names(portsOf(b).in)}.` : `There’s no card ${cord.to}.`}`;
  }
  const newPane = (kind, extra, size = {}, usual = KINDS[kind]) => {
    const [w, h] = usual,
      to = (v, d, least) => (Number.isFinite(v) ? sizeTo(v, least) : d);
    return {
      id: `p-${crypto.randomBytes(8).toString('hex')}`,
      app: kind,
      ...extra,
      x: 0,
      y: 0,
      w: Math.max(kind === 'midi' ? w : 0, to(size.width, w)),
      h: to(size.height, h, Math.min(240, h)), // some are lower than 240 by themselves
    };
  };
  const madePane = (a, size) =>
    newPane(
      'made',
      { made: a.id, ...paneOf(a), fits: 0 },
      { width: size?.width ?? a.size?.[0], height: size?.height ?? a.size?.[1] },
    );
  /** Refuses one more card on a board that's full. Fran can be asked to make room (access.js). */
  function roomOn(b) {
    const most = mostOf(b.layout);
    if (b.layout.panes.length < most) return;
    if (most >= TOP) throw new No(`${b.name} is full: a board holds ${TOP} cards at most.`);
    throw new No(`${b.name} is full: it holds ${most} cards, and only Fran makes room for more.`, '', {
      rule: 'grow',
      board: b.id,
      most: roomFor(most + 1),
    });
  }
  /** Add one pane with its cords, all or nothing. by: the connection adding it, whose wish it may be for. Answers { board, card }. */
  function addPane(e, board, pane, cords, conn = '', by = conn, at = null) {
    const b = boardFor(e, board);
    const near = (Array.isArray(cords) ? cords : [])
      .map((c) => (c?.to === 'this' ? c.from : c?.to))
      .find((id) => b.layout.panes.some((p) => p.id === id));
    roomOn(b);
    done(
      desk.change(e, b.id, (layout) => {
        place(layout, pane, near, wished(e, b.id, by), at);
        plugIn(e, b.id, layout, cords, pane.id);
      }),
    );
    onAdded(e, b.id, pane.id, by);
    return {
      board: { id: b.id, name: b.name },
      card: pane.id,
      at: { x: pane.x, y: pane.y },
      ...both(waiting(e, b.id), clipped(conn)),
    };
  }

  return { roomOn, nearFree, plugIn, mayBring, cordOf, bare, names, newPane, madePane, addPane };
}
