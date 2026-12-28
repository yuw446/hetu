// Tries and saved versions of a custom card. A new version from an agent goes in and runs at once, but it's a try until the owner saves it: then all the tries
// since the last saved version are one version in the card's Story, with one note (../agents/story.js), and they fold under it (desk/agents/tries.js).
//
// - A version is a row as before, with its number and its entry in the signed history. This only marks it, and saving changes no code and allows nothing.
// - What the owner saves in the editor is saved, and so are a card's first version and all that was made before there were tries.
// - Code that was there before keeps its mark, so going back to a saved version leaves nothing to save. When an agent brings it back, that's a COPY: it shows as saved,
//   but it's dropped like a try, so an agent that goes back and forth pushes out nothing the owner saved.
// - The mark only decides which old versions go. It isn't signed, so nothing else may rely on it.
// - Tries never push out a saved version: an old one goes only for a newer saved one, as before. The oldest tries go first, and the last TRIES always stay.
// - Only the owner has tries. For anyone else every version counts as saved.
const TRIES = 10,
  SAVED = 1,
  COPY = 2;

/** Which versions go for one more: their numbers. rows: [{ n, saved }], oldest first. saved: the mark of the new one. most: how many are kept. */
export function goesFor(rows, saved, most) {
  const kept = rows.filter((r) => r.saved === SAVED),
    tries = rows.filter((r) => r.saved !== SAVED),
    more = saved === SAVED ? 1 : 0,
    over = Math.max(0, kept.length + more - most),
    room = Math.max(TRIES, most - (kept.length + more - over));
  return [...kept.slice(0, over), ...tries.slice(0, Math.max(0, tries.length + 1 - more - room))]
    .map((r) => r.n)
    .sort((a, b) => a - b);
}

/** Its column. Before anything is prepared that reads whole rows (made.js). */
export function markTries(db) {
  // saved: 0 for a try, SAVED, or COPY.
  if (
    !db
      .prepare('PRAGMA table_info(desk_made_versions)')
      .all()
      .some((c) => c.name === 'saved')
  )
    db.exec('ALTER TABLE desk_made_versions ADD COLUMN saved INTEGER NOT NULL DEFAULT 1');
  db.exec('CREATE INDEX IF NOT EXISTS desk_made_tries ON desk_made_versions (email, id, n) WHERE saved = 0');
}

/** db: once markTries has been at it. who(email), most(email): as in made.js. owner(email): whether this person has tries. */
export function makeTries({ db, who, most, owner, bad }) {
  const q = {
    rows: db.prepare('SELECT n, saved FROM desk_made_versions WHERE email = ? AND id = ? ORDER BY n'),
    same: db.prepare(
      'SELECT saved FROM desk_made_versions WHERE email = ? AND id = ? AND code = ? AND ports = ? AND hosts = ? ORDER BY saved DESC LIMIT 1',
    ),
    drop: db.prepare('DELETE FROM desk_made_versions WHERE email = ? AND id = ? AND n = ?'),
    mark: db.prepare('UPDATE desk_made_versions SET saved = ? WHERE email = ? AND id = ? AND n = ?'),
    // last: the newest saved version of the same card.
    tries:
      db.prepare(`SELECT v.id, v.n, v.at, (SELECT COALESCE(MAX(s.n), 0) FROM desk_made_versions s WHERE s.email = v.email AND s.id = v.id AND s.saved > 0) AS last
      FROM desk_made_versions v WHERE v.email = ? AND v.saved = 0 ORDER BY v.id, v.n`),
  };
  let turn = 0;
  /** The mark of a new version. v: { code, ports, hosts }, as they're kept. */
  function counts(e, id, n, by, v) {
    if (n === 1 || !owner(e)) return SAVED;
    const was = q.same.get(e, id, v.code, v.ports, v.hosts);
    if (was && !was.saved) return 0;
    return by === 'you' ? SAVED : was ? COPY : 0;
  }
  /** Make room for one more. Answers the numbers of those that went. */
  function makeRoom(e, id, saved) {
    const less = goesFor(q.rows.all(e, id), saved, most(e));
    for (const n of less) q.drop.run(e, id, n);
    return less;
  }
  function mark(e, id, n, saved) {
    q.mark.run(saved, e, id, n);
    if (!saved) turn++;
  }
  /** The tries that are kept, by artifact: { [id]: { open: [{ n, at }], past: [numbers], kept } }, oldest first. open: those since its last saved version. */
  function list(email) {
    const by = {};
    for (const { id, n, at, last } of q.tries.all(who(email))) {
      const its = (by[id] ||= { open: [], past: [] });
      if (n > last) its.open.push({ n, at });
      else its.past.push(n);
    }
    // Which versions there still are, where some between them are gone, so that nothing leads to those.
    for (const id of Object.keys(by)) {
      const all = q.rows.all(who(email), id).map((r) => r.n);
      if (all.at(-1) - all[0] >= all.length) by[id].kept = all;
    }
    return by;
  }
  /** The owner saves what's in use. version: the one they looked at. Answers { from, version }: the first of its tries, and itself. */
  function save(email, id, version) {
    const e = who(email),
      rows = q.rows.all(e, String(id)),
      last = rows.at(-1),
      mine = rows.slice(rows.findLastIndex((r) => r.saved) + 1);
    if (!last) return bad('This card isn’t there any more.', 404);
    if (last.n !== version) return bad('It was changed again just now. Look at it first.', 409);
    if (!mine.length) return bad('This version is saved already.', 409);
    mark(e, String(id), version, SAVED);
    turn++;
    return { status: 200, version, from: mine[0].n };
  }
  return { counts, makeRoom, mark, list, save, rev: () => turn || undefined };
}
