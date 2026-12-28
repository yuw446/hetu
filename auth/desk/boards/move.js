// Moving cards to another board: what both boards are afterwards. No page in here, only the rules, for the server (src/boards/moves.js) and for the
// open board, which keeps its boards in the browser (local.js).
//
// A card keeps its id, so all that's kept by it comes along: its words, rows, versions, answers, and whether it's sensitive. The cords between
// the moved cards come too; those to cards that stay are unplugged.
import { faceKey, facesOf, insideOf, isFolder, roomsOf, tidy } from './folder.js';
import { cordsOf, mostOf, roomFor } from './grow-rules.js';

const GRID = 24,
  first = (way) => way.split('.')[0];
/** The cards that go when these do: a stack takes along all that's in it. */
export const going = (layout, ids) =>
  new Set(
    ids
      .filter((id) => layout.panes.some((p) => p.id === id))
      .flatMap((id) => [
        id,
        ...(isFolder(layout.panes.find((p) => p.id === id)) ? insideOf(layout, id).map((p) => p.id) : []),
      ]),
  );
/** The cords that are unplugged by it: those with one end at a card that stays. */
export const cutBy = (layout, all) => layout.cables.filter((c) => all.has(first(c.from)) !== all.has(first(c.to)));
/** The box round what stands on a board. */
function boxOf(layout) {
  const all = roomsOf(layout),
    x = Math.min(...all.map((r) => r.x)),
    y = Math.min(...all.map((r) => r.y));
  return { x, y, w: Math.max(...all.map((r) => r.x + r.w)) - x, h: Math.max(...all.map((r) => r.y + r.h)) - y };
}
/** The sliders and pads that a cord goes into stand on the card as long as the cord does. */
function dropControls(layout) {
  for (const p of layout.panes)
    if (p.controls) {
      p.controls = p.controls.filter((x) => layout.cables.some((c) => c.to === p.id && c.in === x.name));
      if (!p.controls.length) delete p.controls;
    }
}

/**
 * Move cards (ids) from one layout to another, which may be empty. Neither is changed. Answers { from, to, cards: the ids that went, tops: those that
 * stand on the board, cut: how many cords were unplugged }, or { problem }.
 */
export function moved(from, ids, to) {
  const all = going(from, ids),
    cut = cutBy(from, all);
  if (!all.size) return { problem: 'Those cards aren’t on the board any more.' };
  const most = to.panes.length ? mostOf(to) : roomFor(all.size); // a new board has the room these take
  if (to.panes.length + all.size > most)
    return { problem: `That board holds ${most} cards, and hasn’t room for ${all.size} more.` };
  const mine = from.panes
    .filter((p) => all.has(p.id))
    .map((p) => {
      const n = structuredClone(p);
      if (n.folder && !all.has(n.folder)) delete n.folder;
      if (isFolder(p)) {
        // the ports its unplugged cords were in stay on it
        const shown = facesOf(from, p.id),
          sides = ['in', 'out'].map((s) => [s, shown[s].filter((f) => f.shown)]);
        if (sides.some(([, list]) => list.some((f) => f.crossing)))
          n.faces = sides.flatMap(([s, list]) => list.map((f) => faceKey(s, f)));
      }
      return n;
    });
  const cables = from.cables.filter((c) => all.has(first(c.from)) && all.has(first(c.to))).map((c) => ({ ...c }));
  if (to.cables.length + cables.length > cordsOf({ most }))
    return { problem: `That board holds ${cordsOf({ most })} cords, and hasn’t room for ${cables.length} more.` };
  // Arranged as they were: in the corner of an empty board, or else under what's there.
  const box = boxOf({ panes: mine, cables }),
    there = to.panes.length ? boxOf(to) : null,
    snap = (v) => Math.round(v / GRID) * GRID;
  const dx = snap((there ? there.x : 48) - box.x),
    dy = snap((there ? there.y + there.h + 3 * GRID : 96) - box.y);
  for (const p of mine) {
    p.x += dx;
    p.y += dy;
  }
  const left = structuredClone(from),
    next = structuredClone(to),
    gone = new Set(cut);
  Object.assign(left, {
    panes: left.panes.filter((p) => !all.has(p.id)),
    deck: left.deck.filter((id) => !all.has(id)),
    cables: from.cables.filter((c) => !gone.has(c) && !all.has(first(c.from))).map((c) => ({ ...c })),
  });
  Object.assign(next, {
    panes: [...next.panes, ...mine],
    deck: [...next.deck, ...from.deck.filter((id) => all.has(id))],
    cables: [...next.cables, ...cables],
  });
  if (!there) next.camera = { x: 0, y: 0, scale: 1 };
  for (const l of [left, next]) {
    dropControls(l);
    tidy(l);
  }
  return {
    from: left,
    to: next,
    cards: [...all],
    tops: mine.filter((p) => !p.folder).map((p) => p.id),
    cut: cut.length,
  };
}
