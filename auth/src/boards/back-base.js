// What a computer's changes began from (back.js). Hetu keeps that itself: each copy it gave out, and how the board was there with the changes that were brought in
// last. A set only says which of these it began from. So it can't call something on Hetu unchanged that isn't, and have it replaced unseen.
import crypto from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { copiedOn, LOOKS } from './locks.js';
import { EMPTY, alike, contentFrom, plainLayout } from './content.js';

export const MAX_WHOLE = 4 << 20; // of a set, and of all it began from together: joining takes many times that, and the server has 256 MB
const KEPT = 4; // copies of a board for a computer, besides those that a set began from
export const pack = (x) => gzipSync(JSON.stringify(x));
export const unpacked = (doc) => JSON.parse(gunzipSync(doc, { maxOutputLength: MAX_WHOLE }));
/** The same, or null for more than `room` bytes: { is, size }. */
export function within(doc, room) {
  try {
    const text = gunzipSync(doc, { maxOutputLength: Math.max(1, room) });
    return { is: JSON.parse(text), size: text.length };
  } catch (e) {
    if (e.code === 'ERR_BUFFER_TOO_LARGE') return null;
    throw e;
  }
}

/** A copy (kept.js), as far as changes to it are told by it: { boards: { id: { name, layout } }, cards: { id: content }, codes: { card: the version of its code } }. */
function stateOf(copy) {
  const boards = {},
    cards = {},
    codes = {},
    by = new Map(), // the rows of each card, so that a long table is gone through once
    versions = new Map(copy.tables.desk_made.map((m) => [m.id, m.version]));
  for (const t of ['desk_ai', 'desk_patches', 'desk_made_cards', 'desk_records', 'desk_record_rows'])
    for (const r of copy.tables[t] || []) {
      if (!by.has(r.card)) by.set(r.card, {});
      (by.get(r.card)[t] ||= []).push(r);
    }
  for (const b of copy.boards) {
    boards[b.id] = { name: b.name, layout: plainLayout(b.layout) };
    for (const p of b.layout.panes) {
      cards[p.id] = contentFrom(by.get(p.id) || {}, p.id);
      if (p.made) codes[p.id] = versions.get(p.made) || 0;
    }
  }
  return { boards, cards, codes };
}

export function makeBases({ db, now = Date.now }) {
  // sum: of the copy as it was sent, which that computer knows too. doc: stateOf, packed.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_given_copies (email TEXT NOT NULL, computer TEXT NOT NULL, board TEXT NOT NULL, sum TEXT NOT NULL, at INTEGER NOT NULL, doc BLOB NOT NULL,
      PRIMARY KEY (email, computer, board, sum))`);
  const q = {
    put: db.prepare(`INSERT INTO desk_given_copies (email, computer, board, sum, at, doc) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (email, computer, board, sum) DO UPDATE SET at = excluded.at`),
    all: db.prepare(
      'SELECT sum FROM desk_given_copies WHERE email = ? AND computer = ? AND board = ? ORDER BY at DESC, rowid DESC',
    ),
    get: db.prepare('SELECT doc FROM desk_given_copies WHERE email = ? AND computer = ? AND sum = ?'),
    drop: db.prepare('DELETE FROM desk_given_copies WHERE email = ? AND computer = ? AND board = ? AND sum = ?'),
    forget: db.prepare('DELETE FROM desk_given_copies WHERE email = ? AND computer = ? AND (?3 IS NULL OR board = ?3)'),
  };
  /** A copy went out. text: as it was sent. pinned: the sums that a set of this computer began from. */
  function gave(e, computer, board, text, copy, pinned) {
    const state = JSON.stringify(stateOf(copy));
    if (Buffer.byteLength(state) <= MAX_WHOLE)
      // a larger one couldn't be opened again (begin)
      q.put.run(e, computer, board, crypto.hash('sha256', text), now(), gzipSync(state));
    for (const { sum } of q.all.all(e, computer, board).slice(KEPT))
      if (!pinned.has(sum)) q.drop.run(e, computer, board, sum);
  }
  const forget = (e, computer, board = null) => q.forget.run(e, computer, board);

  /** A set with what it began from beside it. last: { sum, froms, state } of the one brought in last, or null. room: how many bytes its beginnings may have; one that's over counts as not known. here(board): that board as it is, or null. of(card): what a card holds here.
   *  Answers { boards: [{ id, was, now }], cards: { id: { was, now, code } }, state: how all of it is there, by which the next set is told }. */
  function begin(e, computer, set, last, room, here, of) {
    const states = new Map();
    const from = (sum) => {
      if (!states.has(sum)) {
        const doc = last?.sum === sum ? null : q.get.get(e, computer, sum)?.doc,
          got = doc && within(doc, room);
        if (got) room -= got.size;
        states.set(sum, last?.sum === sum ? last.state : got ? got.is : null);
      }
      return states.get(sum);
    };
    const boards = [],
      cards = {},
      state = { boards: {}, cards: {}, codes: {}, partly: false },
      sent = new Map(set.boards.map((b) => [b.id, b]));
    for (const [id, sum] of Object.entries(set.froms)) {
      const s = from(sum),
        first = s?.boards[id],
        its = sent.get(id);
      if (!first) {
        state.partly = true;
        if (!its) continue;
        // Hetu doesn't have what this began from any more. Then whatever is different counts as changed on both sides.
        const x = here(id);
        state.boards[id] = { name: its.name, layout: its.layout };
        boards.push({ id, was: x ? unknown(its, x) : its, now: its });
        for (const p of its.layout.panes) {
          const n = set.cards[p?.id];
          if (!n) continue;
          state.cards[p.id] = n;
          const was = unknownContent(n, of(p.id));
          if (!alike(was, n)) cards[p.id] = { was, now: n, code: -1 };
        }
        continue;
      }
      const is = its ? { name: its.name, layout: its.layout } : first,
        again = last && last.froms[id] === sum && last.state.boards[id], // sent before it heard that the last one was brought in
        was = again || first;
      state.boards[id] = is;
      if (!alike(was, is)) boards.push({ id, was, now: is });
      for (const card of new Set([first, was, is].flatMap((b) => b.layout.panes.map((p) => String(p?.id))))) {
        const had = s.cards[card],
          n = set.cards[card] || had || EMPTY,
          w =
            (again && last.state.cards[card]) ||
            had ||
            (s.partly && set.cards[card] ? unknownContent(n, of(card)) : EMPTY),
          code = s.codes[card] ?? 0;
        state.cards[card] = n;
        state.codes[card] = code;
        if (!alike(w, n)) cards[card] = { was: w, now: n, code };
      }
    }
    // What was changed on a board whose cards lie as they did.
    for (const id of Object.keys(state.boards))
      if (!boards.some((b) => b.id === id) && state.boards[id].layout.panes.some((p) => cards[p.id]))
        boards.push({ id, was: state.boards[id], now: state.boards[id] });
    return { boards, cards, state };
  }
  return { gave, forget, begin };
}

/** Something neither side has, so that a difference reads as a change on both. */
const NEITHER = '\u0001';
const either = (n, h) => (alike(n, h) ? n : NEITHER);
function unknown(now, here) {
  const H = plainLayout(here.layout),
    at = new Map(H.panes.map((p) => [p.id, p])),
    M = plainLayout(now.layout);
  return {
    name: either(now.name, here.name),
    layout: {
      ...M,
      panes: M.panes.flatMap((p) => {
        const h = at.get(p.id);
        if (!h) return [];
        return [
          Object.fromEntries(
            [...new Set([...Object.keys(p), ...Object.keys(h)])]
              .map((k) => [k, LOOKS.has(k) || copiedOn(p.app, k) || k === 'controls' ? p[k] : either(p[k], h[k])])
              .filter(([, v]) => v !== undefined),
          ),
        ];
      }),
      cables: M.cables.filter((c) => H.cables.some((x) => alike(x, c))),
      deck: M.deck.filter((id) => at.has(id)),
    },
  };
}
function unknownContent(n, h) {
  const out = { table: null };
  for (const k of ['ask', 'patch', 'state']) out[k] = either(n[k], h[k]);
  if (n.table && h.table)
    out.table = {
      newest: n.table.newest,
      columns: n.table.columns
        .filter((c) => h.table.columns.some((x) => x.id === c.id))
        .map((c) => ({ ...c, name: either(c.name, h.table.columns.find((x) => x.id === c.id).name) })),
      rows: Object.fromEntries(
        Object.entries(n.table.rows)
          .filter(([id]) => h.table.rows[id])
          .map(([id, r]) => [
            id,
            Object.fromEntries(Object.keys(r).map((c) => [c, either(r[c], h.table.rows[id][c])])),
          ]),
      ),
    };
  return out;
}
