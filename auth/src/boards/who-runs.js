// Who runs the AI everywhere: one choice for words and one for pictures, for all of a person's boards. Each board that follows it holds a copy marked
// `all` (desk/agents/board-ai.js), so whatever reads a board's choice needs to know of no other.
import { KINDS, aiKind, safeAi } from '../../desk/agents/board-ai.js';

export function makeWhoRuns(db, now) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'ai'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN ai TEXT');
  const read = db.prepare('SELECT ai FROM desk_settings WHERE email = ?'),
    write = db.prepare(
      'INSERT INTO desk_settings (email, ai, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET ai = excluded.ai, updated_at = excluded.updated_at',
    );
  const low = (email) => String(email).toLowerCase();
  /** The choice, { words?, pictures? }, or null. */
  const of = (email) => safeAi(JSON.parse(read.get(low(email))?.ai || 'null'));
  const set = (email, ai) => write.run(low(email), ai ? JSON.stringify(ai) : null, now());
  /**
   * A board's choice as it's saved with these cards. One with no cards of a kind yet (before: its cards until now) takes up the choice for everywhere, unless
   * it has its own. A copy of an older choice for everywhere, as in an older version, stays what it was, as the board's own.
   */
  function settle(email, ai, before = []) {
    const all = of(email),
      next = { ...ai };
    for (const kind of KINDS) {
      const its = next[kind],
        copy = all?.[kind] && { ...all[kind], all: true };
      if (copy && (!its || its.all) && !before.some((p) => aiKind(p) === kind)) next[kind] = copy;
      else if (its?.all && JSON.stringify(safeAi({ [kind]: its })) !== JSON.stringify(safeAi({ [kind]: copy })))
        next[kind] = { ...its, all: false };
    }
    return safeAi(next);
  }
  return { of, set, settle };
}
