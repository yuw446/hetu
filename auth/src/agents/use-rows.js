// The changes to a Records card's rows that an agent gives as text (uses.js).
import crypto from 'node:crypto';
import { isRow, sameName } from '../../desk/cards/rows.js';

/** What an agent got wrong, in words for it. */
export class No extends Error {}
/** The changes an agent gave, checked against the card's columns: { log, drops }. A row that's new gets its id here. */
export function changesIn(text, columns) {
  let all;
  try {
    all = JSON.parse(text);
  } catch {
    all = null;
  }
  if (!Array.isArray(all) || !all.length || all.length > 50) throw new No('changes is a JSON list of 1 to 50 changes.');
  const log = all.map((c) => {
    const n = `agent-${crypto.randomBytes(12).toString('hex')}`;
    if (c && typeof c === 'object' && Object.keys(c).length === 1) {
      if (isRow(c.drop)) return { n, drop: c.drop };
      if (c.put && typeof c.put === 'object' && !Array.isArray(c.put) && (c.put.id === undefined || isRow(c.put.id))) {
        const odd = Object.keys(c.put).find((k) => k !== 'id' && !columns.some((x) => sameName(x.name, k.trim())));
        if (odd)
          throw new No(
            `There’s no column “${odd.slice(0, 40)}”. The columns are: ${columns.map((x) => x.name).join(', ')}. Only Fran adds one.`,
          );
        return { n, put: { ...c.put, id: c.put.id ?? `r-${crypto.randomBytes(10).toString('hex')}` } };
      }
    }
    throw new No('Each change is { "put": { … } } or { "drop": "a row’s id" }.');
  });
  return { log, drops: log.filter((c) => c.drop).map((c) => c.drop) };
}
