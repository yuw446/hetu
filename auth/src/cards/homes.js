// Copies of the large files in notes on their owner's own computers, kept by the Hetu client there (../client-go/keep.go). The server keeps its
// own copy of every one of them: nothing here deletes anything, and a computer is never told to delete anything either.
//
// - A computer gets files only after two yeses: the switch at that computer, and a press in Settings behind a fresh check (check.js).
// - It fetches a file for one job of its own, once (clients.js). A file's hash alone gets nobody anything.
// - What comes back is believed for its hashes alone. The pieces service made one for each 4 MB from its own bytes (pieces/src/files.js), and a
//   part that doesn't fit never goes on to a page. A file's name and type come from there too, never from the computer.
// - After a copy, and once a week, a computer is asked for parts picked at random.
// - A part is held whole while it's checked, and there's little memory: only a few at once for everyone, and the others wait in line.
import crypto from 'node:crypto';
import { GUARD, shownAs } from './files.js';
import { ClientTrouble } from '../system/clients.js';

const LEAST = 1024 * 1024,
  AT_ONCE = 3,
  PARTS_ASKED = 2;
const WEEK = 7 * 24 * 3600_000,
  AGAIN = 3600_000,
  FRESH = 5 * 60_000; // between checks, after something went wrong, and how long a list of files is good
const TAKE_MS = 30 * 60_000,
  GIVE_MS = 90_000,
  STUCK_MS = 60_000; // a whole file going there, one part coming back, and a reader that takes nothing
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** One stretch of a file, "bytes=0-99": { from, to }, null for all of it, or false for one that isn't there. As in pieces/src/files.js. */
function stretch(header, size) {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])),
    to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from > to || from >= size ? false : { from, to };
}

/** clients: the paired computers. pieces: { url, token } of the notes. notesFor(email): whether this person has notes there. */
export function makeHomes({ db, clients, pieces = null, notesFor = () => false, fetchImpl = fetch, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_homes (computer TEXT PRIMARY KEY, email TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_home_copies (computer TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, kept INTEGER NOT NULL DEFAULT 0, problem TEXT NOT NULL DEFAULT '',
      tried_at INTEGER NOT NULL, checked_at INTEGER, PRIMARY KEY (computer, hash))`);
  const q = {
    homes: db.prepare('SELECT computer FROM desk_homes WHERE email = ? ORDER BY at, computer'),
    add: db.prepare('INSERT OR IGNORE INTO desk_homes (computer, email, at) VALUES (?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_homes WHERE computer = ? AND email = ?'),
    copies: db.prepare('SELECT * FROM desk_home_copies WHERE computer = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_home_copies (computer, hash, size, kept, problem, tried_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    dropCopy: db.prepare('DELETE FROM desk_home_copies WHERE computer = ? AND hash = ?'),
    dropCopies: db.prepare('DELETE FROM desk_home_copies WHERE computer = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    busy = new Set(),
    lists = new Map();
  const ask = async (e, path) => {
    const r = await fetchImpl(`${pieces.url}/desk/files${path}`, {
      headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': e },
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) {
      await r.body?.cancel();
      throw new Error(`the notes said ${r.status}`);
    }
    return r.json();
  };
  /** Their large files, from the notes: [{ id, hash, size }]. */
  async function large(e) {
    const had = lists.get(e);
    if (had && had.at > now() - FRESH) return had.files;
    const { files } = await ask(e, `?least=${LEAST}`);
    lists.set(e, { at: now(), files });
    return files;
  }
  const partsOf = (e, id) => ask(e, `/${id}/parts`);
  /** Their computers that keep files, or could: [{ id, name, on, offers, allowed }]. One that was removed from Hetu is forgotten here as well. */
  function computers(e) {
    const yes = new Set(q.homes.all(e).map((h) => h.computer)),
      all = clients.keepers(e);
    for (const id of yes)
      if (!all.some((c) => c.id === id)) {
        q.drop.run(id, e);
        q.dropCopies.run(id);
      }
    return all.map((c) => ({ ...c, allowed: yes.has(c.id) })).filter((c) => c.offers || c.allowed);
  }
  const ready = (e, id) => computers(e).some((c) => c.id === id && c.allowed && c.offers && c.on);

  // ---------- parts ----------
  let held = 0;
  const line = [];
  const slot = async () => {
    if (held >= AT_ONCE) await new Promise((go) => line.push(go));
    else held++;
  };
  const free = () => {
    const next = line.shift();
    if (next) next();
    else held--;
  };
  /** Get one part from the first of these computers that has it as it should be, and use it while it's held. */
  async function withPart(e, ids, info, n, use, over = () => false) {
    await slot();
    try {
      let why;
      if (over()) return;
      const size = Math.min(info.part, info.size - n * info.part);
      for (const id of ids) {
        let bytes;
        try {
          bytes = await clients.keep(
            e,
            id,
            { do: 'give', sum: info.hash, size: info.size, part: n },
            { ms: GIVE_MS, takes: { size, fits: (b) => b.length === size && sha(b) === info.parts[n] } },
          );
        } catch (err) {
          if (!(err instanceof ClientTrouble)) throw err;
          why = err;
          continue;
        }
        return await use(bytes);
      }
      throw why || new ClientTrouble('No computer has that file just now.', true);
    } finally {
      free();
    }
  }

  // ---------- copying and checking ----------
  async function check(e, id, info) {
    const left = info.parts.map((_, i) => i);
    for (let i = 0; i < PARTS_ASKED && left.length; i++)
      await withPart(e, [id], info, left.splice(crypto.randomInt(left.length), 1)[0], () => {});
  }
  /** What to do next with one computer: { f, had }, or null. had: it's there, and only has to be checked. */
  async function next(e, id) {
    const files = await large(e),
      rows = new Map(q.copies.all(id).map((c) => [c.hash, c])),
      there = new Set(files.map((f) => f.hash));
    for (const c of rows.values()) if (!there.has(c.hash)) q.dropCopy.run(id, c.hash); // gone from the notes. The copy stays where it is
    const may = (c) => !c?.problem || c.tried_at < now() - AGAIN;
    const f = files.find((x) => !rows.get(x.hash)?.kept && may(rows.get(x.hash)));
    if (f) return { f, had: null };
    const old = files.find((x) => {
      const c = rows.get(x.hash);
      return c?.kept && c.checked_at < now() - WEEK && may(c);
    });
    return old ? { f: old, had: rows.get(old.hash) } : null;
  }
  async function work(e, id) {
    if (busy.has(id) || !ready(e, id)) return;
    busy.add(id);
    try {
      for (let x; ready(e, id) && (x = await next(e, id));) {
        const { f, had } = x,
          put = (kept, problem, checked) => {
            if (q.homes.all(e).some((h) => h.computer === id))
              q.put.run(id, f.hash, f.size, kept ? 1 : 0, problem, now(), checked);
          };
        try {
          const info = await partsOf(e, f.id);
          if (info.hash !== f.hash) throw new ClientTrouble('That file changed meanwhile.', true);
          if (!had) await clients.keep(e, id, { do: 'take', sum: f.hash, size: f.size }, { ms: TAKE_MS, gives: f.id });
          await check(e, id, info);
          put(true, '', now());
        } catch (err) {
          if (!ready(e, id)) return; // it went away: from the start again when it's back
          const own = err instanceof ClientTrouble;
          if (!own) console.error('homes:', String(err.message || err));
          put(
            !!had && (!own || err.offline),
            own ? err.message : 'Hetu couldn’t read that file just now.',
            had?.checked_at ?? null,
          ); // a copy that isn't as it should be comes again
        }
      }
    } catch (err) {
      console.error('homes:', String(err.message || err));
    } finally {
      busy.delete(id);
    }
  }
  /** Go on with this person's computers. Each says every minute that it's there, and that's when. */
  const goOn = (email) => {
    const e = who(email);
    if (pieces?.url && pieces?.token && notesFor(e)) for (const c of computers(e)) if (c.allowed) void work(e, c.id);
  };
  clients.onBack(goOn);

  // ---------- for the computer ----------
  /** The file of a job that asks this computer to take one, once, and no more of it once the job is over. Resolves to a fetch Response to pass on, or { status, error }. */
  async function hand(row, job, signal) {
    const got = clients.handed(row, job);
    if (!got) return { status: 404, error: 'Nobody waits for that any more.' };
    try {
      const r = await fetchImpl(`${pieces.url}/desk/files/${got.file}`, {
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': row.email },
        signal: AbortSignal.any([got.signal, AbortSignal.timeout(TAKE_MS), ...(signal ? [signal] : [])]),
      });
      if (r.status === 200) return r;
      await r.body?.cancel();
    } catch {
      /* said below */
    }
    return { status: 502, error: 'The file can’t be reached just now.' };
  }

  // ---------- for the desk ----------
  /** Show a file whose bytes aren't on the server, or a stretch of it, from the computers that keep it. */
  async function give(req, res, email, id) {
    const e = who(email),
      say = (status, error) => {
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...GUARD,
        });
        res.end(JSON.stringify({ error }));
      };
    let info;
    try {
      info = await partsOf(e, id);
    } catch {
      return say(404, 'That file is gone.');
    }
    const has = computers(e).filter((c) => c.allowed && q.copies.all(c.id).some((x) => x.hash === info.hash && x.kept));
    if (!has.length) return say(404, 'That file is gone.');
    const on = has.filter((c) => c.on && c.offers).map((c) => c.id),
      names = has.map((c) => c.name).join(' and ');
    if (!on.length)
      return say(503, `This file is on ${names}. Open Hetu’s app there, and check that the computer is awake.`);
    const some = stretch(req.headers.range, info.size);
    if (some === false) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}`, ...GUARD });
      return res.end();
    }
    const { from, to } = some || { from: 0, to: info.size - 1 },
      gone = () => res.destroyed;
    try {
      for (let n = Math.floor(from / info.part); n * info.part <= to && !gone(); n++) {
        await withPart(
          e,
          on,
          info,
          n,
          async (bytes) => {
            if (gone()) return;
            if (!res.headersSent)
              res.writeHead(some ? 206 : 200, {
                'Cache-Control': 'private, no-cache',
                ...GUARD,
                ...shownAs(info.headers['content-type'], info.headers['content-disposition']),
                ETag: `"${info.hash.slice(0, 32)}"`,
                'Accept-Ranges': 'bytes',
                'Content-Length': to - from + 1,
                ...(some ? { 'Content-Range': `bytes ${from}-${to}/${info.size}` } : {}),
              });
            const start = n * info.part,
              some2 = bytes.subarray(Math.max(0, from - start), to - start + 1);
            await new Promise((go) => {
              const stuck = setTimeout(() => res.destroy(), STUCK_MS),
                done = () => {
                  clearTimeout(stuck);
                  res.off('close', done);
                  go();
                };
              res.once('close', done);
              res.write(some2, done);
            });
          },
          gone,
        );
      }
      if (!gone()) res.end();
    } catch (err) {
      if (!(err instanceof ClientTrouble)) console.error('homes:', String(err.message || err));
      if (res.headersSent) res.destroy();
      else say(503, `This file is on ${names}, and couldn’t be fetched from there just now.`); // cut off, so nobody takes half a file for all of it
    }
  }
  /** For Settings, Storage: { files: { n, bytes }, computers }, or null when there's nothing to say. */
  async function details(email) {
    const e = who(email);
    if (!pieces?.url || !pieces?.token || !notesFor(e)) return null;
    let files;
    try {
      files = await large(e);
    } catch {
      return null;
    }
    const there = new Set(files.map((f) => f.hash));
    return {
      files: { n: files.length, bytes: files.reduce((n, f) => n + f.size, 0) },
      computers: computers(e).map((c) => {
        const rows = q.copies.all(c.id).filter((x) => there.has(x.hash)),
          kept = rows.filter((x) => x.kept);
        return {
          ...c,
          n: kept.length,
          bytes: kept.reduce((n, x) => n + x.size, 0),
          checkedAt: kept.length ? Math.min(...kept.map((x) => x.checked_at)) : null,
          problem: rows.find((x) => x.problem)?.problem || '',
        };
      }),
    };
  }
  /** Let a computer get their files, or no more of them. What it has by then stays there. */
  async function set(email, computer, on) {
    const e = who(email),
      c = notesFor(e) && computers(e).find((x) => x.id === computer);
    if (!c || (on && !c.offers))
      return { status: 404, error: 'That computer doesn’t keep files. Switch it on in the Hetu app there first.' };
    if (on) {
      q.add.run(computer, e, now());
      goOn(e);
    } else {
      q.drop.run(computer, e);
      q.dropCopies.run(computer);
      clients.keepNoMore(computer, 'Switched off in Settings.');
    }
    return { status: 200, home: await details(e) };
  }
  return { hand, give, details, set, goOn, held: () => held };
}
