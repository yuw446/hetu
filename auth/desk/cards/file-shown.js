// How a File card shows a table, and a picture that it fetched itself (file.js).
import { MOST_COLUMNS, MOST_ROWS, rowsOf, separatorOf } from './file-kinds.js';

/** A file as an address for an <img>: the page may show pictures from Hetu and from data: only. '' when it can't be read. */
export const dataUrl = (blob) =>
  new Promise((done) => {
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.onerror = () => done('');
    r.readAsDataURL(blob);
  });

/** A CSV or TSV as a table: { node, rows, shown }, how many rows it has and how many are in the node, or null when it's empty. */
export function tableOf(el, text, name) {
  const rows = rowsOf(text, separatorOf(name, text)),
    head = rows[0] || [],
    body = rows.slice(1),
    wide = Math.min(
      MOST_COLUMNS,
      rows.slice(0, MOST_ROWS).reduce((n, r) => Math.max(n, r.length), 0),
    );
  if (!wide) return null;
  const shown = body.slice(0, MOST_ROWS),
    cols = Array.from({ length: wide }, (_, i) => i);
  const figures = cols.map(
    (i) =>
      shown.some((r) => r[i]?.trim()) &&
      shown.every((r) => !r[i]?.trim() || /^[-+]?[$€£¥]?[\d.,\s]*\d%?$/.test(r[i].trim())),
  );
  const row = (tag, r) =>
    el(
      'tr',
      {},
      cols.map((i) => el(tag, { class: figures[i] ? 'number' : null }, r[i] ?? '')),
    );
  const node = el(
    'div',
    { class: 'card-table', tabindex: '0', role: 'region', 'aria-label': name },
    el(
      'table',
      {},
      el('thead', {}, row('th', head)),
      el(
        'tbody',
        {},
        shown.map((r) => row('td', r)),
      ),
    ),
  );
  return { node, rows: body.length, shown: shown.length };
}
