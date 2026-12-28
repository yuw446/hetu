// A set of changes as a computer hands it in (back.js), read as something a stranger could have written: only what is known here goes on, in the sizes it has here.
import { ID, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { EMPTY } from './content.js';

export const FORMAT = 1;
const MOST = { boards: 60, cards: 2000, runs: 1000, rows: 20_000, columns: 200, flows: 5000 },
  LONG = { ask: 4000, patch: 2_000_000, state: 2_000_000, value: 20_000, run: 400_000 };
const SUM = /^[a-f0-9]{64}$/,
  DEEP = 60,
  PARTS = 400_000;
/** Whether text is JSON of a size that can be gone through: neither too deep nor of too many parts. Told before anything reads it. text: a string or a Buffer. */
export function shallow(text) {
  const b = typeof text === 'string' ? Buffer.from(text) : text;
  let deep = 0,
    parts = 0,
    inside = false;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (inside) {
      if (c === 92) i++;
      else if (c === 34) inside = false;
    } else if (c === 34) inside = true;
    else if (c === 91 || c === 123) {
      if (++deep > DEEP) return false;
      parts++;
    } else if (c === 93 || c === 125) deep--;
    else if (c === 44 && ++parts > PARTS) return false;
  }
  return true;
}
const text = (x, most) => typeof x === 'string' && x.length <= most,
  whole = (x) => Number.isSafeInteger(x) && x >= 0,
  plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x),
  json = (x) => {
    try {
      if (!shallow(x)) return false;
      JSON.parse(x);
      return true;
    } catch {
      return false;
    }
  };

function tableOf(t) {
  if (t === null) return null;
  if (!plain(t) || !Array.isArray(t.columns) || t.columns.length > MOST.columns || !plain(t.rows)) return undefined;
  const columns = t.columns.map((c) =>
      text(c?.id, 60) && text(c.name, 200) && text(c.kind, 20) ? { id: c.id, name: c.name, kind: c.kind } : null,
    ),
    rows = Object.entries(t.rows);
  if (columns.includes(null) || rows.length > MOST.rows) return undefined;
  const good = rows.every(
    ([id, r]) =>
      id.length <= 80 &&
      id !== '__proto__' &&
      plain(r) &&
      Object.values(r).every((v) => ['boolean', 'number'].includes(typeof v) || text(v, LONG.value)),
  );
  return good ? { columns, newest: t.newest === true, rows: Object.fromEntries(rows) } : undefined;
}
function contentOf(c) {
  if (c === null) return EMPTY;
  if (!plain(c) || !text(c.ask, LONG.ask) || !text(c.patch, LONG.patch) || !text(c.state, LONG.state)) return null;
  const table = tableOf(c.table ?? null);
  return table === undefined || !json(c.state) || (c.patch && !json(c.patch))
    ? null
    : { ask: c.ask, patch: c.patch, state: c.state, table };
}
const boardOf = (b) =>
  plain(b) &&
  ID.test(String(b.id)) &&
  text(b.name, 60) &&
  plain(b.layout) &&
  Array.isArray(b.layout.panes) &&
  Array.isArray(b.layout.cables)
    ? { id: b.id, name: b.name, layout: b.layout }
    : null;
/** top: when the set came. A computer's clock may be wrong, and a run from later than that would stand before all others for good. */
function runOf(r, top) {
  const good =
    plain(r) &&
    ID.test(String(r.card)) &&
    whole(r.at) &&
    whole(r.ended) &&
    text(r.why, 40) &&
    ['ask', 'came_in', 'answer', 'problem', 'said'].every((k) => text(r[k], LONG.run)) &&
    text(r.who, 200) &&
    json(r.came_in) &&
    ['tokens_in', 'tokens_out'].every((k) => r[k] === null || whole(r[k]));
  if (!good) return null;
  const { card, why, ask, came_in, answer, problem, said, who, tokens_in, tokens_out } = r;
  const at = Math.min(r.at, top),
    ended = Math.min(Math.max(r.ended, at), top);
  return { card, at, ended, why, ask, came_in, answer, problem, said, who, tokens_in, tokens_out };
}

/** The set, or { problem }. board: the kept one it has to be of. at: when it came. */
export function readBack(d, board, at) {
  const no = { problem: 'That can’t be read as changes to a board.' };
  if (!plain(d) || d.format !== FORMAT) return no;
  if (!whole(d.desk) || d.desk > LAYOUT_VERSION) return { problem: 'That comes from a newer Hetu than this one.' };
  if (d.board !== board || !plain(d.froms)) return no;
  const froms = Object.entries(d.froms);
  if (froms.length > MOST.boards || !froms.every(([id, sum]) => ID.test(id) && SUM.test(String(sum)))) return no;
  if (!Array.isArray(d.boards) || d.boards.length > MOST.boards || !plain(d.cards)) return no;
  if (!Array.isArray(d.runs) || d.runs.length > MOST.runs) return no;
  const id = (x) => typeof x === 'string' && ID.test(x);
  if (
    !Array.isArray(d.flows) ||
    d.flows.length > MOST.flows ||
    !d.flows.every((x) => Array.isArray(x) && x.length === 2 && x.every(id))
  )
    return no;
  if (!Array.isArray(d.held) || d.held.length > MOST.cards || !d.held.every(id)) return no;
  const boards = d.boards.map(boardOf);
  if (
    boards.some((b) => !b || !Object.hasOwn(d.froms, b.id)) ||
    new Set(boards.map((b) => b.id)).size !== boards.length
  )
    return no;
  const cards = {},
    all = Object.entries(d.cards);
  if (all.length > MOST.cards) return no;
  for (const [id, c] of all) {
    const now = contentOf(c);
    if (!ID.test(id) || !now) return no;
    cards[id] = now;
  }
  const runs = d.runs.map((r) => runOf(r, at));
  if (runs.includes(null)) return no;
  return { desk: d.desk, board, froms: Object.fromEntries(froms), boards, cards, runs, flows: d.flows, held: d.held };
}
