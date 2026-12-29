// The first rows of a new Records card: a table from elsewhere, such as one taken out of an answer (agents/answer-blocks.js).
import { startOf } from './rows.js';

export function makeStart({ cardOf, shown, sync, newId }) {
  /** Put them in, now that the card's own columns are known. */
  function begin(c) {
    const { columns, vals } = startOf(c.first, shown(c).columns, () => newId('f'));
    c.first = null;
    c.todo.push(
      ...columns.map((column) => ({ column })),
      ...vals.map((v) => ({ put: newId('r'), vals: v, fresh: true })),
    );
  }
  /** table: { head, rows } as text. It waits until the card's columns are here, as its first gets the first name. */
  function start(id, table) {
    const c = cardOf(id);
    c.first = table;
    if (c.rev >= 0) begin(c);
    sync(c);
  }
  return { begin, start };
}
