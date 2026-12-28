// One picture of a File card's .blend, rendered with Blender on the owner's own Mac (../client/CONTRACT.md, "One picture of a file"). A press
// on the card asks for it, someone at the Mac says yes, and the picture becomes a note of its own, which the desk shows beside the card.
//
// - A file can attack Blender itself, and a save keeps what's hostile. So only a file is rendered that its owner picked on a card, or that came back
//   from Blender after such a one was opened (own). One from an agent, a board file or anywhere else isn't, and neither is one from before this was here.
// - Not for a card that no AI may read (closed): its picture would be a new note that isn't marked.
// - What comes back counts for the one job, is checked to be a JPEG of a plain size, and is used once.
import crypto from 'node:crypto';
import { onlyFile, endOf } from '../../desk/cards/file-kinds.js';
import { fileMark } from '../../desk/notes/markdown.js';
import { ClientTrouble } from '../system/clients.js';
import { kindOf, sizeOf } from './pictures.js';

const FETCH_MS = 4 * 60_000,
  KEPT = 7 * 24 * 3600_000,
  HOUR_MOST = 20,
  WIDEST = 3840;
const GOING = ['asking', 'rendering'];

/** ask: how opened.js reaches the notes: { json(email, path, method, body), call(email, path, options), facts(email, file), idOf(href) }. */
export function makeRendered({ db, clients, ask, by, noRoom, closed, trail, now, most, onEnd = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_own_files (email TEXT NOT NULL, file TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, file));
    CREATE TABLE IF NOT EXISTS desk_rendered (
    job TEXT PRIMARY KEY, email TEXT NOT NULL, computer TEXT NOT NULL, note TEXT NOT NULL, name TEXT NOT NULL, file TEXT NOT NULL, sum TEXT NOT NULL,
    state TEXT NOT NULL,                 -- asking, rendering, done or ended
    problem TEXT NOT NULL DEFAULT '', began_at INTEGER NOT NULL, done_at INTEGER, given INTEGER NOT NULL DEFAULT 0,
    picture TEXT NOT NULL DEFAULT '',    -- the note with the picture
    held TEXT NOT NULL DEFAULT '',       -- and the file in it
    placed INTEGER NOT NULL DEFAULT 0)   -- a page of the desk has shown it`);
  db.prepare(
    "UPDATE desk_rendered SET state = 'ended', problem = 'Hetu restarted meanwhile. Render it again.' WHERE state IN ('asking', 'rendering')",
  ).run();
  const q = {
    own: db.prepare('INSERT OR IGNORE INTO desk_own_files (email, file, at) VALUES (?, ?, ?)'),
    isOwn: db.prepare('SELECT 1 FROM desk_own_files WHERE email = ? AND file = ?'),
    add: db.prepare(
      "INSERT INTO desk_rendered (job, email, computer, note, name, file, sum, state, began_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'asking', ?)",
    ),
    get: db.prepare('SELECT * FROM desk_rendered WHERE job = ?'),
    last: db.prepare(
      'SELECT * FROM desk_rendered WHERE email = ? AND note = ? ORDER BY began_at DESC, rowid DESC LIMIT 1',
    ),
    shown: db.prepare(
      "SELECT * FROM desk_rendered WHERE email = ? AND note = ? AND state = 'done' ORDER BY done_at DESC, rowid DESC LIMIT 1",
    ),
    going: db.prepare("SELECT * FROM desk_rendered WHERE email = ? AND state IN ('asking', 'rendering')"),
    since: db.prepare('SELECT count(*) AS n FROM desk_rendered WHERE email = ? AND began_at > ?'),
    begins: db.prepare("UPDATE desk_rendered SET state = 'rendering' WHERE job = ? AND state = 'asking'"),
    end: db.prepare(
      "UPDATE desk_rendered SET state = 'ended', problem = ? WHERE job = ? AND state IN ('asking', 'rendering')",
    ),
    done: db.prepare(
      "UPDATE desk_rendered SET state = 'done', picture = ?, held = ?, done_at = ? WHERE job = ? AND state = 'rendering'",
    ),
    given: db.prepare('UPDATE desk_rendered SET given = 1 WHERE job = ? AND given = 0'),
    placed: db.prepare(
      "UPDATE desk_rendered SET placed = 1 WHERE job = ? AND email = ? AND state = 'done' AND placed = 0",
    ),
    // The last picture of each file stays known, so that the next one becomes its next version.
    old: db.prepare(
      "DELETE FROM desk_rendered WHERE began_at < ? AND state IN ('ended', 'done') AND rowid NOT IN (SELECT max(rowid) FROM desk_rendered WHERE state = 'done' GROUP BY email, note)",
    ),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error });
  /** This person picked this file on a card, in the desk itself. */
  const own = (email, file) => {
    if (!/^[0-9a-f]{16}$/.test(String(file ?? ''))) return no(400, 'Send { "file": "<id>" }.');
    q.own.run(who(email), file, now());
    return { status: 200 };
  };
  const isOwn = (email, file) => !!q.isOwn.get(who(email), file);
  /** A save came back from Blender: it's as much its owner's as the file that was opened. */
  const saved = (email, from, to) => {
    if (isOwn(email, from)) own(email, to);
  };

  const shape = (r) =>
    r && {
      job: r.job,
      state: r.state,
      computer: clients.nameOf(r.email, r.computer),
      problem: r.problem,
      at: r.done_at,
      picture: r.picture,
      name: pictureOf(r.name),
      placed: !!r.placed,
    };
  const pictureOf = (name) => `${name.replace(/\.blend$/i, '')} render.jpg`;
  const macs = (e) => clients.list(e, 'still').filter((o) => !o.id.startsWith('any/'));
  /**
   * For the card: { to, now, why }. to: which computers render it. why, when none can: 'closed', 'other' (its owner didn't pick it), 'pair' (the computer
   * may not render yet), 'old' (its Blender is) or 'away'. opens: the computers whose Blender opens it. file: the one that is on the card.
   */
  function of(email, note, file, opens) {
    const e = who(email),
      all = macs(e),
      to = all.filter((o) => o.on).map(({ id, name }) => ({ id, name }));
    const why = closed(e, note)
      ? 'closed'
      : !isOwn(e, file)
        ? 'other'
        : to.length
          ? ''
          : !all.length
            ? 'pair'
            : all.some((o) => opens.some((x) => x.on && x.id === o.id))
              ? 'old'
              : 'away';
    return { to: why ? [] : to, now: shape(q.last.get(e, String(note))) ?? null, ...(why ? { why } : {}) };
  }

  /** Someone pressed Render. It answers at once; the card asks how it goes. */
  async function start(email, { note, to } = {}) {
    const e = who(email),
      [computer, program] = String(to ?? '').split('/');
    if (program !== 'blender' || !/^[A-Za-z0-9]{4,64}$/.test(String(note ?? '')))
      return no(400, 'Send { "note": "<id>", "to": "<computer>/blender" }.');
    q.old.run(now() - KEPT);
    const under = () =>
      q.going.all(e).length ? no(409, 'A render is under way already. Wait for it, or stop it.') : null;
    if (under()) return under();
    if (q.since.get(e, now() - 3600_000).n >= HOUR_MOST)
      return no(429, `${HOUR_MOST} renders an hour is the most. Try again later.`);
    const r = await ask.json(e, `notes/${note}`),
      f = r.status === 200 && !r.note?.binned && onlyFile(r.note?.body),
      file = f && ask.idOf(f.href);
    if (r.status === 502) return no(502, 'Notes can’t be reached just now.');
    if (!file) return no(404, 'That file is gone.');
    if (endOf(f.name) !== 'blend') return no(400, 'Only .blend files can be rendered.');
    if (!isOwn(e, file)) return no(403, 'Only a file you picked yourself can be rendered.');
    if (closed(e, note)) return no(403, 'A private card’s file isn’t rendered, since its picture wouldn’t be private.');
    const { size, sum } = await ask.facts(e, file);
    if (!(size > 0) || !sum) return no(502, 'The file can’t be reached just now.');
    if (size > most) return no(413, `Files up to ${most >> 20} MB can be rendered.`);
    if (under()) return under(); // pressed twice
    const job = crypto.randomBytes(12).toString('hex');
    trail.act({ do: 'file-render-asked', who: e, computer, job, piece: note, file, sum });
    q.add.run(job, e, computer, note, f.name, file, sum, now());
    clients
      .hand(
        e,
        `${computer}/${program}`,
        job,
        { name: f.name, size, sum, by: by(e, note, f.name) },
        { engine: 'still', onBegins: () => q.begins.run(job) },
      )
      .then((text) => keep(q.get.get(job), Buffer.from(text, 'base64')))
      .catch((err) => {
        const known = err instanceof ClientTrouble;
        if (!known) console.error('render:', err);
        const begun = q.get.get(job)?.state === 'rendering'; // a no at the computer needs no word of its own
        if (q.end.run(known ? err.message : 'The picture couldn’t be kept just now.', job).changes && begun)
          onEnd(e, 'failed', { note });
      });
    return { status: 200, render: shape(q.get.get(job)) };
  }

  /** The picture is here: it goes into a note, or becomes the next version of the one before, if that still is what Hetu made of it. */
  async function keep(r, bytes) {
    const at = sizeOf(bytes),
      stop = (text) => {
        throw new ClientTrouble(text);
      };
    if (kindOf(bytes) !== 'image/jpeg' || !at || !(at.w > 0 && at.h > 0) || Math.max(at.w, at.h) > WIDEST)
      stop('What came back isn’t a picture Hetu takes, so it wasn’t kept.');
    const full = await noRoom(r.email, bytes.length);
    if (full) stop(full);
    const name = pictureOf(r.name),
      begun = await ask.json(r.email, 'files', 'POST', { name, size: bytes.length });
    if (begun.status !== 201) stop(begun.error || 'The picture couldn’t be kept just now.');
    const got = await ask.call(r.email, `files/uploads/${begun.id}?at=0`, {
        method: 'PUT',
        body: bytes,
        headers: { 'content-type': 'application/octet-stream', 'x-part-size': String(bytes.length) },
      }),
      f = got.ok && (await got.json()).file;
    if (!f) stop('The picture couldn’t be kept just now.');
    const body = fileMark({ name, href: f.url, shown: true }),
      before = q.shown.get(r.email, r.note);
    // Anything may have changed while it rendered.
    if (!GOING.includes(q.get.get(r.job)?.state)) return;
    if (closed(r.email, r.note)) stop('The card became private meanwhile, so its picture wasn’t kept.');
    let picture = '';
    if (before) {
      const n = await ask.json(r.email, `notes/${before.picture}`),
        has = n.status === 200 && !n.note?.binned && onlyFile(n.note.body);
      if (has && ask.idOf(has.href) === before.held && !closed(r.email, before.picture)) {
        const put = await ask.json(r.email, `notes/${before.picture}`, 'PUT', {
          title: n.note.title,
          body,
          version: n.note.version,
        });
        if (put.status === 200) picture = before.picture;
      }
    }
    if (!picture) {
      const made = await ask.json(r.email, 'notes', 'POST', { title: name, body });
      if (made.status !== 201) stop('The picture couldn’t be kept just now.');
      picture = made.note.id;
    }
    q.done.run(picture, f.id, now(), r.job);
    onEnd(r.email, 'done', { note: r.note });
    trail.tell({ do: 'file-rendered', who: r.email, computer: r.computer, job: r.job, piece: picture, file: f.id });
  }

  function stop(email, job) {
    const r = q.get.get(String(job));
    if (!r || r.email !== who(email)) return no(404, 'That isn’t being rendered.');
    if (q.end.run('', r.job).changes) clients.unhand(r.job);
    return { status: 200, render: shape(q.get.get(r.job)) };
  }
  /** These notes' cards were just marked as sensitive. */
  function marked(email, notes) {
    for (const r of q.going.all(who(email)))
      if (
        notes.includes(r.note) &&
        q.end.run('The card was marked as sensitive, so its render was stopped.', r.job).changes
      )
        clients.unhand(r.job);
  }
  /** A page of the desk is about to show the picture beside the card. Only the first one hears yes. */
  const place = (email, job) =>
    q.placed.run(String(job), who(email)).changes ? { status: 200 } : no(409, 'It’s on the board already.');
  /** The job's file, once: null when this isn't one of these, or as opened.js gives one. */
  async function give(row, job) {
    const r = q.get.get(job);
    if (!r) return null;
    const right = r.computer === row.id && r.email === row.email && GOING.includes(r.state); // the word of the yes may come after this
    if (!right || now() - r.began_at > 2 * FETCH_MS || !q.given.run(job).changes)
      return no(404, 'Nobody waits for that any more.');
    try {
      const got = await ask.call(r.email, `files/${r.file}`, { ms: 10 * 60_000 });
      if (got.status === 200) return got;
      await got.body?.cancel();
    } catch {}
    return no(502, 'The file can’t be reached just now.');
  }
  return { own, saved, of, start, stop, marked, place, give };
}
