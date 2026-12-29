// Moving cards, and changing their size, with the arrow keys: for whoever can't drag, and for the last few steps after a drag.
//
// The keys work once a card's title bar has them, by Tab or by a press, or while cards are chosen. In a card, a field or an app they keep their own meaning.
import { say } from '../shared/speak.js';
import { insideOf, isFolder } from './folder.js';
import { wayOf } from './nest.js';
import { GRID } from './space.js';

const WAYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] },
  QUIET = 450; // ms without a key: then it's saved, as one step to undo

/** What was done, for someone who can't see it. dx, dy: in steps of the board's dots. */
export function wentTo(name, dx, dy) {
  const parts = [
    dx && `${Math.abs(dx)} ${dx > 0 ? 'right' : 'left'}`,
    dy && `${Math.abs(dy)} ${dy > 0 ? 'down' : 'up'}`,
  ];
  return parts.some(Boolean) ? `${name} moved ${parts.filter(Boolean).join(', ')}` : `${name} is back where it was`;
}
/** A line in a card's menu that says so, where there are keys to press. */
export const arrowsHint = (ids) =>
  matchMedia('(hover: hover) and (min-width: 761px)').matches
    ? [
        'sep',
        { label: ids.length > 1 ? 'The arrow keys move them' : 'Arrow keys move it, with Shift its size', hint: true },
      ]
    : [];
/** The cards the arrows are for: the chosen ones, or the one whose bar has the keys. */
export function nudged(target, body, chosen) {
  if (target !== body && !target.closest?.('.pane-bar, .picked')) return [];
  const on = target.closest?.('.pane-bar')?.closest('.pane')?.dataset.id;
  return on && !chosen.includes(on) ? [on] : chosen;
}

/** holds: the drags under way. */
export function makeNudging(desk, holds) {
  const { S, MIN_H, PHONE, board, touch, ui, paneById, paneEls, fixed, held, narrowest, place, nameOnFor } = desk;
  let now = null, // { b, ids, size, was: id → its place, timer }: the keys pressed so far
    timer = 0;

  /** All that goes along: what's in a stack moves with it. */
  const along = (l, ids) => [
    ...new Set(
      ids
        .map(paneById)
        .filter((p) => p && !ids.some((id) => id !== p.id && insideOf(l, id).includes(p)))
        .flatMap((p) => [p, ...(isFolder(p) ? insideOf(l, p.id).filter((q) => wayOf(q.id) === wayOf(p.id)) : [])]),
    ),
  ];
  function end() {
    clearTimeout(timer);
    if (!now) return;
    const { b, ids, size, was } = now,
      p = b.layout.panes.find((x) => x.id === ids[0]) || paneById(ids[0]);
    now = null;
    if (!p) return;
    const w = was.get(p.id),
      name = ids.length > 1 ? `${ids.length} cards` : nameOnFor(p.id);
    if (size) {
      if (p.w === w.w && p.h === w.h) return;
      delete p.fits;
      desk.makeWay(p.id, { was: w.room, did: 'resized' });
      say(`${name} is ${Math.round(p.w)} wide, ${Math.round(p.h)} high`);
    } else say(wentTo(name, Math.round((p.x - w.x) / GRID), Math.round((p.y - w.y) / GRID)));
    desk.settleFrames();
    touch(b);
    desk.flowSoon();
  }
  /** A key on the board. Answers whether it was for the cards. Shift changes the size. */
  function key(e) {
    const way = WAYS[e.key];
    if (!way || PHONE.matches || S.focused || S.deckOpen || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented)
      return false;
    if (e.target.getAttribute?.('aria-keyshortcuts')?.includes(e.key) || holds.size || desk.far.on()) return false;
    const ids = nudged(e.target, document.body, desk.toClose());
    if (!ids.length || ids.some((id) => fixed(id))) return false;
    e.preventDefault();
    if (held(ids[0])) return true;
    const b = board(),
      size = e.shiftKey;
    if (size && ids.length > 1) {
      if (!e.repeat) desk.flash('Choose one card to change its size');
      return true;
    }
    if (now && (now.b !== b || now.size !== size || now.ids.join() !== ids.join())) end();
    const all = size ? [paneById(ids[0])] : along(b.layout, ids);
    now ||= {
      b,
      ids,
      size,
      was: new Map(all.map((p) => [p.id, { x: p.x, y: p.y, w: p.w, h: p.h, room: size && desk.roomNow(p.id) }])),
    };
    for (const p of all) {
      if (size) {
        if (p.collapsed) return true; // it's as small as it gets, and keeps its size for when it opens
        p.w = Math.max(narrowest(p), p.w + way[0] * GRID);
        p.h = Math.max(MIN_H, p.h + way[1] * GRID);
      } else {
        p.x += way[0] * GRID;
        p.y += way[1] * GRID;
      }
      const node = paneEls.get(p.id);
      if (node) place(node, p);
    }
    if (ui.tidied) ui.tidied.hidden = true;
    desk.placeFrames();
    desk.drawCordsSoon();
    clearTimeout(timer);
    timer = setTimeout(end, QUIET);
    return true;
  }
  addEventListener('pagehide', end);
  addEventListener('pointerdown', end, true); // a drag begins from what's saved
  return { key, end };
}
