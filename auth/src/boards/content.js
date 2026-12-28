// What a person put on a card that the board itself doesn't hold: a prompt, a patch, what a custom card saved, a table. The copy of Hetu on a
// computer (../../home/store.js) tells by it what was changed there, and back.js what has changed here meanwhile.
import { LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';

/** A card with nothing. */
export const EMPTY = Object.freeze({ ask: '', patch: '', state: 'null', table: null });
const live = (columns) => columns.filter((c) => !c.gone).map(({ id, name, kind }) => ({ id, name, kind }));
const values = (vals) => JSON.parse(vals);

/** From rows as they are in the tables: { desk_ai, desk_patches, desk_made_cards, desk_records, desk_record_rows }, each a list. */
export function contentFrom(t, card) {
  const one = (table) => (t[table] || []).find((r) => r.card === card),
    records = one('desk_records');
  return {
    ask: one('desk_ai')?.ask || '',
    patch: one('desk_patches')?.doc || '',
    state: one('desk_made_cards')?.state || 'null',
    table: records
      ? {
          columns: live(JSON.parse(records.columns)),
          newest: !!records.newest,
          rows: Object.fromEntries(
            (t.desk_record_rows || [])
              .filter((r) => r.card === card && r.gone_at === null)
              .sort((a, b) => a.n - b.n)
              .map((r) => [r.id, values(r.vals)]),
          ),
        }
      : null,
  };
}

/** The same, of a card in this database: contentOf(email, card). */
export function makeContent(db) {
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"),
    ready = new Map();
  const from = (table, e, card) => {
    if (!ready.has(table)) {
      if (!has.get(table)) return [];
      ready.set(table, db.prepare(`SELECT * FROM ${table} WHERE email = ? AND card = ?`));
    }
    return ready.get(table).all(e, card);
  };
  return (email, card) =>
    contentFrom(
      Object.fromEntries(
        ['desk_ai', 'desk_patches', 'desk_made_cards', 'desk_records', 'desk_record_rows'].map((t) => [
          t,
          from(t, email, card),
        ]),
      ),
      card,
    );
}

/** A board's layout, to compare: not where someone looked last, and no trigger as on, since each side runs its own. */
export function plainLayout(layout) {
  const { camera, v, ...rest } = migrate(layout);
  return { v: LAYOUT_VERSION, ...rest, panes: rest.panes.map(({ on, ...p }) => p) };
}
export const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
