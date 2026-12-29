// What a Records card holds, for the page (records.js) and the server (src/cards/records.js): rows, each with a value for the
// card's columns. No page in here, only the rules, so both sides and the tests run the same ones.
//
// A column is { id, name, kind }: kind 'text', or 'tick' for yes or no. Its id never changes, so a page that still knows it by
// an older name writes to the right one. A row is { id, n, vals }: n is its place, vals is by column id.

export const MAX_ROWS = 1000,
  MAX_COLUMNS = 12,
  MAX_VALUE = 2000,
  MAX_NAME = 40;
export const MAX_ALL = 180_000; // characters a card holds, so that a cord (MAX_TEXT in patch.js) always carries all of it
export const MAX_LOG = 200; // changes in one text on a cord, or in one request
export const MOST_BYTES = 60_000; // one request: nginx and the server let 64 KB through
export const ROW_ID = /^[a-z0-9][a-z0-9-]{0,39}$/,
  COLUMN_ID = /^f-[a-z0-9]{1,30}$/;
/** What a new card starts with. */
export const FIRST = [{ id: 'f-name', name: 'Name', kind: 'text' }];

const utf8 = new TextEncoder();
/** How much of a request a change takes. Counted in bytes: a Chinese character is three of them. */
export const bytesOf = (change) => utf8.encode(JSON.stringify(change)).length + 1;
/** Whether this names a row. Only text does: a list with one name in it looks like one to a pattern. */
export const isRow = (id) => typeof id === 'string' && ROW_ID.test(id);

/** A value as its column keeps it, or null when it can't be one. A line break becomes a space: a value is one line. */
export function clean(value, kind) {
  if (kind === 'tick') return value === true || value === 'true';
  if (!['string', 'number', 'boolean'].includes(typeof value)) return value === null || value === undefined ? '' : null;
  const text = String(value)
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .trim();
  return text.length > MAX_VALUE ? null : text;
}
/** A column's name, or '' when it can't be one: "id" is each row's own. */
export function cleanName(name) {
  const text = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  return text.length > MAX_NAME || text.toLowerCase() === 'id' ? '' : text;
}
export const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
/** A table of text as a card's first columns and rows: { columns, vals: each row's values by column }. had: the columns it has, which get the first names. A name that can't be one, or is there twice, gets a number. */
export function startOf({ head, rows }, had, newId) {
  const names = [];
  for (const [i, text] of head.entries()) {
    const base = cleanName(text.slice(0, MAX_NAME - 3)) || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; names.some((x) => sameName(x, name)); n++) name = `${base} ${n}`;
    names.push(name);
  }
  const columns = names.map((name, i) => ({ id: had[i]?.id ?? newId(), name, kind: 'text' }));
  return {
    columns,
    vals: rows.map((r) =>
      Object.fromEntries(columns.map((c, i) => [c.id, clean((r[i] ?? '').slice(0, MAX_VALUE), 'text')])),
    ),
  };
}
export const valueOf = (row, column) =>
  Object.hasOwn(row.vals, column.id) ? row.vals[column.id] : clean(undefined, column.kind);

/** The rows as they go along a cord: a list of { id, <column's name>: its value }. */
export const asJson = (columns, rows) =>
  JSON.stringify(rows.map((r) => Object.fromEntries([['id', r.id], ...columns.map((c) => [c.name, valueOf(r, c)])])));
/** The rows as a Markdown table, for a note or a Semantic card. '' when there are none. */
export function asTable(columns, rows) {
  if (!rows.length) return '';
  const cell = (v) => (v === true ? '✓' : v === false ? '' : v.replace(/[\\|]/g, '\\$&')),
    line = (cells) => `| ${cells.join(' | ')} |`;
  return [
    line(columns.map((c) => cell(c.name))),
    line(columns.map(() => '---')),
    ...rows.map((r) => line(columns.map((c) => cell(valueOf(r, c))))),
  ].join('\n');
}

/**
 * The changes in a text from a cord: { "log": [{ "n": "a1", "put": { "id": "rice", "Name": "Rice" } }, { "n": "a2", "drop": "rice" }] }.
 * n is a name the sender gives a change and never uses again. A cord carries its latest text, sometimes twice, so a sender
 * keeps its last changes in the log, and each is made once. Answers { log }, or { problem }.
 */
export function logOf(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    doc = null;
  }
  if (!Array.isArray(doc?.log)) return { problem: 'What comes in isn’t a list of changes, so nothing was kept.' };
  if (doc.log.length > MAX_LOG) return { problem: `${MAX_LOG} changes at once is the most.` };
  const log = doc.log.map((c) =>
    typeof c?.put?.id === 'number'
      ? { ...c, put: { ...c.put, id: String(c.put.id) } }
      : typeof c?.drop === 'number'
        ? { ...c, drop: String(c.drop) }
        : c,
  );
  for (const c of log) {
    if (typeof c?.n !== 'string' || !c.n || c.n.length > 80)
      return { problem: 'A change that came in has no “n”, the name that tells it from the others.' };
    if (
      typeof c.drop === 'string'
        ? !isRow(c.drop)
        : !c.put || typeof c.put !== 'object' || Array.isArray(c.put) || (c.put.id !== undefined && !isRow(c.put.id))
    )
      return { problem: 'A change that came in has no row to put or drop.' };
  }
  return { log: log.map(({ n, put, drop }) => (typeof drop === 'string' ? { n, drop } : { n, put })) };
}

/** What a page shows while its changes are on their way: the rows the server has, with those changes made. rows: id → row. */
export function withChanges({ columns, rows, newest = false }, changes) {
  if (!changes.length) return { columns, rows, newest };
  const cols = columns.map((c) => ({ ...c })),
    now = new Map(rows);
  let last = Math.max(0, ...[...rows.values()].map((r) => r.n));
  for (const c of changes) {
    const had = now.get(c.put);
    if ('newest' in c) newest = c.newest;
    else if (c.put && (had || c.fresh))
      now.set(c.put, { id: c.put, n: had ? had.n : ++last, vals: { ...had?.vals, ...c.vals } });
    else if (c.drop) now.delete(c.drop);
    else if (c.back && c.row) now.set(c.back, c.row);
    else if (c.column) {
      const at = cols.findIndex((x) => x.id === c.column.id);
      if (c.column.gone) {
        if (at >= 0) cols.splice(at, 1);
      } else if (at >= 0) cols[at] = { ...cols[at], ...c.column };
      else cols.push(c.column);
    }
  }
  return { columns: cols, rows: now, newest };
}
export const inOrder = (rows) => [...rows.values()].sort((a, b) => a.n - b.n);

/** What takes a change back and what makes it again, with what to call it. before, after: what the card shows without it and with it. is: what has to be there for it. */
export function wayBack(before, after, change) {
  const row = (at, id) => {
    const r = at.rows.get(id);
    return { id: r.id, n: r.n, vals: { ...r.vals } };
  };
  if ('newest' in change)
    return { was: { newest: before.newest }, now: { newest: change.newest }, says: 'turned round' };
  if (change.fresh) {
    const r = row(after, change.put);
    return { was: { drop: r.id, is: r.vals }, now: { back: r.id, row: r }, says: 'added a row to' };
  }
  if (change.put)
    return {
      was: { put: change.put, vals: change.was, was: change.vals },
      now: { put: change.put, vals: change.vals, was: change.was },
      says: 'changed a row in',
    };
  if (change.drop) {
    const r = row(before, change.drop);
    return { was: { back: r.id, row: r }, now: { drop: r.id, is: r.vals }, says: 'deleted a row from' };
  }
  const { id } = change.column,
    had = before.columns.find((c) => c.id === id),
    has = after.columns.find((c) => c.id === id),
    of = ({ name, kind }) => ({ id, name, kind });
  if (!has)
    return {
      was: { column: of(had) },
      now: { column: { id, gone: true }, is: had.name },
      says: 'deleted a column from',
    };
  if (!had)
    return { was: { column: { id, gone: true }, is: has.name }, now: { column: of(has) }, says: 'added a column to' };
  return {
    was: { column: of(had), is: has.name },
    now: { column: of(has), is: had.name },
    says: 'renamed a column in',
  };
}
/** Whether what such a change is about is still as it was left. */
export function stillFits({ columns, rows }, x) {
  if ('newest' in x) return true;
  if (x.back) return !rows.has(x.back);
  if (x.column) return columns.find((c) => c.id === x.column.id)?.name === x.is;
  const r = rows.get(x.put || x.drop),
    is = x.is ? { vals: x.is } : { vals: x.was };
  return (
    !!r &&
    (x.is ? columns : columns.filter((c) => Object.hasOwn(x.was, c.id))).every(
      (c) => valueOf(r, c) === valueOf(is, c),
    ) &&
    (!!x.is || Object.keys(x.was).every((id) => columns.some((c) => c.id === id)))
  );
}
