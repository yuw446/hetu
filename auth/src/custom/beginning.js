// Where a custom card came from: the beginning of its story (desk/agents/beginning.js puts it in words).
//
// What brings a card in says so once, with the name of the board or package it came in. For cards from before that, and for those an agent makes, it's what
// their first version and its mark for strangers' code say, and nothing that isn't known: { how: 'added' } is all there is when their owner brought one in.

/** The ways that are written down as they happen. */
const WAYS = ['board', 'package', 'library', 'docs', 'pasted', 'hetu'];

export function makeBeginning({ db, who }) {
  if (
    !db
      .prepare('PRAGMA table_info(desk_made)')
      .all()
      .some((c) => c.name === 'came')
  )
    db.exec("ALTER TABLE desk_made ADD COLUMN came TEXT NOT NULL DEFAULT ''");
  const q = {
    set: db.prepare("UPDATE desk_made SET came = ? WHERE email = ? AND id = ? AND came = ''"),
    get: db.prepare('SELECT came, given FROM desk_made WHERE email = ? AND id = ?'),
    first: db.prepare('SELECT n, by, at FROM desk_made_versions WHERE email = ? AND id = ? ORDER BY n LIMIT 1'),
  };
  /** Say how a new one came here. name: of the board or the package. */
  function came(email, id, how, name = '') {
    if (WAYS.includes(how)) q.set.run(JSON.stringify({ how, ...(name ? { name } : {}) }), who(email), id);
  }
  /** The same for the code that came with boards, each from the first board of the file that has it. ids: the artifacts by their key in the file. had: those that were here before. */
  function cameWith(email, boards, ids, had) {
    for (const [key, id] of ids)
      if (!had.has(id)) came(email, id, 'board', boards.find((b) => b.cards.some((c) => c.code === key))?.name);
  }
  /** { how, name, at }, or null when there's no such artifact. at is left out when the first version isn't kept any more; how is then 'unknown', unless it's known anyway. */
  function beginning(email, id) {
    const e = who(email),
      r = q.get.get(e, String(id)),
      v = q.first.get(e, String(id));
    if (!r || !v) return null;
    const kept = v.n === 1,
      said = r.came
        ? JSON.parse(r.came)
        : { how: r.given ? (r.given === 2 ? 'link' : 'file') : !kept ? 'unknown' : v.by === 'claude' ? 'ai' : 'added' };
    return { ...said, ...(kept ? { at: v.at } : {}) };
  }
  return { came, cameWith, beginning };
}
