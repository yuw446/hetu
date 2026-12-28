// Drafts of a note: versions its owner kept on purpose, each with a number and a line on why, or none. Every pause in typing is a version, so
// these are what's found again. Like a name, it's said about a version and can change, so the signed history doesn't have it. The owner
// keeps one on the desk (desk-notes.js); no tool does.
export const MAX_WHY = 200;

/** The columns, also in a store from before there were drafts. */
export function draftColumns(db) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('versions') WHERE name = 'draft'").get())
    db.exec('ALTER TABLE versions ADD COLUMN draft INTEGER; ALTER TABLE versions ADD COLUMN why TEXT');
}
/** What a version says of itself: { draft, why }, or nothing in it when it isn't a draft. */
export const drafted = (v) => (v?.draft ? { draft: v.draft, ...(v.why ? { why: v.why } : {}) } : {});

/** The store's calls for drafts. mine(owner, id): the note, not in the bin, or it throws. version(owner, id, n): one version. Invalid: the store's error. */
export function draftCalls(db, { mine, version, Invalid }) {
  const now = db.prepare('SELECT draft, why FROM versions WHERE piece_id = ? AND n = ?'),
    last = db.prepare('SELECT MAX(draft) AS n FROM versions WHERE piece_id = ?'),
    set = db.prepare('UPDATE versions SET draft = ?, why = ? WHERE piece_id = ? AND n = ?');
  return {
    /** Keep a version as a draft. It gets the next number, once: kept again, only the line changes. */
    keepDraft(owner, id, n, why) {
      const cur = mine(owner, id),
        v = version(owner, id, n),
        line = String(why ?? '')
          .replace(/\s+/g, ' ')
          .trim();
      if (line.length > MAX_WHY) throw new Invalid(`Why can be at most ${MAX_WHY} characters.`);
      set.run(v.draft || (last.get(cur.id).n || 0) + 1, line || null, cur.id, v.n);
      return version(owner, id, v.n);
    },
    /** It's a save like the others again. Its text stays. */
    dropDraft(owner, id, n) {
      const cur = mine(owner, id),
        v = version(owner, id, n);
      set.run(null, null, cur.id, v.n);
      return version(owner, id, v.n);
    },
    /** What a note is as it is now, as drafted() says it. */
    draftNow: (p) => drafted(now.get(p.id, p.version)),
  };
}
