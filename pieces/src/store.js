// The pieces store: one SQLite file. A piece is one thing someone made (a note now; images, files, links and small
// web apps later), and every version of it is kept whole and never changed. The piece points at its newest version.
// Design: "Pieces and containers on Hetu" (a Claude Doc), sections Pieces and Versions.
import { joinNote, splitNote } from './text.js';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeSeals } from './seal.js';
import { hasPart, turned, withPart } from './order.js';
import { draftCalls, draftColumns, drafted } from './drafts.js';

export const TYPES = ['note']; // more come later: image, file, video, audio, link, app
export const BIN_DAYS = 30;
export const RUN_KEPT = 10; // of the saves from one file open in a program, the newest this many stay
export { joinNote, splitNote };
const MAX_TEXT = 200_000,
  MAX_TITLE = 300,
  MAX_TAGS = 50,
  MAX_TAG = 60,
  MAX_NAME = 120;

const TURNED = ['newest first', 'oldest first']; // said of the version that turned a note round

/** Who saved a version, when it was a friend of its owner's during a live show (Hetu's auth/src/friends/writing.js): an id, and never their address. */
export const VISITOR = /^visitor:[0-9a-f]{12}$/;

export class NotFound extends Error {}
export class Invalid extends Error {}

const newId = () => crypto.randomBytes(8).toString('hex');
const ID = /^[a-z0-9]{4,64}$/i;

const cleanTags = (tags) =>
  [
    ...new Set(
      (Array.isArray(tags) ? tags : typeof tags === 'string' ? [tags] : [])
        .map((t) => String(t).trim())
        .filter(Boolean)
        .map((t) => t.slice(0, MAX_TAG)),
    ),
  ].slice(0, MAX_TAGS);
/** The titles a text links to as [[Title]], or [[Title@v3]] when the link stays on version 3, as they compare. */
const plain = (s) => String(s).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const linksTo = (text, title) => {
  for (const m of String(text).matchAll(/\[\[([^[\]\n]{1,300})\]\]/g)) {
    const t = plain(m[1]);
    if (t === title || t.replace(/@v\d{1,6}$/, '') === title) return true;
  }
  return false;
};
const words = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;

/** key: signs every version (seal.js). Without one nothing is signed. */
export function openStore(file, { now = Date.now, key = null } = {}) {
  const db = new DatabaseSync(file),
    seals = key && makeSeals({ db, key, now });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS pieces (
      id         TEXT PRIMARY KEY,
      owner      TEXT NOT NULL,
      type       TEXT NOT NULL,
      title      TEXT NOT NULL,
      content    TEXT NOT NULL,          -- the newest version's, kept here for search and listing
      tags       TEXT NOT NULL DEFAULT '[]',
      meta       TEXT NOT NULL DEFAULT '{}',
      head       INTEGER NOT NULL,       -- the newest version's number
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      binned_at  INTEGER                 -- in the bin since; gone for good after ${BIN_DAYS} days
    );
    CREATE INDEX IF NOT EXISTS pieces_by_owner ON pieces (owner, updated_at);
    CREATE TABLE IF NOT EXISTS versions (
      piece_id TEXT NOT NULL REFERENCES pieces (id) ON DELETE CASCADE,
      n        INTEGER NOT NULL,
      at       INTEGER NOT NULL,
      by       TEXT NOT NULL,              -- who saved it: "Fran" from the desk, "Claude" from the tools, or an email
      name     TEXT,                       -- a name given to keep it on purpose
      note     TEXT,                       -- what happened, when it wasn't an edit ("restored version 3")
      title    TEXT NOT NULL,
      content  TEXT NOT NULL,
      tags     TEXT NOT NULL,
      meta     TEXT NOT NULL,
      PRIMARY KEY (piece_id, n)
    );
  `);
  // Notes that lie on a card marked as sensitive on Hetu's desk: its sign-in server says which (PUT /desk/held).
  // locked: 1 for one that agents may read and not change.
  db.exec('CREATE TABLE IF NOT EXISTS held (owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (owner, id))');
  if (!db.prepare("SELECT 1 FROM pragma_table_info('held') WHERE name = 'locked'").get())
    db.exec('ALTER TABLE held ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
  // run: which time a file was open in a program (Hetu's auth/src/cards/opened.js). Someone may save there every minute, each a whole file.
  if (
    !db
      .prepare('PRAGMA table_info(versions)')
      .all()
      .some((c) => c.name === 'run')
  )
    db.exec('ALTER TABLE versions ADD COLUMN run TEXT');
  // salt: what the version's fingerprint in the signed history was made with (seal.js). It goes with the version.
  if (
    !db
      .prepare('PRAGMA table_info(versions)')
      .all()
      .some((c) => c.name === 'salt')
  )
    db.exec("ALTER TABLE versions ADD COLUMN salt TEXT NOT NULL DEFAULT ''");
  draftColumns(db);
  // entries: which of a dated note's entries show on top on the desk, 'newest' or 'oldest' (auth/desk/notes/entries.js): how it's looked at, so no new version.
  if (
    !db
      .prepare('PRAGMA table_info(pieces)')
      .all()
      .some((c) => c.name === 'entries')
  )
    db.exec('ALTER TABLE pieces ADD COLUMN entries TEXT');
  const q = {
    entries: db.prepare('UPDATE pieces SET entries = ? WHERE id = ?'),
    held: db.prepare('SELECT locked FROM held WHERE owner = ? AND id = ?'),
    hold: db.prepare('INSERT OR IGNORE INTO held (owner, id, locked) VALUES (?, ?, ?)'),
    letGo: db.prepare('DELETE FROM held WHERE owner = ?'),
    get: db.prepare('SELECT * FROM pieces WHERE owner = ? AND id = ?'),
    any: db.prepare('SELECT id FROM pieces WHERE id = ?'),
    insert: db.prepare(
      'INSERT INTO pieces (id, owner, type, title, content, tags, meta, head, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
    ),
    update: db.prepare(
      'UPDATE pieces SET title = ?, content = ?, tags = ?, meta = ?, head = ?, updated_at = ? WHERE id = ?',
    ),
    version: db.prepare(
      'INSERT INTO versions (piece_id, n, at, by, note, title, content, tags, meta, run, salt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    whole: db.prepare('SELECT * FROM versions WHERE piece_id = ? ORDER BY n'),
    every: db.prepare('SELECT v.*, p.owner FROM versions v JOIN pieces p ON p.id = v.piece_id ORDER BY p.id, v.n'),
    salted: db.prepare('UPDATE versions SET salt = ? WHERE piece_id = ? AND n = ?'),
    thin: db.prepare(
      'DELETE FROM versions WHERE piece_id = ?1 AND run = ?2 AND name IS NULL AND draft IS NULL AND n NOT IN (SELECT n FROM versions WHERE piece_id = ?1 AND run = ?2 ORDER BY n DESC LIMIT ?3) RETURNING n',
    ),
    versions: db.prepare(
      'SELECT n, at, by, name, note, draft, why, title, content FROM versions WHERE piece_id = ? ORDER BY n DESC',
    ),
    oneVersion: db.prepare('SELECT * FROM versions WHERE piece_id = ? AND n = ?'),
    name: db.prepare('UPDATE versions SET name = ? WHERE piece_id = ? AND n = ?'),
    bin: db.prepare('UPDATE pieces SET binned_at = ? WHERE id = ?'),
    live: db.prepare('SELECT * FROM pieces WHERE owner = ? AND binned_at IS NULL ORDER BY updated_at DESC'),
    binned: db.prepare('SELECT * FROM pieces WHERE owner = ? AND binned_at IS NOT NULL ORDER BY binned_at DESC'),
    purge: db.prepare('DELETE FROM pieces WHERE binned_at IS NOT NULL AND binned_at < ? RETURNING id, owner'),
  };
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      throw e;
    }
  };

  // A version in the signed history: its title, text, tags and the rest, and what it says happened. The name someone gives one can change, so it isn't in it.
  const thing = (id) => `note:${id}`,
    textOf = (v) => JSON.stringify([v.title, v.content, v.tags, v.meta, v.note]),
    byOf = (by) => (by === 'Claude' ? 'claude' : VISITOR.test(by) ? 'visitor' : 'you');
  seals?.begin(
    'note',
    () => q.every.all(),
    (v) =>
      q.salted.run(
        seals.seal(v.owner, thing(v.piece_id), { do: 'found', n: v.n, text: textOf(v), by: byOf(v.by), at: v.at }),
        v.piece_id,
        v.n,
      ),
  );
  /** Keep a version, signed. v: { at, by, note, title, content, tags, meta, run }. */
  function keep(owner, id, n, v) {
    const salt = seals?.seal(owner, thing(id), { do: 'save', n, text: textOf(v), by: byOf(v.by), at: v.at }) ?? '';
    q.version.run(id, n, v.at, v.by, v.note, v.title, v.content, v.tags, v.meta, v.run, salt);
  }

  const shape = (r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    content: r.content,
    tags: JSON.parse(r.tags),
    meta: JSON.parse(r.meta),
    version: r.head,
    created: new Date(r.created_at).toISOString(),
    updated: new Date(r.updated_at).toISOString(),
    ...(r.entries ? { entries: r.entries } : {}),
    ...(r.binned_at ? { binned: new Date(r.binned_at).toISOString() } : {}),
  });

  function mine(owner, id, { binned = false } = {}) {
    const r = ID.test(String(id)) ? q.get.get(owner, String(id)) : null;
    if (!r || (!binned && r.binned_at))
      throw new NotFound(r ? 'That piece is in the bin. Take it out of the bin first.' : 'No piece with that id.');
    return r;
  }

  const bodies = (id) =>
    q.versions
      .all(id)
      .reverse()
      .map((v) => splitNote(v.content).body);
  function checkNote(title, content) {
    if (!title) throw new Invalid('A note needs a title: its first line.');
    if (title.length > MAX_TITLE) throw new Invalid(`A title can be at most ${MAX_TITLE} characters.`);
    if (content.length > MAX_TEXT) throw new Invalid(`A note can be at most ${MAX_TEXT} characters.`);
  }

  const store = {
    db,
    /** A new note. text: Markdown whose first line is the title. id: keep a given id (a garden thought moving over). */
    createNote(owner, { text, tags, meta, id, by, note = null }) {
      const content = String(text ?? '').replace(/\r\n?/g, '\n');
      const { title } = splitNote(content);
      checkNote(title, content);
      const pid = id === undefined ? newId() : String(id);
      if (!ID.test(pid)) throw new Invalid('An id is 4 to 64 letters and digits.');
      if (q.any.get(pid)) throw new Invalid('A piece with that id already exists.');
      const t = JSON.stringify(cleanTags(tags)),
        m = JSON.stringify(meta && typeof meta === 'object' ? meta : {}),
        at = now();
      tx(() => {
        q.insert.run(pid, owner, 'note', title, content, t, m, at, at);
        keep(owner, pid, 1, { at, by: String(by || owner), note, title, content, tags: t, meta: m, run: null });
      });
      return shape(q.get.get(owner, pid));
    },
    /** A new version, only when something changed. Fields left out stay as they are. run: only the newest saves of one run stay, and those
     *  with a name or kept as a draft. Versions from anywhere else are never touched. */
    saveNote(owner, id, { text, tags, meta, by, note = null, run = null }) {
      const cur = mine(owner, id);
      const content = text === undefined ? cur.content : String(text).replace(/\r\n?/g, '\n');
      const { title } = splitNote(content);
      checkNote(title, content);
      const t = tags === undefined ? cur.tags : JSON.stringify(cleanTags(tags));
      const m = meta === undefined ? cur.meta : JSON.stringify(meta && typeof meta === 'object' ? meta : {});
      if (content === cur.content && t === cur.tags && m === cur.meta && !note)
        return { ...shape(cur), unchanged: true };
      const n = cur.head + 1,
        at = now();
      tx(() => {
        keep(owner, cur.id, n, { at, by: String(by || owner), note, title, content, tags: t, meta: m, run });
        q.update.run(title, content, t, m, n, at, cur.id);
        const less = run ? q.thin.all(cur.id, run, RUN_KEPT).map((v) => v.n) : [];
        if (less.length) seals?.seal(owner, thing(cur.id), { do: 'thinned', less });
      });
      return shape(q.get.get(owner, cur.id));
    },
    /** A friend of its owner's changed the text of a note, on top of version only. Compared and written in one step: null when the note is at another version by then.
     *  From then on it says so (meta.visited), whoever changes it after. */
    visit(owner, id, { only, body, by, run }) {
      const cur = mine(owner, id);
      if (!VISITOR.test(by)) throw new Invalid('That isn’t a visitor.');
      if (cur.head !== only) return null;
      const text = joinNote(splitNote(cur.content).title, body);
      if (text === cur.content) return { ...shape(cur), unchanged: true };
      return this.saveNote(owner, id, { text, meta: { ...JSON.parse(cur.meta), visited: true }, by, run });
    },
    get(owner, id, opts) {
      return shape(mine(owner, id, opts));
    },
    history(owner, id) {
      const p = mine(owner, id, { binned: true });
      return {
        id: p.id,
        title: p.title,
        versions: q.versions.all(p.id).map((v) => ({
          n: v.n,
          at: new Date(v.at).toISOString(),
          by: v.by,
          ...(v.name ? { name: v.name } : {}),
          ...(v.note ? { note: v.note } : {}),
          ...drafted(v),
          title: v.title,
          words: words(v.content),
        })),
      };
    },
    version(owner, id, n) {
      const p = mine(owner, id, { binned: true });
      const v = q.oneVersion.get(p.id, Math.trunc(Number(n)));
      if (!v) throw new NotFound(`That piece has no version ${n}. It has versions 1 to ${p.head}.`);
      return {
        id: p.id,
        n: v.n,
        at: new Date(v.at).toISOString(),
        by: v.by,
        name: v.name || undefined,
        note: v.note || undefined,
        ...drafted(v),
        title: v.title,
        content: v.content,
        tags: JSON.parse(v.tags),
        meta: JSON.parse(v.meta),
        newest: v.n === p.head,
      };
    },
    /** Since when a note has a link to a card on a board, by its address (…/?card=<id>), or null: the first of its versions that has had it ever since. */
    linkToCard(owner, from, card) {
      const a = mine(owner, from, { binned: true }),
        is = new RegExp(`[?&]card=${String(card).replace(/[^a-z0-9-]/g, '')}(?![a-z0-9-])`);
      let since = null;
      for (const v of q.versions.iterate(a.id)) {
        if (!is.test(v.content)) break;
        since = v.at;
      }
      return since === null ? null : { linked: { at: new Date(since).toISOString() } };
    },
    /**
     * Where a [[link]] from one note to another stands: { linked: { n, at }, now: { n, at }, changed }. at in linked: when the link was made, which is
     * the first of this note's versions that has had it ever since; n: the other note's version then, or the one it's kept on. changed: whether the
     * other note reads differently now. Null when this note has no such link.
     */
    link(owner, from, to, title, kept) {
      const a = mine(owner, from, { binned: true }),
        b = mine(owner, to),
        name = plain(title),
        iso = (ms) => new Date(ms).toISOString();
      let since = null;
      for (const v of q.versions.iterate(a.id)) {
        if (!linksTo(v.content, name)) break;
        since = v.at;
      }
      if (since === null) return null;
      let was = null; // one version in memory at a time: a long note's hundreds are more than this service has room for
      if (kept) was = q.oneVersion.get(b.id, kept);
      else
        for (const v of q.versions.iterate(b.id)) {
          was = v;
          if (v.at <= since) break;
        }
      if (!was) throw new NotFound(`That note has no version ${kept}.`);
      return {
        linked: { n: was.n, at: iso(since) },
        now: { n: b.head, at: iso(b.updated_at) },
        changed: was.content !== b.content,
      };
    },
    /** Going back adds a new version that copies the old one, so nothing is lost. */
    restore(owner, id, n, by) {
      const v = this.version(owner, id, n),
        { visited } = JSON.parse(mine(owner, id).meta);
      if (v.newest) throw new Invalid(`Version ${v.n} is already the newest.`);
      return this.saveNote(owner, id, {
        text: v.content,
        tags: v.tags,
        meta: { ...v.meta, ...(visited ? { visited } : {}) }, // that someone else wrote in it holds for all of it
        by,
        note: v.draft ? `went back to draft ${v.draft}` : `restored version ${v.n}`,
      });
    },
    /** Which way a note grows: newest, new texts go on top. What's in it turns round, as a new version. */
    setOrder(owner, id, newest, by) {
      const cur = mine(owner, id),
        meta = JSON.parse(cur.meta),
        { title, body } = splitNote(cur.content);
      if (!!meta.newest === !!newest) return { ...shape(cur), unchanged: true };
      const next = { ...meta, newest: true };
      if (!newest) delete next.newest;
      // Turned back before anything else changed, it's to the letter as it was.
      const [last, before] = [cur.head, cur.head - 1].map((n) => q.oneVersion.get(cur.id, n));
      const text =
        TURNED.includes(last.note) && before ? before.content : joinNote(title, turned(body, bodies(cur.id)));
      return this.saveNote(owner, id, { text, meta: next, by, note: TURNED[newest ? 0 : 1] });
    },
    /** Which of its dated entries the desk shows on top. Its text and its versions stay as they are. */
    showEntries(owner, id, newest) {
      const cur = mine(owner, id);
      q.entries.run(newest ? 'newest' : 'oldest', cur.id);
      return shape(q.get.get(owner, cur.id));
    },
    /** Put a text into a note as it is now, on the side where new ones go. Once it's there, nothing changes. */
    addText(owner, id, text, by) {
      const cur = mine(owner, id),
        { title, body } = splitNote(cur.content);
      if (!String(text ?? '').trim()) throw new Invalid('There’s no text to save.');
      if (hasPart(body, text)) return { ...shape(cur), unchanged: true };
      return this.saveNote(owner, id, {
        text: joinNote(title, withPart(body, bodies(cur.id), text, !!JSON.parse(cur.meta).newest)),
        by,
      });
    },
    /** What edits.js needs to know of how a note grew. */
    growth: (p) => ({ newest: !!p.meta.newest, bodies: bodies(p.id) }),
    nameVersion(owner, id, n, name) {
      mine(owner, id); // like every other change, not in the bin
      const v = this.version(owner, id, n);
      const clean = String(name ?? '')
        .trim()
        .slice(0, MAX_NAME);
      q.name.run(clean || null, v.id, v.n);
      return { id: v.id, n: v.n, name: clean || null };
    },
    toBin(owner, id) {
      const p = mine(owner, id);
      q.bin.run(now(), p.id);
      return { id: p.id, title: p.title, binned: true, gone_after_days: BIN_DAYS };
    },
    fromBin(owner, id) {
      const p = mine(owner, id, { binned: true });
      if (!p.binned_at) throw new Invalid('That piece is not in the bin.');
      q.bin.run(null, p.id);
      return shape(q.get.get(owner, p.id));
    },
    /** Every word must appear, in the title, the text or a tag; newest change first. No words: the newest pieces. */
    search(owner, { query = '', limit = 30, binned = false, unheld = false } = {}) {
      const want =
        String(query)
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) || [];
      const rows = (binned ? q.binned : q.live)
        .all(owner)
        .filter((r) => !unheld || q.held.get(owner, r.id)?.locked !== 0);
      const hits = rows.filter((r) => {
        const hay = `${r.title}\n${r.content}\n${r.tags}`.toLowerCase();
        return want.every((w) => hay.includes(w));
      });
      return hits.slice(0, Math.max(1, Math.min(200, Math.trunc(Number(limit)) || 30))).map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        tags: JSON.parse(r.tags),
        version: r.head,
        updated: new Date(r.updated_at).toISOString(),
        ...(JSON.parse(r.meta).visited ? { visited: true } : {}),
        ...(r.binned_at ? { binned: new Date(r.binned_at).toISOString() } : {}),
      }));
    },
    /** How much room they take: now, as they are (search reads its own copy of that, so it's there twice), old, the versions before, and each by its id with both. */
    sizes(owner) {
      const one = (sql) => {
          const r = db.prepare(sql).get(owner);
          return { n: Number(r.n), bytes: Number(r.bytes || 0) };
        },
        LONG = 'octet_length(v.title) + octet_length(v.content)';
      const old = one(
        `SELECT COUNT(*) AS n, SUM(${LONG}) AS bytes FROM versions v JOIN pieces p ON p.id = v.piece_id WHERE p.owner = ? AND v.n <> p.head`,
      );
      const each = db
        .prepare(
          `SELECT p.id, octet_length(p.content) + (SELECT SUM(${LONG}) FROM versions v WHERE v.piece_id = p.id) AS bytes FROM pieces p WHERE p.owner = ?`,
        )
        .all(owner)
        .map((r) => [r.id, Number(r.bytes || 0)]);
      return { now: { n: each.length, bytes: each.reduce((n, [, b]) => n + b, 0) - old.bytes }, old, each };
    },
    /** The same note by note, for what a board keeps: [{ id, now, old, had }], had being how many versions came before. */
    sizesEach(owner) {
      const LONG = 'octet_length(v.title) + octet_length(v.content)';
      return db
        .prepare(
          `SELECT p.id, octet_length(p.content) AS here, SUM(${LONG}) AS bytes, SUM(CASE WHEN v.n = p.head THEN 0 ELSE ${LONG} END) AS old, SUM(v.n <> p.head) AS had
             FROM pieces p JOIN versions v ON v.piece_id = p.id WHERE p.owner = ? GROUP BY p.id`,
        )
        .all(owner)
        .map((r) => ({ id: r.id, now: r.here + r.bytes - r.old, old: r.old, had: r.had }));
    },
    /** These notes, and no others, are for their owner alone to read and change, and those in locked for the owner alone to change. */
    hold(owner, ids, locked = []) {
      tx(() => {
        q.letGo.run(owner);
        for (const id of ids) q.hold.run(owner, id, 0);
        for (const id of locked) q.hold.run(owner, id, 1);
      });
    },
    /** What agents may not do with a note: 'read' (nor change), 'change', or ''. */
    heldFrom: (owner, id) => ({ 0: 'read', 1: 'change' })[q.held.get(owner, String(id))?.locked] || '',
    /** Everything not in the bin, for Hetu's graph. */
    all(owner) {
      return q.live.all(owner).map(shape);
    },
    /** Pieces in the bin longer than BIN_DAYS go for good, with their versions. */
    purge() {
      return tx(() => {
        const gone = q.purge.all(now() - BIN_DAYS * 864e5);
        if (seals)
          for (const p of gone) {
            seals.seal(p.owner, thing(p.id), { do: 'gone', by: 'you' });
            seals.cut(p.owner, thing(p.id));
          }
        return gone.length;
      });
    },
    /** Whether a note's versions are as they were signed, or null when nothing is signed here or it's gone. */
    async check(owner, id) {
      const p = q.get.get(owner, id);
      return !seals || !p
        ? null
        : seals.check(
            owner,
            thing(p.id),
            q.whole.all(p.id).map((v) => ({ n: v.n, at: v.at, by: byOf(v.by), salt: v.salt, text: textOf(v) })),
          );
    },
    /** Its entries, and the keys they're signed with: { keys, chains }. A note that's gone for good still has the one that says so. */
    entries(owner, id) {
      const r = seals?.proof([{ email: owner, thing: thing(id) }]);
      return { keys: r?.keys || {}, chains: r?.chains || [] };
    },
  };
  return Object.assign(store, draftCalls(db, { mine, version: (...a) => store.version(...a), Invalid }));
}
