// Style cards (desk/cards/style.js): how pictures should look, plugged by one cord into the Picture and Semantic cards that follow it.
//
// A style has three parts: up to twelve pictures to go by, words for the look, and rules (always, never). They're kept here and not in the
// board, by the pane's id. The pictures are files in DATA_DIR/styles, so they're in the nightly backup, and only their owner can open one.
// A card that's gone for a week takes them with it. A copy in the library has its own files here, as those of `library/<its id>`, which go when it does.
// ai.js asks for a style when a card that follows one runs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MOST, PARTS, REFS, inWords } from '../../desk/cards/style-rules.js';
import { kindOf } from './pictures.js';

const APP = 'style',
  REF_SIZE = 1_000_000,
  GONE = 7 * 24 * 3600_000,
  ID = /^[0-9a-f]{32}$/,
  SHELF = 'library/';

export function makeStyles({ db, dir, desk, now = Date.now, noRoom = () => '' }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_styles (email TEXT NOT NULL, card TEXT NOT NULL, look TEXT NOT NULL, always TEXT NOT NULL, never TEXT NOT NULL, passed TEXT NOT NULL, gone INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_style_refs (id TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_style_refs_card ON desk_style_refs (email, card, at);`);
  const q = {
    card: db.prepare('SELECT look, always, never, passed FROM desk_styles WHERE email = ? AND card = ?'),
    cards: db.prepare(
      "SELECT card, gone FROM desk_styles WHERE email = ? UNION SELECT card, 0 FROM desk_style_refs WHERE email = ? AND substr(card, 1, 8) <> 'library/' AND card NOT IN (SELECT card FROM desk_styles WHERE email = ?)",
    ),
    keep: db.prepare(
      'INSERT INTO desk_styles (email, card, look, always, never, passed, gone) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT DO UPDATE SET look = excluded.look, always = excluded.always, never = excluded.never, passed = excluded.passed',
    ),
    gone: db.prepare('UPDATE desk_styles SET gone = ? WHERE email = ? AND card = ?'),
    drop: db.prepare('DELETE FROM desk_styles WHERE email = ? AND card = ?'),
    refs: db.prepare('SELECT * FROM desk_style_refs WHERE email = ? AND card = ? ORDER BY at, rowid'),
    ref: db.prepare('SELECT * FROM desk_style_refs WHERE id = ? AND email = ?'),
    addRef: db.prepare('INSERT INTO desk_style_refs (id, email, card, kind, size, at) VALUES (?, ?, ?, ?, ?, ?)'),
    dropRef: db.prepare('DELETE FROM desk_style_refs WHERE id = ?'),
    people: db.prepare('SELECT email FROM desk_styles UNION SELECT email FROM desk_style_refs'),
    known: db.prepare('SELECT 1 FROM desk_style_refs WHERE id = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    at = (id) => path.join(dir, id),
    no = (status, error) => ({ status, error });
  const drop = (id) => fs.rmSync(at(id), { force: true }),
    coming = new Map();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.part')) drop(f); // what a restart left half done

  const isHere = (e, card) => desk.list(e).some((b) => b.layout.panes.some((p) => p.id === card && p.app === APP));
  const wordsOf = (e, card) => ({ look: '', always: '', never: '', passed: '', ...q.card.get(e, card) });

  const keep = (e, card, c) => q.keep.run(e, card, c.look, c.always, c.never, c.passed);

  function sweep(e) {
    const cards = q.cards.all(e, e, e);
    if (!cards.length) return;
    const on = new Set(desk.look(e).flatMap((b) => b.layout.panes.filter((p) => p.app === APP).map((p) => p.id)));
    const kept = new Set([...desk.closed.ids(e), ...desk.away.cards(e)]); // it may still come back from its board's closed cards, or with a closed board
    for (const c of cards) {
      if (on.has(c.card)) {
        if (c.gone) q.gone.run(0, e, c.card);
        continue;
      }
      if (!c.gone) {
        keep(e, c.card, wordsOf(e, c.card));
        q.gone.run(now(), e, c.card);
        continue;
      }
      if (kept.has(c.card) || c.gone > now() - GONE) continue;
      for (const r of q.refs.all(e, c.card)) {
        drop(r.id);
        q.dropRef.run(r.id);
      }
      q.drop.run(e, c.card);
    }
  }

  desk.onChange((email) => sweep(who(email)), 'acts');
  /** Once a day, whoever is here: cards gone for a week, and files that are no card's, such as those of a copy that wasn't put on a board after all. */
  function tidy() {
    for (const { email } of q.people.all()) sweep(email);
    for (const f of fs.readdirSync(dir)) if (ID.test(f) && !q.known.get(f)) drop(f);
  }
  tidy();

  /** Everything the card shows. */
  function state(email, card) {
    const e = who(email);
    if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
    return { status: 200, ...wordsOf(e, card), refs: q.refs.all(e, card).map(({ id }) => ({ id })) };
  }
  /** Keep what was written: { look, always, never }, each if it's there. passed: the sum of a text that came in and was used or turned down, so it isn't offered again. here: false for a card whose board is about to be saved. */
  function save(email, card, b, { here = true } = {}) {
    const e = who(email),
      c = wordsOf(e, card);
    if (here && !isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
    for (const k of PARTS)
      if (b?.[k] !== undefined) {
        if (typeof b[k] !== 'string' || b[k].length > MOST[k])
          return no(400, `That part has at most ${MOST[k]} characters.`);
        c[k] = b[k];
      }
    if (b?.passed !== undefined) {
      if (!/^\d{1,7} \d{1,10}$/.test(b.passed)) return no(400, 'That isn’t a sum of a text.');
      c.passed = b.passed;
    }
    keep(e, card, c);
    return { status: 200 };
  }

  const full = (e, card) =>
    q.refs.all(e, card).length + [...coming.values()].filter((x) => x.email === e && x.card === card).length >= REFS
      ? `A style has ${REFS} pictures at most.`
      : '';
  /** One piece of a picture, in order: from is where it goes, whole how large it will be. The last one makes it one of the card's. */
  function addRef(email, card, id, from, whole, bytes) {
    const e = who(email),
      file = at(`${id}.part`);
    if (
      !ID.test(id) ||
      !Number.isInteger(whole) ||
      !(whole > 0) ||
      !Number.isInteger(from) ||
      from < 0 ||
      !bytes.length
    )
      return no(400, 'That isn’t a piece of a picture.');
    if (whole > REF_SIZE) return no(413, 'That picture is too big.');
    for (const [k, c] of coming)
      if (c.at < now() - 10 * 60_000) {
        coming.delete(k);
        drop(`${k}.part`);
      }
    const have = q.ref.get(id, e);
    if (have?.card === card && have.size === whole) return { status: 200, size: whole, done: true }; // its last piece, sent twice
    let c = coming.get(id);
    if (from === 0 && !c) {
      if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
      if (fs.existsSync(at(id))) return no(409, 'That picture is here already.');
      if (full(e, card)) return no(409, full(e, card));
      const none = noRoom(e, whole);
      if (none) return no(409, none);
      if (coming.size >= 30) return no(429, 'Too many pictures at once. Try again in a moment.');
      coming.set(id, (c = { email: e, card, whole, size: 0, at: now() }));
      fs.writeFileSync(file, '', { mode: 0o600 });
    }
    if (!c || c.email !== e || c.card !== card) return no(409, 'Start that picture again.');
    if (from + bytes.length <= c.size) return { status: 200, size: c.size }; // sent twice: its answer got lost
    const fail = (status, error) => {
      coming.delete(id);
      drop(`${id}.part`);
      return no(status, error);
    };
    if (whole !== c.whole || from !== c.size || from + bytes.length > whole)
      return fail(409, 'Start that picture again.');
    fs.appendFileSync(file, bytes);
    c.size += bytes.length;
    if (c.size < whole) return { status: 200, size: c.size };
    const kind = kindOf(startOf(file, 128));
    if (kind !== 'image/jpeg') return fail(400, 'That isn’t a picture Hetu can use.'); // the page sends JPEGs
    fs.renameSync(file, at(id));
    coming.delete(id);
    q.addRef.run(id, e, card, kind, whole, now());
    return { status: 200, size: whole, done: true };
  }
  const startOf = (file, n) => {
    const b = Buffer.alloc(n),
      h = fs.openSync(file, 'r');
    try {
      return b.subarray(0, fs.readSync(h, b, 0, n, 0));
    } finally {
      fs.closeSync(h);
    }
  };
  function dropRef(email, card, id) {
    const e = who(email),
      r = q.ref.get(id, e);
    if (r?.card === card) {
      q.dropRef.run(id);
      drop(id);
    }
    return { status: 200 };
  }
  /** A picture's file, for its owner: { path, size, kind }, or null. */
  function file(email, id) {
    const r = ID.test(id) && q.ref.get(id, who(email));
    return r && fs.existsSync(at(id)) ? { path: at(id), size: r.size, kind: r.kind } : null;
  }

  /** One of its pictures for a request: a file as of() gives it, or null when it isn't there any more. */
  function picture(email, id) {
    const f = file(email, id);
    return f && { ...f, id, starts: startOf(f.path, 12).toString('base64') };
  }
  /** A style for a card that follows it: { look, always, never, files: [{ path, size, kind, starts }] }, or null when there's nothing in it. */
  function of(email, card) {
    const e = who(email),
      files = q.refs
        .all(e, card)
        .map((r) => picture(e, r.id))
        .filter(Boolean),
      w = wordsOf(e, card);
    return files.length || PARTS.some((k) => w[k].trim())
      ? { ...Object.fromEntries(PARTS.map((k) => [k, w[k].trim()])), files }
      : null;
  }
  /** What there is in a style, without opening a file: whether it has words, and any but what's never so (shows), whether it has those (never), and the
   *  bytes of each picture, in order. For what's said before a run (../agents/ai-takes.js), which is asked for often. */
  function brief(email, card) {
    const e = who(email),
      w = wordsOf(e, card),
      shows = !!(w.look.trim() || w.always.trim()),
      never = !!w.never.trim();
    return { words: shows || never, shows, never, sizes: q.refs.all(e, card).map((r) => r.size) };
  }
  const textOf = (email, card) => inWords(wordsOf(who(email), card));

  /** Another copy of some pictures, for a card or a thing in the library. Answers their new ids. */
  const again = (e, card, files) =>
    files.map((f) => {
      const id = crypto.randomBytes(16).toString('hex');
      fs.copyFileSync(f.path, at(id));
      q.addRef.run(id, e, card, f.kind, f.size, now());
      return id;
    });
  const sizeOf = (files) => files.reduce((n, f) => n + f.size, 0);

  /** Copies of these cards' styles for a thing in the library: { styles: { card: { look, always, never, pictures: [id] } } }, or { error }. What it had before makes room for them, and goes with unshelve once the new copy is kept. */
  function shelve(email, item, cards) {
    const e = who(email),
      had = q.refs.all(e, SHELF + item),
      some = cards.map((card) => [card, of(e, card)]).filter(([, s]) => s);
    const none = noRoom(
      e,
      some.reduce((n, [, s]) => n + sizeOf(s.files), -sizeOf(had)),
    );
    if (none) return no(409, none);
    const styles = Object.fromEntries(
      some.map(([card, { files, ...words }]) => [card, { ...words, pictures: again(e, SHELF + item, files) }]),
    );
    return { status: 200, styles };
  }
  /** The pictures of a thing in the library go, but for those of the copy it has now. */
  function unshelve(email, item, styles = {}) {
    const has = new Set(Object.values(styles).flatMap((s) => s.pictures));
    for (const r of q.refs.all(who(email), SHELF + item))
      if (!has.has(r.id)) {
        q.dropRef.run(r.id);
        drop(r.id);
      }
  }
  /** A copy from the library, put on a new card. */
  function put(email, card, s) {
    const e = who(email),
      some = s.pictures.slice(0, REFS),
      files = some
        .filter((x) => ID.test(x))
        .map((id) => file(e, id))
        .filter(Boolean);
    const old = some.filter((x) => !ID.test(x)).map((x) => Buffer.from(x, 'base64')); // the first copies had the pictures written in them
    const none = noRoom(e, sizeOf(files) + old.reduce((n, b) => n + b.length, 0));
    if (none) return no(409, none);
    const r = save(e, card, s, { here: false });
    if (r.status !== 200) return r;
    again(e, card, files);
    for (const b of old) {
      const id = crypto.randomBytes(16).toString('hex');
      fs.writeFileSync(at(id), b, { mode: 0o600 });
      q.addRef.run(id, e, card, kindOf(b), b.length, now());
    }
    return r;
  }
  /** The same style on a new card (copies.js), with pictures of its own. */
  function copy(email, from, card) {
    const e = who(email),
      { passed, ...words } = wordsOf(e, from);
    return put(e, card, { ...words, pictures: q.refs.all(e, from).map((r) => r.id) });
  }
  return { copy, state, save, addRef, dropRef, file, picture, of, brief, textOf, shelve, unshelve, put, tidy };
}
