// What a person folded away at the side of the desk, on every device of theirs: { groups: [id], narrow, foot, peek }. groups: the folded groups
// of boards; narrow: whether the side bar is only its icons; foot: whether the rows at its foot are one row of icons;
// peek: whether the narrow bar opens by itself while it's wanted. Each is there once it was changed (desk/boards/tab-folds.js).
const FEW = 100; // as many groups as there can be (setTabs in desk.js)

export function makeFolded(db, now) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'folded'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN folded TEXT');
  const read = db.prepare('SELECT folded, tabs FROM desk_settings WHERE email = ?'),
    write = db.prepare(
      'INSERT INTO desk_settings (email, folded, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET folded = excluded.folded, updated_at = excluded.updated_at',
    );
  const row = (email) => read.get(String(email).toLowerCase()),
    kept = (s) => JSON.parse(s?.folded || 'null');
  /** What the settings say of it: { folded }, or {} when nothing was folded yet. */
  const of = (email) => {
    const folded = kept(row(email));
    return folded ? { folded } : {};
  };
  /**
   * Change some of it: { groups: { id: true or false }, narrow, foot, peek }. Only what changed is sent, so a device that hasn't heard of the
   * others' changes leaves them be. A group that's gone leaves the list. Answers false when it isn't that.
   */
  function set(email, change) {
    const { groups, narrow, foot, peek } = change || {},
      changes = Object.entries(groups ?? {});
    if ([groups, narrow, foot, peek].every((x) => x === undefined)) return false;
    if ([narrow, foot, peek].some((x) => x !== undefined && typeof x !== 'boolean')) return false;
    if (groups !== undefined && (groups === null || typeof groups !== 'object' || Array.isArray(groups))) return false;
    if (changes.length > FEW || !changes.every(([, on]) => typeof on === 'boolean')) return false;
    const s = row(email),
      next = kept(s) || {},
      there = JSON.parse(s?.tabs || 'null')?.groups || [];
    if (narrow !== undefined) next.narrow = narrow;
    if (foot !== undefined) next.foot = foot;
    if (peek !== undefined) next.peek = peek;
    if (groups !== undefined) {
      const was = new Set(next.groups),
        to = new Map(changes);
      next.groups = there.map((g) => g.id).filter((id) => to.get(id) ?? was.has(id));
    }
    write.run(String(email).toLowerCase(), JSON.stringify(next), now());
    return true;
  }
  return { of, set };
}
