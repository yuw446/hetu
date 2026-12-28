// The front of a stack: what shows of its cards while they're closed into one. No page in here, only the rules, so tests can run them.
//
// It's kept on the stack's pane as front, rows from top to bottom: [{ h?, pieces: [{ card, w?, … }] }], with 1 to 3 pieces side by side. A piece is
//   { card }                               the whole card, as it is on the board;
//   { card, sheet }                        the same, with another card of the stack, a custom one, lying over it as a see-through sheet (sheets.js);
//   { card, show: 'look' }                 only what it shows, without its buttons and its prompt;
//   { card, control, type, name? }         one control of it: a slider ('number'), a button ('trigger') or a text field ('text').
// h and w are sizes they gave, in the board's units; what has none shares the room that's left. A control is named as on the card's side
// (CONTROL in patch.js), or by its inlet when it has one on top (tune, cutoff, level). names: [{ face, name }], what its sockets are called, by faceKey.
import { placesAt } from '../cards/places-rules.js';
import { CONTROL, lineOf } from '../cords/patch.js';

export const MAX_ROWS = 8,
  MAX_BESIDE = 3,
  MAX_NAME = 40,
  MAX_NAMES = 40;
export const LEAST_W = 96,
  LEAST_H = 44;
const CARD = /^[a-z0-9][a-z0-9-]{0,39}(\.[a-z0-9][a-z0-9-]{0,39}){0,8}$/,
  OWN = new Set(['tune', 'cutoff', 'level']),
  TYPES = new Set(['number', 'trigger', 'text']);
const FACE =
  /^(in|out) [a-z0-9][a-z0-9-]{0,39}(\.[a-z0-9][a-z0-9-]{0,39}){0,8} (?:[a-z][a-z0-9_]{0,19}|key-in|key-out|at-[a-z0-9_]{1,19})$/;
const nameOf = (text) => (typeof text === 'string' ? lineOf(text) : ''),
  size = (n, least) => (Number.isFinite(n) ? Math.round(Math.max(least, Math.min(4000, n))) : undefined);

/** What a piece is: its card, and which control of it. A card is on a front once, and so is each control. */
export const pieceKey = (x) => `${x.card} ${x.control || ''}`.trim();
/** A stored or sent front, made safe: rows, or null when there's nothing in it. */
export function safeFront(front) {
  const rows = [],
    seen = new Set();
  for (const r of Array.isArray(front) ? front.slice(0, MAX_ROWS) : []) {
    const pieces = [];
    for (const x of Array.isArray(r?.pieces) ? r.pieces : []) {
      if (pieces.length >= MAX_BESIDE || !CARD.test(String(x?.card ?? ''))) continue;
      const control = x.control === undefined ? '' : String(x.control);
      if (control && !((CONTROL.test(control) || OWN.has(control)) && TYPES.has(x.type))) continue;
      const w = size(x.w, LEAST_W),
        name = control && x.type !== 'trigger' ? nameOf(x.name) : ''; // a button keeps its own words
      const one = {
        card: String(x.card),
        ...(control ? { control, type: x.type, ...(name ? { name } : {}) } : x.show === 'look' ? { show: 'look' } : {}),
        ...(w ? { w } : {}),
      };
      if (!seen.has(pieceKey(one))) {
        seen.add(pieceKey(one));
        if (!control && one.show !== 'look' && CARD.test(String(x.sheet ?? '')) && !seen.has(String(x.sheet)))
          seen.add((one.sheet = String(x.sheet)));
        pieces.push(one);
      }
    }
    const h = size(r?.h, LEAST_H);
    if (pieces.length) rows.push({ ...(h ? { h } : {}), pieces });
  }
  return rows.length ? rows : null;
}
/** The names of a stack's sockets, made safe. */
export function safeNames(names) {
  const out = [];
  for (const x of Array.isArray(names) ? names : []) {
    const name = nameOf(x?.name);
    if (out.length < MAX_NAMES && name && FACE.test(String(x.face)) && !out.some((o) => o.face === x.face))
      out.push({ face: String(x.face), name });
  }
  return out;
}

/** What in a stack names other cards, with each name changed by key(). One that key() has no answer for is left out. */
export function repointed(p, key) {
  const face = (f) => {
      const [side, card, port] = f.split(' '),
        to = key(card);
      return to ? `${side} ${to} ${port}` : null;
    },
    out = {};
  Object.assign(out, placesAt(p, key));
  if (p.view) {
    const to = p.view === 'none' ? 'none' : key(p.view);
    if (to) out.view = to;
  }
  if (p.around) {
    const to = key(p.around);
    if (to) out.around = to;
  }
  if (p.faces) out.faces = p.faces.map(face).filter(Boolean);
  if (p.front) {
    const rows = p.front
      .map((r) => ({
        ...r,
        pieces: r.pieces
          .map(({ sheet, ...x }) => {
            const over = sheet && key(sheet);
            return { ...x, card: key(x.card), ...(over ? { sheet: over } : {}) };
          })
          .filter((x) => x.card),
      }))
      .filter((r) => r.pieces.length);
    if (rows.length) out.front = rows;
  }
  if (p.names) {
    const names = p.names.map((x) => ({ ...x, face: face(x.face) })).filter((x) => x.face);
    if (names.length) out.names = names;
  }
  return out;
}
/** Those fields, to take a pane without them. */
export const POINTS = ['view', 'faces', 'front', 'names', 'around'];

/** What the fronts on a board say of one card, whose changes a sensitive card asks about: each piece of it, and the names of its sockets. */
export function saidOf(panes, id) {
  const its = (card) => card.split('.').includes(id),
    out = [];
  for (const f of panes) {
    for (const r of f.front || [])
      for (const { w, ...x } of r.pieces)
        if (its(x.card) || (x.sheet && its(x.sheet))) out.push(JSON.stringify([f.id, x]));
    for (const x of f.names || []) if (its(x.face.split(' ')[1])) out.push(JSON.stringify([f.id, x]));
  }
  return out;
}

const TALL = { number: 56, trigger: 52, text: 96 },
  dials = (r) => r.pieces.every((x) => x.control);
/** Share out a length: what has a size keeps it, the rest divide what's left, and when it's too much, all give way alike. */
function shared(sizes, all, least) {
  const fixed = sizes.reduce((n, s) => n + (s || 0), 0),
    free = sizes.filter((s) => !s).length,
    each = free ? Math.max(least, (all - fixed) / free) : 0;
  const got = sizes.map((s) => s || each),
    sum = got.reduce((a, b) => a + b, 0);
  return free && sum <= all + 0.01 ? got : got.map((s) => (s * all) / sum);
}
/** Where each piece of these rows is in a box W by H: [{ ...piece, row, at, x, y, w, h, lineTop, lineLeft }]. at: its place in its row.
 *  The lines are those that part it from what's before it: controls beside or under each other have none between them. */
export function boxesOf(rows, W, H) {
  const own = rows.map((r) => r.h || (dials(r) ? Math.max(...r.pieces.map((x) => TALL[x.type])) : 0)),
    high = shared(own, H, LEAST_H);
  let y = 0;
  return rows.flatMap((r, row) => {
    const wide = shared(
        r.pieces.map((x) => x.w),
        W,
        LEAST_W,
      ),
      top = y;
    let x = 0;
    y += high[row];
    return r.pieces.map((q, at) => {
      const box = {
        ...q,
        row,
        at,
        x,
        y: top,
        w: wide[at],
        h: high[row],
        lineTop: row > 0 && !(dials(r) && dials(rows[row - 1])),
        lineLeft: at > 0 && !(q.control && r.pieces[at - 1].control),
      };
      x += wide[at];
      return box;
    });
  });
}

/** The boxes with the sheets among them, each right after the card it lies over and in the same place. over: that card. Only a custom card lies so, on
 *  another one, and never the card that goes round the others (round). */
export const withSheets = (layout, boxes, round) =>
  boxes.flatMap(({ sheet, ...b }) => {
    const made = (id) => id !== round && layout.panes.find((p) => p.id === id)?.app === 'made';
    return sheet && made(b.card) && made(sheet)
      ? [b, { ...b, card: sheet, over: b.card, lineTop: false, lineLeft: false }]
      : [b];
  });

// ---------- changing one, for the page that does (front.js). Each answers new rows. ----------
const copy = (rows) => rows.map((r) => ({ ...r, pieces: r.pieces.map((x) => ({ ...x })) }));
const left = (rows) => rows.filter((r) => r.pieces.length);
/** Put a piece in: a control beside its card's other controls when there's room there, and anything else in a row of its own at the bottom. */
export function withPiece(rows, piece) {
  const next = copy(rows);
  if (next.some((r) => r.pieces.some((x) => pieceKey(x) === pieceKey(piece) || x.sheet === pieceKey(piece))))
    return next;
  const near =
    piece.control &&
    next.findLast(
      (r) =>
        r.pieces.length < MAX_BESIDE &&
        r.pieces.every((x) => x.control && x.type === piece.type && x.card === piece.card),
    );
  if (near) {
    near.pieces.push(piece);
    return next;
  }
  if (next.length < MAX_ROWS) next.push({ pieces: [piece] });
  else {
    const room = next.findLast((r) => r.pieces.length < MAX_BESIDE);
    if (room) room.pieces.push(piece);
  }
  return next;
}
/** Take a piece or a sheet off. A sheet whose card goes gets that card's place. */
export const withoutPiece = (rows, key) =>
  left(
    copy(rows).map((r) => ({
      ...r,
      pieces: r.pieces.flatMap(({ sheet, ...x }) =>
        pieceKey(x) === key
          ? sheet
            ? [{ card: sheet, ...(x.w ? { w: x.w } : {}) }]
            : []
          : [{ ...x, ...(sheet && sheet !== key ? { sheet } : {}) }],
      ),
    })),
  );
/** Lay a card over another that's there whole, as its sheet, or null: give it a place of its own again. */
export function laidOver(rows, card, under) {
  const at = (all) => all.flatMap((r) => r.pieces).find((x) => pieceKey(x) === under);
  if (!under) return withPiece(withoutPiece(rows, card), { card });
  if (card === under || !at(rows) || (at(rows).sheet && at(rows).sheet !== card)) return rows;
  return pieceWith(withoutPiece(rows, card), under, { sheet: card, show: undefined });
}
/** A page from before v70 doesn't know sheets, and would take them off: they stay on the cards they lay on, unless it put them elsewhere. */
export function keepSheets(sent, stored) {
  const had = new Map(
    (stored?.panes || []).filter((p) => p.front).map((p) => [p.id, p.front.flatMap((r) => r.pieces)]),
  );
  if (!Array.isArray(sent?.panes) || ![...had.values()].some((all) => all.some((x) => x.sheet))) return sent;
  const panes = sent.panes.map((p) => {
    const was = had.get(p?.id)?.filter((x) => x.sheet);
    if (!was?.length || !Array.isArray(p.front)) return p;
    const shown = new Set(p.front.flatMap((r) => (r?.pieces || []).map((x) => x?.card)));
    return {
      ...p,
      front: p.front.map((r) => ({
        ...r,
        pieces: (r?.pieces || []).map((x) => {
          const its = !x?.control && was.find((y) => y.card === x?.card && !shown.has(y.sheet));
          return its ? { ...x, sheet: its.sheet } : x;
        }),
      })),
    };
  });
  return { ...sent, panes };
}
/** Change a piece: { name }, { show } or { w }, undefined for none. */
export const pieceWith = (rows, key, change) =>
  copy(rows).map((r) => ({
    ...r,
    pieces: r.pieces.map((x) => {
      if (pieceKey(x) !== key) return x;
      const y = { ...x, ...change };
      for (const k of Object.keys(change)) if (change[k] === undefined) delete y[k];
      return y;
    }),
  }));
/** Move a piece: into a row, before the piece at a place (row, at), or into a new row above this one (at: null). */
export function movedPiece(rows, key, row, at = null) {
  const next = copy(rows),
    from = next.findIndex((r) => r.pieces.some((x) => pieceKey(x) === key));
  if (from < 0) return next;
  const was = next[from].pieces.findIndex((x) => pieceKey(x) === key),
    piece = next[from].pieces[was];
  if (at !== null) {
    if (!next[row] || (row !== from && next[row].pieces.length >= MAX_BESIDE)) return next;
    next[from].pieces.splice(was, 1);
    if (row !== from) delete piece.w;
    next[row].pieces.splice(row === from && was < at ? at - 1 : at, 0, piece);
    return left(next);
  }
  if (next[from].pieces.length > 1 && next.length >= MAX_ROWS) return next;
  const alone = next[from].pieces.length === 1,
    h = alone ? next[from].h : undefined;
  next[from].pieces.splice(was, 1);
  delete piece.w;
  next.splice(row, 0, { ...(h ? { h } : {}), pieces: [piece] });
  return left(next);
}

export const MOST_SPOTS = 24; // that a card over another can have
/** A card's page said something about lying over another, which could be anything: kept with the card, by what it is. */
export function tellSheet(v, m) {
  const s = (v.sheet ||= {});
  if (m.able === true) s.able = true;
  if (Array.isArray(m.spots)) s.spots = m.spots.slice(0, MOST_SPOTS);
  if ('look' in m) s.look = Array.isArray(m.look) ? m.look.slice(0, 4) : null;
  if (Number.isInteger(m.fingers)) s.fingers = m.fingers;
  return true;
}
