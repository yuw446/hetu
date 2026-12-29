// Card folders: several cards of a board folded into one that shows what goes in, one card to look at, and what comes out.
// Like Pure Data's subpatches with "graph on parent". No page in here, only the rules, so tests can run them.
//
// A folder is a pane of its own, app 'folder'. The cards in it stay on the board, with their own places and cords, and say
// which folder they're in (folder: its pane's id), so everything that runs through them runs the same, folded or not.
// Folders can be in folders. A folder's own fields: open: true while its cards are laid out in a frame; view: the card it
// shows while folded, or 'none' (nothing kept: the last one in the flow); faces: the loose ports they chose to show on it; front:
// several cards or controls to show instead of one, and names: what its ports are called (both in front-rules.js).
import { isLive, portsOf } from '../cords/patch.js';
import { groupsOf } from './stack.js';
import { roomOf, GRID } from './space.js';
import { portSlots } from '../cords/route.js';
import { boxesOf, withSheets, repointed } from './front-rules.js';

const at = (layout, id) => layout.panes.find((p) => p.id === id);
/** While they're in a board card (nest.js), the folder that holds all that's outside it. It's never on the page, nor saved. */
export const OUT = '.out';
export const isFolder = (p) => p?.app === 'folder';
/** The folder a pane is in, or null. */
export const parentOf = (layout, p) => {
  const f = p?.folder && at(layout, p.folder);
  return isFolder(f) && f !== p ? f : null;
};
/** Every folder around a pane, the nearest first. */
export function foldersAround(layout, p) {
  const all = [];
  for (let f = parentOf(layout, p); f && !all.includes(f); f = parentOf(layout, f)) all.push(f);
  return all;
}
/** The folded folder that stands for a pane on the board, or null when the pane stands there itself. */
export const coverOf = (layout, p) =>
  foldersAround(layout, p)
    .filter((f) => !f.open)
    .at(-1) || null;
/** The panes right in a folder; and all of them, with those in the folders inside it. */
export const childrenOf = (layout, id) => layout.panes.filter((p) => parentOf(layout, p)?.id === id);
export const insideOf = (layout, id) => layout.panes.filter((p) => foldersAround(layout, p).some((f) => f.id === id));
/** The cards in a folder, without the folders. */
export const cardsOf = (layout, id) => insideOf(layout, id).filter((p) => !isFolder(p));
const boardOn = (id) => id.slice(0, id.lastIndexOf('.') + 1); // a card in a board card has that one's id before its own (nest.js)
/** The ids of the cards that go when these are closed: for a stack, those in it, and it goes with the last. What's in a board card stays on its board. */
export function closedWith(layout, ids) {
  return [
    ...new Set(
      ids.flatMap((id) => {
        const p = at(layout, id);
        if (!p) return [];
        return isFolder(p) && !p.board
          ? insideOf(layout, id)
              .filter((c) => boardOn(c.id) === boardOn(id) && (!isFolder(c) || c.board))
              .map((c) => c.id)
          : [id];
      }),
    ),
  ];
}

/** The card a folder shows while it's folded, or null: the one they chose, or else the last one things flow to. */
export function viewOf(layout, folder) {
  if (folder.view === 'none') return null;
  const cards = cardsOf(layout, folder.id),
    chosen = cards.find((p) => p.id === folder.view);
  if (chosen || !cards.length) return chosen || null;
  return at(layout, groupsOf({ panes: cards, cables: layout.cables })[0].ids.at(-1));
}

/** The rows of a folder's front whose cards are in it. None is an empty list. */
export function rowsOf(layout, folder) {
  if (!folder.front) return [];
  const ids = new Set(cardsOf(layout, folder.id).map((p) => p.id));
  return repointed({ front: folder.front }, (id) => (ids.has(id) ? id : null)).front || [];
}
export const EDGE = 8,
  FRAME_BAR = 42; // how much of a frame shows beside what's in it, and how high its own bar is
/** The card in a folder that goes around the others as a frame, or null. */
export const frameCard = (layout, folder) =>
  (folder.around && cardsOf(layout, folder.id).find((p) => p.id === folder.around)) || null;
/** What a folded folder shows and where, under its bar, in a box w by h: the pieces of its front, or else the one card that viewOf() gives. */
export function frontOf(layout, folder, w = folder.w - 2, h = folder.h - 42) {
  const rows = rowsOf(layout, folder),
    view = rows.length ? null : viewOf(layout, folder);
  const all = rows.length ? rows : view ? [{ pieces: [{ card: view.id }] }] : [],
    round = frameCard(layout, folder);
  if (!round) return withSheets(layout, boxesOf(all, w, h));
  // A frame: its own card lies behind the others and shows round them, with its bar along the bottom. First, so that it's drawn lowest.
  const inner = withSheets(
    layout,
    boxesOf(
      all.map((r) => ({ ...r, pieces: r.pieces.filter((x) => x.card !== round.id) })).filter((r) => r.pieces.length),
      w - 2 * EDGE,
      h - FRAME_BAR,
    ),
    round.id,
  );
  return [
    {
      card: round.id,
      show: 'bar',
      row: (inner.at(-1)?.row ?? -1) + 1,
      at: 0,
      x: 0,
      y: 0,
      w,
      h,
      lineTop: false,
      lineLeft: false,
    },
    ...inner.map((b) => ({ ...b, x: b.x + EDGE, inside: true })),
  ];
}
/** Which of the folder's two round corners at the bottom a piece lies in. */
export const cornersOf = (boxes, b) =>
  b.show === 'bar'
    ? ['end-left', 'end-right']
    : b.inside
      ? []
      : b.row < boxes.at(-1).row
        ? []
        : [...(b.at ? [] : ['end-left']), ...(boxes.at(-1).at === b.at ? ['end-right'] : [])];
/** The cards it shows, whole or only what they show, the lowest on the page first: a frame lies behind what's in it. */
export const shownOf = (layout, folder) =>
  frontOf(layout, folder)
    .filter((x) => !x.control)
    .map((x) => x.card);
/** Leave out of a folder what names a card that isn't in it any more. */
function trim(layout, folder) {
  if (folder.around && !frameCard(layout, folder)) delete folder.around;
  if (!folder.front && !folder.names) return;
  // A card in a board card is named by the way to it, and on the saved board only that board card can be seen.
  const ids = new Set(insideOf(layout, folder.id).map((p) => p.id)),
    here = (id) => id.split('.').some((_, i, all) => ids.has(all.slice(0, i + 1).join('.')));
  const { front, names } = repointed({ front: folder.front, names: folder.names }, (id) => (here(id) ? id : null));
  if (front) folder.front = front;
  else delete folder.front;
  if (names) folder.names = names;
  else delete folder.names;
}

export const faceKey = (side, f) => `${side} ${f.card} ${f.port.name}`;
/**
 * The ports a folder could show: every outlet of its cards, and every inlet that has a cord across its edge or no cord from inside.
 * Answers { in: [{ card, port, crossing, shown, name? }], out: [...] }, left to right as the cards lie on the board. Shown are
 * those with a cord across the edge, and of the loose ones those they chose; or, before they chose any, those of the cards
 * where the flow inside begins and ends.
 */
export function facesOf(layout, id) {
  const cards = cardsOf(layout, id).sort((a, b) => a.x - b.x || a.y - b.y),
    ids = new Set(cards.map((p) => p.id));
  const chosen = Array.isArray(at(layout, id)?.faces) ? new Set(at(layout, id).faces) : null;
  const named = new Map((at(layout, id)?.names || []).map((x) => [x.face, x.name]));
  const side = (s, mine, name, other) =>
    cards.flatMap((p) => {
      const cords = layout.cables.filter((c) => c[mine] === p.id),
        inner = cords.filter((c) => ids.has(c[other]));
      return portsOf(p)
        [s].map((port) => {
          const crossing = cords.some((c) => c[name] === port.name && !ids.has(c[other])),
            face = { card: p.id, port, crossing },
            key = faceKey(s, face);
          if (named.has(key)) face.name = named.get(key);
          if (!crossing && (port.type === 'tool' || port.side)) return null; // cards are given as tools, and blocks of an answer plugged in, with the folder open
          // An inlet that a card inside feeds is taken. An outlet used inside can still go out too, but only when they say so.
          if (!crossing && s === 'in' && inner.some((c) => c[name] === port.name)) return null;
          return { ...face, shown: crossing || (chosen ? chosen.has(faceKey(s, face)) : !inner.length) };
        })
        .filter(Boolean);
    });
  return { in: side('in', 'to', 'in', 'from'), out: side('out', 'from', 'out', 'to') };
}
/** One cord looked at alone, in the shape joinedTo gives: the card that feeds it is 'up', the one it feeds 'down'. Null when a folded folder hides it. */
export function joinedBy(layout, cord) {
  const stands = (x) => {
      const p = at(layout, x);
      return p && (coverOf(layout, p) || p).id;
    },
    from = stands(cord.from),
    to = stands(cord.to);
  if (!from || !to || from === to) return null;
  const cards = new Map([
      [from, 'up'],
      [to, 'down'],
    ]),
    frames = new Set();
  for (const x of cards.keys())
    for (const f of foldersAround(layout, at(layout, x))) if (!cards.has(f.id)) frames.add(f.id);
  return { cards, cords: new Map([[cord, 'self']]), frames };
}
/**
 * What a card is joined to, for looking at it alone: { cards, cords, frames }, the panes that stay lit (itself, and those a cord
 * joins it to) and the cords between, each with its side: 'self', 'up' (it feeds the card), 'down' (the card feeds it) or
 * 'both', in a loop. frames are the open folders round any of them. whole: all that feeds it and all it feeds, not just the
 * next ones. A folded folder stands for its cards, and an open one is looked at with all the cards in it.
 */
export function joinedTo(layout, id, whole = false) {
  const stands = (x) => {
    const p = at(layout, x);
    return p && (coverOf(layout, p) || p).id;
  };
  const p = at(layout, id),
    start = new Set(isFolder(p) && p.open ? cardsOf(layout, id).map((c) => stands(c.id)) : [stands(id)]);
  const drawn = layout.cables
    .map((cord) => ({ cord, from: stands(cord.from), to: stands(cord.to) }))
    .filter((c) => c.from && c.to && c.from !== c.to);
  const cards = new Map([...start].map((x) => [x, 'self'])),
    cords = new Map(),
    frames = new Set();
  const mark = (map, x, side) => {
    const had = map.get(x);
    if (had !== 'self') map.set(x, had && had !== side ? 'both' : side);
  };
  for (const [here, there, side] of [
    ['to', 'from', 'up'],
    ['from', 'to', 'down'],
  ]) {
    const seen = new Set(start),
      next = [...start];
    while (next.length) {
      const x = next.pop();
      for (const c of drawn)
        if (c[here] === x) {
          if (start.has(c.from) && start.has(c.to)) {
            cords.set(c.cord, 'self');
            continue;
          }
          mark(cords, c.cord, side);
          mark(cards, c[there], side);
          if (whole && !seen.has(c[there])) {
            seen.add(c[there]);
            next.push(c[there]);
          }
        }
    }
  }
  if (p) cards.set(stands(id), 'self');
  for (const x of cards.keys())
    for (const f of foldersAround(layout, at(layout, x))) if (!cards.has(f.id)) frames.add(f.id);
  return { cards, cords, frames };
}
/** How many cords are drawn into a card's port: not those between two cards folded away together. */
export const cordsAt = (layout, card, side, name) =>
  layout.cables.filter(
    (c) =>
      (side === 'in' ? c.to === card && c.in === name : c.from === card && c.out === name) &&
      (coverOf(layout, at(layout, c.from))?.id || c.from) !== (coverOf(layout, at(layout, c.to))?.id || c.to),
  ).length;
/** How wide a folder has to be for its ports. */
export const widthFor = (layout, id) => {
  const faces = facesOf(layout, id);
  return Math.max(
    ...['in', 'out'].map((s) => {
      const shown = faces[s].filter((f) => f.shown);
      return portSlots(
        shown.map((f) => cordsAt(layout, f.card, s, f.port.name)),
        shown.map((f) => isLive(f.port)),
      ).width;
    }),
  );
};

export const PAD = GRID,
  TOP = 3 * GRID; // an open folder's frame: the room round its cards, and above them for its bar and their inlets
/** The frame an open folder draws round its cards. */
export function frameOf(layout, id, seen = new Set()) {
  seen.add(id);
  const rooms = childrenOf(layout, id)
    .filter((p) => !seen.has(p.id))
    .map((p) => (isFolder(p) && p.open ? frameOf(layout, p.id, seen) : roomOf(p)));
  if (!rooms.length) return roomOf(at(layout, id));
  const x = Math.min(...rooms.map((r) => r.x)) - PAD,
    y = Math.min(...rooms.map((r) => r.y)) - TOP;
  return {
    x,
    y,
    w: Math.max(...rooms.map((r) => r.x + r.w)) + PAD - x,
    h: Math.max(...rooms.map((r) => r.y + r.h)) + PAD - y,
  };
}
/** What stands on the board, from the back to the front: as the panes are listed, but an open folder's frame lies under all that's in it. */
export function layersOf(layout) {
  const all = new Set();
  for (const p of layout.panes)
    if (p.id !== OUT && !coverOf(layout, p)) for (const x of [...foldersAround(layout, p).reverse(), p]) all.add(x);
  return [...all].filter((p) => p.id !== OUT);
}
/** What comes to the front together, from the back to the front: a card or a folded folder by itself, an open folder's frame with all that lies in it. */
export function plateOf(layout, id) {
  const p = at(layout, id);
  if (!p?.open) return p ? [p] : [];
  const inside = new Set(insideOf(layout, id));
  return [p, ...layersOf(layout).filter((x) => inside.has(x))];
}
/** Bring a pane that stands on the board to the front, in the order that's saved. Answers whether anything lay over it, so whether that's to be seen. */
export function toFront(layout, id) {
  const layers = layersOf(layout),
    mine = plateOf(layout, id),
    box = (p) => (p.open ? frameOf(layout, p.id) : roomOf(p));
  const under = mine.some((p) => {
    const a = box(p);
    return layers.slice(layers.indexOf(p) + 1).some((q) => {
      if (mine.includes(q)) return false;
      const b = box(q);
      return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    });
  });
  layout.panes.splice(0, layout.panes.length, ...layout.panes.filter((p) => !mine.includes(p)), ...mine);
  return under;
}
/** The open folder whose frame is at a point of the board, the one in front, or null. */
export const frameAt = (layout, { x, y }) =>
  layersOf(layout)
    .filter((p) => {
      if (!p.open) return false;
      const f = frameOf(layout, p.id);
      return x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h;
    })
    .at(-1) || null;
/** The boxes taken on the board: cards, folded folders, and open folders' frames. Not what's folded away. */
export const roomsOf = (layout) =>
  layout.panes
    .filter((p) => p.id !== OUT && !coverOf(layout, p))
    .map((p) => (isFolder(p) && p.open ? frameOf(layout, p.id) : { ...roomOf(p), collapsed: false }));

/** Put cards in a new folder, folded, where they were. ids: panes that stand on the board. Answers the folder, or null. */
export function makeFolder(layout, ids, id) {
  const chosen = new Set(ids),
    mine = layout.panes.filter((p) => chosen.has(p.id) && !foldersAround(layout, p).some((f) => chosen.has(f.id)));
  if (!mine.length) return null;
  const parents = new Set(mine.map((p) => parentOf(layout, p)?.id || '')),
    parent = parents.size === 1 ? [...parents][0] : '';
  const boxes = mine.map((p) => (isFolder(p) && p.open ? frameOf(layout, p.id) : p));
  const folder = {
    id,
    app: 'folder',
    ...(parent ? { folder: parent } : {}),
    x: Math.min(...boxes.map((p) => p.x)),
    y: Math.min(...boxes.map((p) => p.y)),
    w: 360,
    h: 288,
  };
  layout.panes.push(folder);
  layout.deck.push(id);
  for (const p of mine) p.folder = id;
  const view = viewOf(layout, folder);
  if (view) Object.assign(folder, { w: view.w, h: view.h });
  folder.w = Math.max(folder.w, widthFor(layout, id));
  tidy(layout);
  return folder;
}
/** The kinds of card that can go around another as a frame, and what the other has to take in for it to make sense: a real light plays what the card inside shows. */
const FRAMES = { homelight: { type: 'light', icon: 'sun', colour: 'gold' } };
const loose = (layout, p) => !!p && !coverOf(layout, p);
/** Whether a card can go around another one as its frame. */
export function framesIt(layout, id, inner) {
  const f = at(layout, id),
    p = at(layout, inner),
    type = f && Object.hasOwn(FRAMES, f.app) && FRAMES[f.app].type;
  return (
    !!type &&
    f !== p &&
    loose(layout, f) &&
    loose(layout, p) &&
    !isFolder(p) &&
    !Object.hasOwn(FRAMES, p.app) &&
    !frameCard(layout, parentOf(layout, p) || {}) &&
    !frameCard(layout, parentOf(layout, f) || {}) &&
    portsOf(p).in.some((x) => x.type === type)
  );
}
/**
 * Put a card around another as its frame. They become a stack where the inner one was, with its sockets and the frame's own on it, and every
 * cord stays. With nothing plugged into the frame yet, it takes what the inner one takes. Answers the stack, or null.
 */
export function putAround(layout, id, inner, stack, name = '') {
  if (!framesIt(layout, id, inner)) return null;
  const f = at(layout, id),
    p = at(layout, inner),
    { type, icon, colour } = FRAMES[f.app],
    home = parentOf(layout, p)?.id;
  const own = portsOf(f).in.find((x) => x.type === type),
    its = portsOf(p).in.find((x) => x.type === type),
    fed = layout.cables.find((c) => c.to === inner && c.in === its.name);
  if (fed && !layout.cables.some((c) => c.to === id && c.in === own.name))
    layout.cables = [...layout.cables, { from: fed.from, out: fed.out, to: id, in: own.name }];
  delete f.collapsed;
  delete p.collapsed;
  delete f.folder;
  if (home) f.folder = home;
  const s = makeFolder(layout, [inner, id], stack),
    face = (q, side) => portsOf(q)[side].map((port) => faceKey(side, { card: q.id, port }));
  Object.assign(s, {
    ...(name ? { title: name } : {}),
    icon: f.icon || icon,
    colour: f.colour || colour,
    around: id,
    front: [{ pieces: [{ card: inner }] }],
    faces: [...face(p, 'in'), ...face(f, 'in'), ...face(p, 'out'), ...face(f, 'out')],
    x: p.x - EDGE - 1,
    y: p.y,
    w: Math.max(p.w + 2 * EDGE, widthFor(layout, stack)),
    h: p.h + FRAME_BAR,
  });
  return s;
}
/** Take a folder away and leave its cards on the board, or in the folder it was in. */
export function unfolder(layout, id) {
  const parent = parentOf(layout, at(layout, id))?.id;
  for (const p of childrenOf(layout, id)) {
    if (parent) p.folder = parent;
    else delete p.folder;
  }
  layout.panes = layout.panes.filter((p) => p.id !== id);
  layout.deck = layout.deck.filter((x) => x !== id);
}
/** Put a pane in a folder, or take it out (into: null). A folder never goes in itself. Answers whether it moved. */
export function moveInto(layout, id, into) {
  const p = at(layout, id);
  if (
    !p ||
    into === id ||
    (parentOf(layout, p)?.id || null) === into ||
    (into && insideOf(layout, id).some((x) => x.id === into))
  )
    return false;
  if (into) p.folder = into;
  else delete p.folder;
  tidy(layout);
  return true;
}
/** Mend a board: no card in a folder that's gone, no folder in itself, and no empty folder. (A board card's are on its own board.) */
export function tidy(layout) {
  for (const p of layout.panes)
    if (p.folder && (!parentOf(layout, p) || (isFolder(p) && foldersAround(layout, p).includes(p)))) delete p.folder;
  for (
    let empty;
    (empty = layout.panes.filter((p) => isFolder(p) && !p.board && !childrenOf(layout, p.id).length)).length;
  ) {
    layout.panes = layout.panes.filter((p) => !empty.includes(p));
    layout.deck = layout.deck.filter((x) => !empty.some((p) => p.id === x));
  }
  for (const p of layout.panes) if (isFolder(p) && !p.board) trim(layout, p);
  return layout;
}

/** The phone's column: groupsOf, with a folded folder as one card (its bar, then what it shows) and an open one
 *  followed by its cards. */
export function stackOf(layout) {
  const walk = (parent) => {
    const here = layout.panes.filter((p) => p.id !== OUT && (parentOf(layout, p)?.id || null) === parent),
      ids = new Set(here.map((p) => p.id));
    const top = (id) => {
      const p = at(layout, id);
      return p && [p, ...foldersAround(layout, p)].find((x) => ids.has(x.id))?.id;
    };
    const cables = layout.cables
      .map((c) => ({ ...c, from: top(c.from), to: top(c.to) }))
      .filter((c) => c.from && c.to && c.from !== c.to);
    return groupsOf({ panes: here, cables }).map((g) => {
      let open = false;
      const all = g.ids.flatMap((id) => {
        const p = at(layout, id);
        if (!isFolder(p)) return [id];
        if (p.open) {
          open = true;
          return [id, ...walk(id).flatMap((x) => x.ids)];
        }
        return p.collapsed
          ? [id]
          : [
              id,
              ...frontOf(layout, p)
                .filter((x) => !x.control)
                .sort((a, b) => a.row - b.row || a.at - b.at)
                .map((x) => x.card),
            ];
      });
      return { ids: all, joined: g.joined || open };
    });
  };
  return walk(null);
}

/** A custom card says itself that it was pressed, and its code can say so with no press. So once one came to the top by its own word, the questions on
 *  cards take no press for a moment: one that was meant for the card that lay there before mustn't land on Allow. */
export function makeRisen(now = () => performance.now(), rest = 600) {
  let at = -Infinity;
  return {
    rose() {
      at = now();
    },
    holds: (target) => now() - at < rest && !!target?.closest?.('[data-asks], .pane.asking')?.closest('.pane'),
  };
}

/** The card that comes to the top because the page in this frame got the focus, or undefined. Never a custom card: its code can take the
 *  focus by itself, and so put a question of its own under a press that was meant for the card over it. */
export const raisedBy = (frame) => (frame.closest('.made-frame') ? undefined : frame.closest('.pane')?.dataset.id);
