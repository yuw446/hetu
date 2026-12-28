// Files of File cards that are open in a program on a person's own computer (../client/CONTRACT.md, "Files in programs"). A press on
// the card hands one file to one computer, after a yes there; each save comes back as the next version of that card's note, and
// nothing else can. The computer holds the rules that protect it (client-go/open.go). These protect Hetu: a computer's token could be
// stolen, so with it someone gets the file of a job that was just begun, once, and adds versions to that one note.
import crypto from 'node:crypto';
import { onlyFile, endOf } from '../../desk/cards/file-kinds.js';
import { fileMark } from '../../desk/notes/markdown.js';
import { ClientTrouble } from '../system/clients.js';
import { unread } from '../boards/unread.js';
import { makeRendered } from './rendered.js';

const MB = 1 << 20,
  DAY = 24 * 3600_000;
export const PART = 4 * MB; // the same as pieces/src/files.js, and nginx's limit for these addresses
const EACH = 200 * MB,
  ALL = 1024 * MB,
  SAVES = 50,
  OPEN = 5,
  HOUR_MOST = 20;
const FETCH_MS = 4 * 60_000,
  CALL_MS = 60_000,
  KEPT = 7 * DAY;
/** Which files each program may get, and whether its saves come back. The Hetu client has the same list, and goes by its own. */
export const PROGRAMS = {
  blender: { name: 'Blender', ends: ['blend'], back: true },
  preview: { name: 'Preview', ends: ['png', 'jpg', 'jpeg'], back: true },
  prusaslicer: { name: 'PrusaSlicer', ends: ['stl'], back: false },
  orcaslicer: { name: 'OrcaSlicer', ends: ['stl'], back: false },
  bambustudio: { name: 'Bambu Studio', ends: ['stl'], back: false },
};
/** Whether a file's first bytes are what its name says. A .blend may be packed: zstd since 3.0, gzip before. */
export function fits(end, b) {
  const is = (...x) => x.every((v, i) => b[i] === v);
  if (end === 'blend') return b.toString('latin1', 0, 7) === 'BLENDER' || is(0x28, 0xb5, 0x2f, 0xfd) || is(0x1f, 0x8b);
  if (end === 'png') return is(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (end === 'jpg' || end === 'jpeg') return is(0xff, 0xd8, 0xff);
  return false;
}

export function makeOpened({
  db,
  clients,
  by = () => null,
  pieces = null,
  noRoom = async () => '',
  desk = null,
  closed = (e, note) => !!desk && unread(desk, e).notes.has(note), // whether it's a private card's
  fetchImpl = fetch,
  trail,
  now = Date.now,
  onRendered = () => {},
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_opened (
    job TEXT PRIMARY KEY, email TEXT NOT NULL, computer TEXT NOT NULL, program TEXT NOT NULL, note TEXT NOT NULL, name TEXT NOT NULL,
    file TEXT NOT NULL,                  -- the file on the card as this job last knew it
    state TEXT NOT NULL,                 -- asking, open or ended
    problem TEXT NOT NULL DEFAULT '', began_at INTEGER NOT NULL, given INTEGER NOT NULL DEFAULT 0,
    saves INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, saved_at INTEGER, last TEXT NOT NULL DEFAULT '', crossed INTEGER NOT NULL DEFAULT 0)`);
  // Nobody waits any more for a yes that was asked for before a restart.
  db.prepare(
    "UPDATE desk_opened SET state = 'ended', problem = 'Hetu restarted meanwhile. Open it again.' WHERE state = 'asking'",
  ).run();
  const q = {
    add: db.prepare(
      "INSERT INTO desk_opened (job, email, computer, program, note, name, file, state, began_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'asking', ?)",
    ),
    get: db.prepare('SELECT * FROM desk_opened WHERE job = ?'),
    last: db.prepare(
      'SELECT * FROM desk_opened WHERE email = ? AND note = ? ORDER BY began_at DESC, rowid DESC LIMIT 1',
    ),
    going: db.prepare("SELECT * FROM desk_opened WHERE email = ? AND state != 'ended'"),
    since: db.prepare('SELECT count(*) AS n FROM desk_opened WHERE email = ? AND began_at > ?'),
    state: db.prepare("UPDATE desk_opened SET state = ?, problem = ? WHERE job = ? AND state != 'ended'"),
    given: db.prepare('UPDATE desk_opened SET given = 1 WHERE job = ? AND given = 0'),
    saved: db.prepare(
      "UPDATE desk_opened SET file = ?, saves = saves + 1, bytes = bytes + ?, saved_at = ?, last = ?, crossed = max(crossed, ?), problem = '' WHERE job = ?",
    ),
    trouble: db.prepare("UPDATE desk_opened SET problem = ? WHERE job = ? AND state = 'open'"),
    old: db.prepare("DELETE FROM desk_opened WHERE state = 'ended' AND began_at < ?"),
  };
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error });
  const coming = new Map(); // job → { sha, size, upload, got }: a save on its way. In memory: after a restart it begins again
  const busy = new Set();
  const call = (email, path, { ms = CALL_MS, headers = {}, ...o } = {}) =>
    fetchImpl(`${pieces.url}/desk/${path}`, {
      ...o,
      headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': email, ...headers },
      signal: AbortSignal.timeout(ms),
    });
  const asJson = async (email, path, method = 'GET', body = undefined) => {
    try {
      const r = await call(email, path, {
        method,
        ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
      });
      return { status: r.status, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { status: 502 };
    }
  };
  const idOf = (href) => /^\/desk\/files\/([0-9a-f]{16})\//.exec(href || '')?.[1] || null;
  /** How large a file is, and the start of its SHA-256. */
  async function facts(email, file) {
    try {
      const h = await call(email, `files/${file}`, { headers: { range: 'bytes=0-0' } });
      await h.body?.cancel();
      return {
        size: Number(/\/(\d+)$/.exec(h.headers.get('content-range') || '')?.[1]),
        sum: /^"([0-9a-f]{32})"$/.exec(h.headers.get('etag') || '')?.[1] || '',
      };
    } catch {
      return { size: 0, sum: '' };
    }
  }
  const renders = makeRendered({
    db,
    clients,
    ask: { json: asJson, call, facts, idOf },
    by,
    noRoom,
    closed,
    trail,
    now,
    most: EACH,
    onEnd: onRendered,
  });
  function end(r, problem = '') {
    if (!q.state.run('ended', problem, r.job).changes) return;
    coming.delete(r.job);
    clients.letGo(r.computer, r.job);
    trail.tell({ do: 'file-closed', who: r.email, computer: r.computer, job: r.job });
  }
  /** A job that's still good, or null. It lasts a day. */
  function good(r) {
    if (!r || r.state === 'ended') return null;
    if (!clients.has(r.email, r.computer)) {
      end(r, 'That computer was removed from Hetu.');
      return null;
    }
    if (now() - r.began_at > DAY) {
      end(r, 'It was open for a day, so its saves don’t come back any more. Open it again.');
      return null;
    }
    return r;
  }

  const shape = (r) =>
    r && {
      job: r.job,
      state: r.state,
      program: PROGRAMS[r.program].name,
      back: PROGRAMS[r.program].back,
      computer: clients.nameOf(r.email, r.computer),
      saves: r.saves,
      at: r.saved_at,
      crossed: !!r.crossed,
      problem: r.problem,
      file: r.file,
    };
  /** For a card: where its file could be opened, and what is going on with it. */
  function of(email, note, name = '', file = '') {
    const e = who(email),
      end = endOf(String(name)),
      last = q.last.get(e, String(note));
    good(last);
    const to = clients
      .list(e, 'open')
      .map((o) => ({ ...o, program: o.id.slice(o.id.indexOf('/') + 1) }))
      .filter((o) => PROGRAMS[o.program]?.ends.includes(end))
      .map(({ id, name, on }) => ({ id, name, on }));
    return {
      status: 200,
      to,
      now: shape(last && q.get.get(last.job)) ?? null,
      ...(to.some((x) => x.on) ? {} : { why: missing(e, end, to) }),
      ...(end === 'blend' ? { render: renders.of(e, note, file, to) } : {}),
    };
  }
  /**
   * Why a file can't be opened in a program just now, for the grey button: { is, computer, programs }. is: 'away', a program is switched on
   * where nothing is connected; 'off', none is switched on; 'pair', the computer was paired before it could open files; 'none', no Mac has
   * the Hetu app. Null when no program gets such a file.
   */
  function missing(email, end, to) {
    const programs = Object.values(PROGRAMS)
        .filter((p) => p.ends.includes(end))
        .map((p) => p.name),
      macs = clients.pairedFor(email, 'open').filter((r) => r.may || r.system.startsWith('macOS')),
      best = (all) => all.find((r) => r.on) || all[0],
      able = best(macs.filter((r) => r.may));
    if (!programs.length) return null;
    if (to.length) return { is: 'away', computer: clients.nameOf(email, to[0].id.split('/')[0]), programs };
    if (able) return { is: able.on ? 'off' : 'away', computer: able.name, programs };
    return { is: macs.length ? 'pair' : 'none', computer: best(macs)?.name ?? '', programs };
  }

  /** Someone pressed "Open in". It answers at once; the card asks how it goes. */
  async function start(email, { note, to } = {}) {
    const e = who(email),
      [computer, program] = String(to ?? '').split('/'),
      p = Object.hasOwn(PROGRAMS, program ?? '') ? PROGRAMS[program] : null;
    if (!pieces || !p || !/^[A-Za-z0-9]{4,64}$/.test(String(note ?? '')))
      return no(400, 'Send { "note": "<id>", "to": "<computer>/<program>" }.');
    q.old.run(now() - KEPT);
    for (const r of q.going.all(e)) good(r);
    const going = q.going.all(e);
    if (going.some((r) => r.note === note)) return no(409, 'It’s open already. End that first.');
    if (going.length >= OPEN) return no(409, `${OPEN} files are open in programs already. End one first.`);
    if (q.since.get(e, now() - 3600_000).n >= HOUR_MOST)
      return no(429, `${HOUR_MOST} files an hour is the most. Try again later.`);
    const r = await asJson(e, `notes/${note}`),
      f = r.status === 200 && !r.note?.binned && onlyFile(r.note?.body),
      file = f && idOf(f.href);
    if (!file)
      return no(
        r.status === 502 ? 502 : 404,
        r.status === 502 ? 'Notes can’t be reached just now.' : 'That file is gone.',
      );
    const kind = endOf(f.name);
    if (!p.ends.includes(kind)) return no(400, `${p.name} doesn’t get .${kind} files from Hetu.`);
    const { size, sum } = await facts(e, file);
    if (!(size > 0) || !sum) return no(502, 'The file can’t be reached just now.');
    if (size > EACH) return no(413, `Files up to ${EACH / MB} MB can be opened in a program.`);
    if (q.going.all(e).some((x) => x.note === note)) return no(409, 'It’s open already. End that first.'); // pressed twice
    const job = crypto.randomBytes(12).toString('hex');
    trail.act({ do: 'file-opened', who: e, computer, program, job, piece: note, file, sum });
    q.add.run(job, e, computer, program, note, f.name, file, now());
    clients.hand(e, `${computer}/${program}`, job, { name: f.name, size, sum, by: by(e, note, f.name) }).then(
      () => q.state.run(p.back ? 'open' : 'ended', '', job),
      (err) => {
        const own = err instanceof ClientTrouble;
        if (!own) console.error('open in:', err);
        q.state.run('ended', own ? err.message : 'It couldn’t be opened just now.', job);
      },
    );
    return { status: 200, now: shape(q.get.get(job)) };
  }

  function stop(email, job) {
    const r = q.get.get(String(job));
    if (!r || r.email !== who(email)) return no(404, 'That isn’t open.');
    if (r.state === 'asking') clients.unhand(r.job);
    end(r);
    return { status: 200, now: shape(q.get.get(r.job)) };
  }

  /** These notes' cards were just marked as sensitive (locks.js): what was open without the check ends. */
  function marked(email, notes) {
    renders.marked(email, notes);
    for (const r of q.going.all(who(email))) {
      if (!notes.includes(r.note)) continue;
      if (r.state === 'asking') clients.unhand(r.job);
      end(r, 'The card was marked as sensitive, so saves don’t come back any more. Open it again.');
    }
  }

  // ---------- for the computer ----------
  const theirs = (row, job) => {
    const r = q.get.get(job);
    return r && r.computer === row.id && r.email === row.email ? good(r) : null;
  };
  /** The job's file, once. Resolves to a fetch Response to pass on, or { status, error }. */
  async function give(row, job) {
    const one = await renders.give(row, job);
    if (one) return one;
    const r = theirs(row, job);
    if (!r || now() - r.began_at > FETCH_MS || !q.given.run(r.job).changes)
      return no(404, 'Nobody waits for that any more.');
    try {
      const got = await call(r.email, `files/${r.file}`, { ms: 10 * 60_000 });
      if (got.status === 200) return got;
      await got.body?.cancel();
    } catch {}
    return no(502, 'The file can’t be reached just now.');
  }
  /** Why no part of a save is read now, or null. A save can be here before the word that the file is open: it comes again a bit later. */
  function awaits(row, job) {
    const r = theirs(row, job);
    if (!r || !PROGRAMS[r.program].back) return no(404, 'Nobody waits for that any more.');
    return r.state === 'open' ? null : no(503, 'It isn’t open yet.');
  }
  /**
   * One part of a save: at, where it goes; size and sha, the whole save's. Answers { got } or, after the last one, { done: true }. 409 with
   * got: go on from there. 404: the job is over, and nothing more is taken. 503: it isn't open yet.
   */
  async function take(row, job, { at, size, sha }, body) {
    const not = awaits(row, job),
      r = theirs(row, job);
    if (not) return not;
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > EACH ||
      !/^[0-9a-f]{64}$/.test(sha ?? '') ||
      !Number.isSafeInteger(at) ||
      at < 0
    )
      return no(400, 'Say how big it is, its SHA-256 and where this part goes.');
    if (r.last === sha) return { status: 200, done: true }; // the answer to its last part got lost
    if (busy.has(job)) return no(409, 'One part at a time.');
    busy.add(job);
    const refuse = (status, error) => {
      coming.delete(job);
      q.trouble.run(error, job);
      return no(status, error);
    };
    try {
      let c = coming.get(job);
      if (at === 0) {
        if (r.saves >= SAVES || r.bytes + size > ALL) {
          end(r, `It was saved ${r.saves} times, which is as much as comes back at once. Open it again.`);
          return no(404, 'That was the most.');
        }
        if (!fits(endOf(r.name), body))
          return refuse(400, `The last save isn’t a .${endOf(r.name)} file, so it wasn’t kept.`);
        const none = await noRoom(r.email, size);
        if (none) return refuse(413, none);
        const b = await asJson(r.email, 'files', 'POST', { name: r.name, size });
        if (b.status !== 201)
          return refuse(b.status === 502 ? 502 : 413, b.error || 'The last save couldn’t be kept just now.');
        c = { sha, size, upload: b.id, got: 0, hash: crypto.createHash('sha256') };
        coming.set(job, c);
      }
      if (!c || c.sha !== sha || c.size !== size || c.got !== at)
        return { status: 409, error: 'That isn’t the next part.', got: c?.sha === sha && c.size === size ? c.got : 0 };
      if (body.length !== Math.min(PART, size - at)) return no(400, 'That part has the wrong size.');
      let p;
      try {
        const got = await call(r.email, `files/uploads/${c.upload}?at=${at}`, {
          method: 'PUT',
          body,
          headers: { 'content-type': 'application/octet-stream', 'x-part-size': String(body.length) },
        });
        p = { status: got.status, ...(await got.json().catch(() => ({}))) };
      } catch {
        p = { status: 502 };
      }
      if (p.status !== 200) {
        coming.delete(job);
        return no(502, 'It couldn’t be kept just now.');
      } // the client begins it again
      c.hash.update(body);
      c.got += body.length;
      if (c.got < size) return { status: 200, got: c.got };
      coming.delete(job);
      if (c.hash.digest('hex') !== sha || !p.file) return no(502, 'It didn’t arrive whole.');
      return await keep(r, p.file, sha, size);
    } finally {
      busy.delete(job);
    }
  }
  async function keep(r, f, sha, size) {
    for (let tries = 0; tries < 4; tries++) {
      const n = await asJson(r.email, `notes/${r.note}`);
      if (n.status === 502) return no(502, 'It couldn’t be kept just now.');
      const was = n.status === 200 && !n.note?.binned && onlyFile(n.note.body);
      if (!was) {
        end(r, 'The card’s file is gone or in the bin, so the last save wasn’t kept.');
        return no(404, 'The card’s file is gone.');
      }
      if (!theirs({ id: r.computer, email: r.email }, r.job)) return no(404, 'Nobody waits for that any more.'); // ended while this came
      const done = await asJson(r.email, `notes/${r.note}`, 'PUT', {
        title: n.note.title,
        body: fileMark({ name: r.name, href: f.url, shown: f.kind === 'image' }),
        version: n.note.version,
        from: { run: r.job, program: PROGRAMS[r.program].name },
      });
      if (done.status === 409) continue;
      if (done.status !== 200) return no(502, 'It couldn’t be kept just now.');
      renders.saved(r.email, r.file, f.id);
      q.saved.run(f.id, size, now(), sha, idOf(was.href) === r.file ? 0 : 1, r.job);
      trail.tell({
        do: 'file-saved',
        who: r.email,
        computer: r.computer,
        program: r.program,
        job: r.job,
        piece: r.note,
        file: f.id,
        sum: sha.slice(0, 32),
        size,
      });
      return { status: 200, done: true };
    }
    return no(502, 'It couldn’t be kept just now.');
  }
  /** A computer ended one, by a press there or by itself. why: in words, for the card. */
  function ended(row, job, why) {
    const r = theirs(row, job);
    if (r)
      end(
        r,
        String(why ?? '')
          .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
          .trim()
          .slice(0, 200),
      );
    return { status: 200 };
  }
  return { of, start, stop, marked, give, awaits, take, ended, renders };
}
