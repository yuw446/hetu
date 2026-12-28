// A small map of a board: its cards where they sit, each in its colour with its icon, and the cords between them, square with
// round corners like the board's own (route.js).
import { icon } from '../shared/icons.js';
import { controlAt, isLive, portsOf } from '../cords/patch.js';
import { portSlots, roundPaths, routes } from '../cords/route.js';
import { cordsAt, coverOf, facesOf, frameOf, isFolder } from './folder.js';
import { GRID, roomOf } from './space.js';

const NS = 'http://www.w3.org/2000/svg',
  MARGIN = 48;
const svgEl = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

/** The part of a board that holds these boxes, with a margin round them. */
function around(boxes) {
  const x = Math.min(...boxes.map((r) => r.x)) - MARGIN,
    y = Math.min(...boxes.map((r) => r.y)) - MARGIN;
  return {
    x,
    y,
    w: Math.max(...boxes.map((r) => r.x + r.w)) + MARGIN - x,
    h: Math.max(...boxes.map((r) => r.y + r.h)) + MARGIN - y,
  };
}

/**
 * For two maps of a board where only some cards are tidied. was, now: the boxes by id, before and after; chosen: the ids of those cards.
 * Answers still, the ids of what stays where it is, and view, one part of the board for both maps, with the chosen cards in it before and after.
 */
export function closeUp(was, now, chosen) {
  const still = new Set(
    [...was].filter(([id, a]) => ['x', 'y', 'w', 'h'].every((k) => a[k] === now.get(id)[k])).map(([id]) => id),
  );
  const shown = [...was.keys()].filter((id) => chosen.has(id) || !still.has(id));
  return { still, view: around(shown.flatMap((id) => [was.get(id), now.get(id)])) };
}

/** rooms: [{ id, x, y, w, h, title, icon, accent, frame }], id only where it's needed, frame for an open folder, still to dim it; cords: paths, or { d, wireless, still }, wireless for one whose line is hidden on the board. view: the part of the board to show, { x, y, w, h }, or else all of it. Each room is a g with its id as data-id. */
export function boardMap({ rooms, cords, view = around(rooms) }, name) {
  const { x, y, w, h } = view;
  const card = (r) => {
    const size = Math.min(r.w, r.h, 240) * 0.45,
      pic = icon(r.icon),
      g = svgEl(
        'g',
        { class: `${r.frame ? 'frame' : 'card'}${r.still ? ' still' : ''}`, ...(r.id ? { 'data-id': r.id } : {}) },
        svgEl('title'),
        svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 16 }),
      );
    g.style.setProperty('--accent', r.accent);
    g.querySelector('title').textContent = r.title;
    if (!r.frame) {
      for (const [k, v] of Object.entries({
        x: r.x + (r.w - size) / 2,
        y: r.y + (r.h - size) / 2,
        width: size,
        height: size,
      }))
        pic.setAttribute(k, v);
      g.append(pic);
    }
    return g;
  };
  return svgEl(
    'svg',
    { class: 'board-map', viewBox: `${x} ${y} ${w} ${h}`, role: 'img', 'aria-label': name },
    ...rooms.filter((r) => r.frame).map(card),
    ...cords.map((c) =>
      svgEl('path', {
        class: `map-cord${c.wireless ? ' wireless' : ''}${c.still ? ' still' : ''}`,
        d: c.d ?? c,
      }),
    ),
    ...rooms.filter((r) => !r.frame).map(card),
  );
}

/**
 * The cords of a small map, drawn as the board draws its own: from socket to socket, along the grid, round the cards and side by side.
 * rooms: what stands on the board, by id. cords: [{ from, to, out, in }], from and to the ids of rooms, out and in the socket at each
 * end as 'card port'. One into a control ends at its card's left side, near the top, and one from a part of an answer starts at its right. joined: for a map that's too small to tell cords side by side apart (routes).
 * closed: the sockets in use have closed up to the left, as in play mode. Answers a path for each.
 */
export function cordPaths(layout, rooms, cords, joined = false, closed = false) {
  const room = new Map(rooms.map((r) => [r.id, r])),
    ports = new Map();
  /** Where a cord ends on its card's edge: at its socket, as on the board. */
  const plug = (id, side, key) => {
    const at = `${side} ${id}`,
      r = room.get(id),
      pane = layout.panes.find((x) => x.id === id),
      beside = pane && !isFolder(pane) && side === 'out' ? portsOf(pane).out.filter((x) => x.side) : [],
      control = (k) => (side === 'in' ? controlAt(k.split(' ')[1]) : beside.some((x) => `${id} ${x.name}` === k));
    if (control(key)) return { x: side === 'in' ? r.x : r.x + r.w, y: r.y + Math.min(r.h / 2, 3 * GRID), side: true };
    if (!ports.has(at)) {
      const p = layout.panes.find((x) => x.id === id),
        here = cords.filter((c) => (side === 'in' ? c.to : c.from) === id).map((c) => c[side]);
      const all = [
          ...new Set([
            ...(isFolder(p)
              ? facesOf(layout, id)
                  [side].filter((f) => f.shown)
                  .map((f) => `${f.card} ${f.port.name}`)
              : portsOf(p)[side].map((x) => `${id} ${x.name}`)),
            ...here,
          ]),
        ].filter((k) => !control(k) && (!closed || cordsAt(layout, k.split(' ')[0], side, k.split(' ')[1]) > 0)),
        live = (k) => {
          const [card, name] = k.split(' ');
          return isLive(portsOf(layout.panes.find((x) => x.id === card))[side].find((x) => x.name === name));
        };
      const slots = portSlots(
        all.map((k) => here.filter((h) => h === k).length),
        all.map(live),
      ).at;
      ports.set(at, new Map(all.map((k, i) => [k, slots[i]])));
    }
    return { x: r.x + Math.min(r.w - GRID, ports.get(at).get(key)), y: side === 'in' ? r.y : r.y + r.h };
  };
  // Lines on a map don't get thinner with it, so they all keep the room of the widest (live).
  return roundPaths(
    routes(
      rooms.filter((r) => !r.frame),
      cords.map((c) => ({
        from: c.from,
        to: c.to,
        live: true,
        a: plug(c.from, 'out', c.out),
        b: plug(c.to, 'in', c.in),
      })),
      joined,
    ),
  );
}

/** What boardMap draws, of a board as it's kept. A card folded away shows as the folder it's in. lookOf(pane) → { title, icon, accent }. */
export function drawing(layout, lookOf) {
  const panes = new Map(layout.panes.map((p) => [p.id, p])),
    stands = (id) => {
      const p = panes.get(id.split('.')[0]);
      return coverOf(layout, p) || p;
    };
  const rooms = layout.panes
    .filter((p) => !coverOf(layout, p))
    .map((p) => {
      const frame = isFolder(p) && !!p.open,
        { x, y, w, h } = frame ? frameOf(layout, p.id) : roomOf(p);
      return { id: p.id, x, y, w, h, frame, ...lookOf(p) };
    });
  const cords = layout.cables
    .map((c) => ({
      from: stands(c.from).id,
      to: stands(c.to).id,
      out: `${c.from} ${c.out}`,
      in: `${c.to} ${c.in}`,
      wireless: !!c.wireless,
    }))
    .filter((c) => c.from !== c.to);
  // A wireless one too, so that no connection of a stranger's board goes unseen.
  return { rooms, cords: cordPaths(layout, rooms, cords).map((d, i) => ({ d, wireless: cords[i].wireless })) };
}
