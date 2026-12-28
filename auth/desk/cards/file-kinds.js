// What's in a file, read for a File card: the rows of a table, the one file of a note, a text that's short enough to go out. What kind a file is: file-ends.js.
// No page is needed to read this file.
import { parts } from '../notes/markdown.js';
import { MAX_TEXT } from '../cords/patch.js';
import { endOf } from './file-ends.js';

export * from './file-ends.js';

export const MOST_ROWS = 1000,
  MOST_COLUMNS = 100;
const SENT = 60_000; // of packed text: nginx lets 64 KB through at once

/** The rows of a CSV or TSV, each a list of cells. What's between quotes can hold the separator, a new line, and "" for a quote. */
export function rowsOf(text, sep = ',') {
  const rows = [],
    s = text.replace(/^\uFEFF/, '');
  let row = [],
    cell = '',
    quoted = false,
    begun = false; // begun: this cell has something, even if that's only ""
  const end = () => {
      row.push(cell);
      cell = '';
      begun = false;
    },
    next = () => {
      end();
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !begun) quoted = begun = true;
    else if (c === sep) end();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      next();
    } else {
      cell += c;
      begun = true;
    }
  }
  if (begun || row.length) next();
  return rows;
}
/** A spreadsheet in much of Europe saves its "CSV" with semicolons. */
export function separatorOf(name, text) {
  if (endOf(name) === 'tsv') return '\t';
  const line = text.slice(0, 5000).split('\n', 1)[0],
    many = (c) => line.split(c).length;
  return [',', ';', '\t'].reduce((best, c) => (many(c) > many(best) ? c : best));
}

/** The one file a note holds, { name, href, shown }, or null when it's another sort of note. */
export function onlyFile(body) {
  const found = String(body ?? '').trim();
  if (!found || found.includes('\n')) return null;
  const [one, more] = parts(found);
  return !more && one.is === 'file' ? one : null;
}
const pack = async (x) =>
  new Uint8Array(
    await new Response(new Blob([JSON.stringify(x)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  );
/** The text as it's given out, here and on the server, no longer than goes through at once: { text, body }. */
export async function fitted(file, text) {
  let t = text.slice(0, MAX_TEXT);
  for (;;) {
    const body = await pack({ file, text: t });
    if (body.length <= SENT) return { text: t, body };
    t = t.slice(0, Math.floor(t.length * Math.min(0.9, SENT / body.length)));
  }
}
