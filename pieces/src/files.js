// The files in notes: pictures, video, sound and anything else. A file is kept once, under the SHA-256 of what's in it, in
// DATA_DIR/files; the names people gave it are only in the database. It comes in parts, so a big one never sits in memory
// (this program has 128 MB) and one that breaks off goes on where it stopped. A note points at a file by its address,
// /desk/files/<id>/<name>, and a file stays for as long as any version of any note does, the bin's too.
// What a file is, its first bytes say, and how large it shows, its head (measure.js). Nothing here opens it further: what isn't a well-known picture, video or sound is
// only ever handed over as a download.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { measure } from './measure.js';

const MB = 1024 * 1024,
  HOUR = 3600e3,
  DAY = 24 * HOUR;
// One part. nginx's limit says the same (deploy/nginx-hetu.conf), and so does Hetu's auth/src/cards/files.js. Node gives a request five
// minutes to arrive, so a part this size gets here at 115 kbit/s.
export const PART = 4 * MB;
const OPEN_AT_ONCE = 10,
  UPLOAD_KEPT = DAY,
  UNUSED_KEPT = 7 * DAY,
  LONGEST_NAME = 120;

export class Refused extends Error {
  constructor(status, message, more = {}) {
    super(message);
    this.status = status;
    this.more = more;
  }
}

/** Its row is here and its bytes aren't. Hetu may have a copy on one of its owner's computers. */
const missing = () => new Refused(404, 'That file is missing on Hetu’s disk.', { missing: true });

/** How much is let in, from .env: each file, all of them together, and what always stays free on the disk. In MB. */
export function limitsFrom(env = {}) {
  const n = (name, usual) => {
    const v = Number(env[name] || usual);
    if (!(v > 0)) throw new Error(`${name} has to be a number of MB`);
    return v * MB;
  };
  return { each: n('FILES_MAX_MB', 200), all: n('FILES_TOTAL_MB', 5120), free: n('FILES_KEEP_FREE_MB', 10240) };
}

const said = (bytes) =>
  bytes >= 1024 * MB ? `${+(bytes / 1024 / MB).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / MB))} MB`;

/** What a file is, by its first bytes and never by its name. Null: hand it over as a download. */
export function sniff(b) {
  const is = (at, text) => b.toString('latin1', at, at + text.length) === text;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (is(0, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (is(0, 'GIF87a') || is(0, 'GIF89a')) return 'image/gif';
  if (is(0, 'RIFF')) return is(8, 'WEBP') ? 'image/webp' : is(8, 'WAVE') ? 'audio/wav' : null;
  if (is(4, 'ftyp')) {
    const brand = b.toString('latin1', 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'qt  ') return 'video/quicktime';
    if (/^M4[AB] $/.test(brand)) return 'audio/mp4';
    return /^(isom|iso\d|mp4\d|avc1|M4V |dash|3gp\d|MSNV)$/.test(brand) ? 'video/mp4' : null;
  }
  if (is(0, '\x1a\x45\xdf\xa3')) return b.includes('webm') ? 'video/webm' : null;
  if (is(0, 'OggS')) return 'audio/ogg';
  if (is(0, 'fLaC')) return 'audio/flac';
  if (is(0, 'ID3') || (b[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(b[1]))) return 'audio/mpeg';
  return null;
}

/** A name fit to keep and to send in a header: no folders, no control characters, not too long, its ending kept. */
export function cleanName(name) {
  const s = String(name ?? '')
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  const all = [...s],
    dot = s.lastIndexOf('.'),
    end = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : '';
  return (
    (all.length <= LONGEST_NAME
      ? s
      : [...s.slice(0, s.length - end.length)].slice(0, LONGEST_NAME - end.length).join('') + end) || 'file'
  );
}
/** The name as it goes in the file's address, which has to stand in Markdown as it is. Other alphabets stay readable. */
export const slug = (name) => name.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-').replace(/^-+|-+(?=\.|$)/g, '') || 'file';
// What a shown file's name ends in. A name that doesn't say so gets it added in its address, which is where a note tells a
// video from a sound.
const ENDS = {
  'image/jpeg': 'jpg jpeg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4 m4v',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
};
const address = ({ name, type }) => {
  const s = slug(name),
    ends = ENDS[type]?.split(' ');
  return !ends || ends.includes(s.split('.').pop().toLowerCase()) ? s : `${s}.${ends[0]}`;
};
const disposition = (how, name) =>
  `${how}; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

const IN_NOTE = /\/desk\/files\/([0-9a-f]{16})\//g;

/** db: the pieces' database. dir: DATA_DIR. room(): bytes free on that disk. */
export function openFiles({
  db,
  dir,
  limits = limitsFrom(),
  now = Date.now,
  room = () => {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize;
  },
}) {
  const kept = path.join(dir, 'files'),
    coming = path.join(dir, 'files-coming');
  for (const d of [kept, coming]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id         TEXT PRIMARY KEY,
      owner      TEXT NOT NULL,
      hash       TEXT NOT NULL,          -- its name in DATA_DIR/files; the backup's check reads this column
      name       TEXT NOT NULL,
      type       TEXT,                   -- NULL: only ever a download
      size       INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      unused_since INTEGER               -- no version of any note points at it since
    );
    CREATE INDEX IF NOT EXISTS files_by_hash ON files (hash);
    CREATE TABLE IF NOT EXISTS uploads (
      id    TEXT PRIMARY KEY,            -- its name in DATA_DIR/files-coming
      owner TEXT NOT NULL,
      name  TEXT NOT NULL,
      size  INTEGER NOT NULL,
      got   INTEGER NOT NULL DEFAULT 0,
      at    INTEGER NOT NULL,            -- when it last moved
      file  TEXT                         -- the file it became
    );
    CREATE TABLE IF NOT EXISTS file_parts (
      hash  TEXT PRIMARY KEY,            -- files.hash
      parts TEXT NOT NULL                -- the SHA-256 of each PART of it, as JSON, made from the bytes here
    );
  `);
  // held: a message in a card's chat has it (auth/src/agents/talk-files.js), so it stays though no note names it.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('files') WHERE name = 'held'").get())
    db.exec('ALTER TABLE files ADD COLUMN held INTEGER NOT NULL DEFAULT 0');
  const q = {
    file: db.prepare('SELECT * FROM files WHERE owner = ? AND id = ?'),
    add: db.prepare('INSERT INTO files (id, owner, hash, name, type, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    used: db.prepare(
      'SELECT coalesce(sum(size), 0) AS n FROM (SELECT hash, max(size) AS size FROM files GROUP BY hash)',
    ),
    byHash: db.prepare('SELECT 1 FROM files WHERE hash = ? LIMIT 1'),
    all: db.prepare('SELECT id, unused_since, held FROM files'),
    hold: db.prepare('UPDATE files SET held = ?, unused_since = NULL WHERE owner = ? AND id = ?'),
    heldBy: db.prepare('SELECT id FROM files WHERE owner = ? AND held = 1'),
    named: db.prepare('SELECT 1 FROM versions WHERE content LIKE ? LIMIT 1'),
    since: db.prepare('UPDATE files SET unused_since = ? WHERE id = ?'),
    drop: db.prepare('DELETE FROM files WHERE id = ?'),
    upload: db.prepare('SELECT * FROM uploads WHERE owner = ? AND id = ?'),
    open: db.prepare(
      'SELECT count(*) AS n, coalesce(sum(size), 0) AS size, coalesce(sum(size - got), 0) AS left FROM uploads WHERE file IS NULL',
    ),
    begin: db.prepare('INSERT INTO uploads (id, owner, name, size, at) VALUES (?, ?, ?, ?, ?)'),
    got: db.prepare('UPDATE uploads SET got = ?, at = ? WHERE id = ?'),
    became: db.prepare('UPDATE uploads SET file = ?, at = ? WHERE id = ?'),
    old: db.prepare('SELECT id FROM uploads WHERE at < ?'),
    end: db.prepare('DELETE FROM uploads WHERE id = ?'),
    large: db.prepare(
      'SELECT id, hash, size FROM files WHERE owner = ? AND size >= ? AND unused_since IS NULL GROUP BY hash ORDER BY created_at, id',
    ),
    parts: db.prepare('SELECT parts FROM file_parts WHERE hash = ?'),
    setParts: db.prepare('INSERT OR REPLACE INTO file_parts (hash, parts) VALUES (?, ?)'),
    tidyParts: db.prepare('DELETE FROM file_parts WHERE hash NOT IN (SELECT hash FROM files)'),
    texts: db.prepare("SELECT content FROM versions WHERE content LIKE '%/desk/files/%'"),
  };
  const busy = new Set(),
    partly = (id) => path.join(coming, id),
    whole = (hash) => path.join(kept, hash);
  const shape = (f) => ({
    id: f.id,
    name: f.name,
    size: f.size,
    type: f.type,
    kind: f.type?.split('/')[0] || 'file',
    url: `/desk/files/${f.id}/${address(f)}`,
  });
  const measured = (f) => ({ ...shape(f), ...measure(whole(f.hash), f.type) }); // for whoever just sent it
  const forget = (id) => {
    fs.rmSync(partly(id), { force: true });
    q.end.run(id);
  };
  const expire = (before) => {
    for (const u of q.old.all(before)) if (!busy.has(u.id)) forget(u.id);
  };
  function mine(owner, id) {
    const u = q.upload.get(owner, id);
    if (!u) throw new Refused(404, 'That upload is gone. Add the file again.');
    return u;
  }

  /** Why a file of this size can't come in, or null. What's on its way counts as if it were here. left: what its owner may still keep on Hetu's server. */
  function full(size, left) {
    const o = q.open.get();
    if (o.n >= OPEN_AT_ONCE)
      return new Refused(429, 'Many files are on their way already. Add this one when they’re in.');
    if (o.size + size > left)
      return new Refused(
        507,
        'Your room on Hetu’s server is nearly used up, so this file doesn’t fit. Settings, Storage shows what takes room.',
      );
    if (q.used.get().n + o.size + size > limits.all)
      return new Refused(
        507,
        `There’s no room for this file: files in notes can take up ${said(limits.all)} together.`,
      );
    if (room() - o.left - size < limits.free)
      return new Refused(507, 'Hetu’s disk is nearly full, so it takes no more files just now.');
    return null;
  }

  const files = {
    limits,
    /** A file is about to come. Answers where, and how big each part is. */
    begin(owner, { name, size } = {}, left = Infinity) {
      if (!Number.isSafeInteger(size) || size < 0) throw new Refused(400, 'Send { name, size }.');
      if (!size) throw new Refused(400, 'That file is empty.');
      if (size > limits.each)
        throw new Refused(413, `That file is ${said(size)}. A file in a note can be up to ${said(limits.each)}.`);
      let no = full(size, left);
      if (no) {
        expire(now() - HOUR);
        no = full(size, left);
      } // uploads somebody walked away from make room
      if (no) throw no;
      const id = crypto.randomBytes(16).toString('hex');
      fs.writeFileSync(partly(id), '', { flag: 'wx', mode: 0o600 });
      q.begin.run(id, owner, cleanName(name), size, now());
      return { id, got: 0, part: PART };
    },
    /** How far an upload is, for one that goes on after a break. */
    /** How many there are, and their bytes. Two with the same content are one on the disk. */
    size(owner) {
      const r = db
        .prepare('SELECT COUNT(*) AS n, SUM(size) AS bytes FROM (SELECT size FROM files WHERE owner = ? GROUP BY hash)')
        .get(owner);
      return { n: Number(r.n), bytes: Number(r.bytes || 0) };
    },
    /** The files each note names, in any of its versions: Map(note → { n, bytes }). A content that's there twice counts once. */
    byNote(owner) {
      const all = new Map();
      for (const r of db
        .prepare(
          "SELECT v.piece_id AS note, v.content FROM versions v JOIN pieces p ON p.id = v.piece_id WHERE p.owner = ? AND v.content LIKE '%/desk/files/%'",
        )
        .iterate(owner)) {
        const had = all.get(r.note) || new Map();
        for (const m of r.content.matchAll(IN_NOTE)) had.set(m[1], null);
        all.set(r.note, had);
      }
      return new Map(
        [...all].map(([note, ids]) => {
          const files = new Map(
            [...ids.keys()].map((id) => q.file.get(owner, id)).flatMap((f) => (f ? [[f.hash, f.size]] : [])),
          );
          return [note, { n: files.size, bytes: [...files.values()].reduce((n, x) => n + x, 0) }];
        }),
      );
    },
    state(owner, id) {
      const u = mine(owner, id);
      return {
        id,
        got: u.got,
        size: u.size,
        part: PART,
        ...(u.file ? { file: measured(q.file.get(owner, u.file)) } : {}),
      };
    },
    /** The next part, as a stream. A part counts once all of it is here. The last one answers with { file }. */
    async part(owner, id, at, length, stream) {
      const u = mine(owner, id);
      if (u.file) return files.state(owner, id);
      if (busy.has(id)) throw new Refused(409, 'Another part of this file is coming in.', { got: u.got });
      if (at !== u.got) throw new Refused(409, 'That isn’t the next part.', { got: u.got });
      if (!Number.isSafeInteger(length) || length !== Math.min(PART, u.size - u.got))
        throw new Refused(400, 'That part has the wrong size.');
      busy.add(id);
      try {
        let n = 0;
        const count = new Transform({
          transform(c, _, next) {
            n += c.length;
            next(n > length ? new Refused(400, 'That part has the wrong size.') : null, c);
          },
        });
        await pipeline(stream, count, fs.createWriteStream(partly(id), { flags: 'r+', start: at }));
        if (n !== length) throw new Refused(400, 'That part broke off.');
        q.got.run(at + n, now(), id);
        if (at + n < u.size) return { id, got: at + n };
        return await finish({ ...u, got: at + n });
      } finally {
        busy.delete(id);
      }
    },
    cancel(owner, id) {
      const u = mine(owner, id);
      if (busy.has(id)) throw new Refused(409, 'A part of this file is still coming in.');
      forget(u.id);
      return { gone: true };
    },
    /** Try again to make a file of an upload that has every part (Hetu stopped just then). */
    async finish(owner, id) {
      const u = mine(owner, id);
      if (u.file || u.got < u.size) return files.state(owner, id);
      if (busy.has(id)) throw new Refused(409, 'This file is being put away.', { got: u.got });
      busy.add(id);
      try {
        return await finish(u);
      } finally {
        busy.delete(id);
      }
    },
    /** A file to hand over: { file, path, etag, headers }. */
    open(owner, id) {
      const f = q.file.get(owner, id);
      if (!f) throw new Refused(404, 'No file by that address.');
      return {
        file: shape(f),
        path: whole(f.hash),
        etag: `"${f.hash.slice(0, 32)}"`,
        headers: {
          'content-type': f.type || 'application/octet-stream',
          'content-disposition': disposition(f.type ? 'inline' : 'attachment', f.name),
        },
      };
    },
    used: () => q.used.get().n,
    /**
     * What chats hold. hold: these stay, and the answer describes them. drop: their message is gone, so they go now, unless a note names them;
     * the bytes go with the next sweep. only: these are all there are, and any other goes as one that nobody points at.
     */
    held(owner, { hold = [], drop = [], only = null } = {}) {
      for (const l of [hold, drop, only || []])
        if (!Array.isArray(l) || !l.every((id) => typeof id === 'string' && /^[0-9a-f]{16}$/.test(id)))
          throw new Refused(400, 'Send the ids of files.');
      const all = hold.map((id) => q.file.get(owner, id));
      if (all.some((f) => !f)) throw new Refused(404, 'No file by that address.');
      for (const id of [...hold, ...(only || [])]) q.hold.run(1, owner, id);
      for (const id of drop)
        if (q.file.get(owner, id)) {
          q.hold.run(0, owner, id);
          if (!q.named.get(`%/desk/files/${id}/%`)) q.drop.run(id);
        }
      if (only) {
        const stay = new Set(only);
        for (const { id } of q.heldBy.all(owner)) if (!stay.has(id)) q.hold.run(0, owner, id);
      }
      return { files: all.map(measured) };
    },
    /** The files of at least so many bytes, each content once: [{ id, hash, size }]. For the copies on their owner's own computers (auth/src/cards/homes.js). */
    large: (owner, least) => q.large.all(owner, least).map((f) => ({ ...f })),
    /**
     * What a file has to be, to check a copy of it that comes from elsewhere: { hash, size, part, parts, headers }, parts being the SHA-256 of each
     * PART. They're made from the bytes here, once, and only if those are still what they were when they came in.
     */
    async parts(owner, id) {
      const f = q.file.get(owner, id);
      if (!f) throw new Refused(404, 'No file by that address.');
      let parts = JSON.parse(q.parts.get(f.hash)?.parts || 'null');
      if (!parts) {
        const all = crypto.createHash('sha256');
        let one = crypto.createHash('sha256'),
          n = 0;
        parts = [];
        const file = await fs.promises.open(whole(f.hash)).catch(() => {
          throw missing();
        });
        for await (let c of file.createReadStream()) {
          all.update(c);
          while (n + c.length >= PART) {
            parts.push(one.update(c.subarray(0, PART - n)).digest('hex'));
            c = c.subarray(PART - n);
            one = crypto.createHash('sha256');
            n = 0;
          }
          one.update(c);
          n += c.length;
        }
        if (n) parts.push(one.digest('hex'));
        if (all.digest('hex') !== f.hash) throw new Refused(409, 'That file changed on Hetu’s disk.');
        q.setParts.run(f.hash, JSON.stringify(parts));
      }
      return { hash: f.hash, size: f.size, part: PART, parts, headers: files.open(owner, id).headers };
    },
    /**
     * Once an hour. What nobody points at goes a week later, so an undo, or a note not saved yet, still finds it. The bytes
     * go a round after their row: a backup that copied the database just before still finds every file it names.
     */
    sweep() {
      for (const name of fs.readdirSync(kept)) if (!q.byHash.get(name)) fs.rmSync(whole(name), { force: true });
      expire(now() - UPLOAD_KEPT);
      for (const name of fs.readdirSync(coming))
        if (!busy.has(name) && !db.prepare('SELECT 1 FROM uploads WHERE id = ?').get(name))
          fs.rmSync(partly(name), { force: true });
      const named = new Set();
      let gone = 0;
      for (const { content } of q.texts.iterate()) for (const m of content.matchAll(IN_NOTE)) named.add(m[1]);
      for (const f of q.all.all()) {
        if (named.has(f.id) || f.held) {
          if (f.unused_since) q.since.run(null, f.id);
        } else if (!f.unused_since) q.since.run(now(), f.id);
        else if (f.unused_since < now() - UNUSED_KEPT) {
          q.drop.run(f.id);
          gone++;
        }
      }
      q.tidyParts.run();
      return gone;
    },
  };
  async function finish(u) {
    const hash = crypto.createHash('sha256');
    let first = null;
    for await (const c of fs.createReadStream(partly(u.id))) {
      first ??= Buffer.from(c.subarray(0, 64));
      hash.update(c);
    }
    const name = hash.digest('hex'),
      id = crypto.randomBytes(8).toString('hex');
    // All in one go, so the sweep never sees the bytes without their row.
    if (fs.existsSync(whole(name))) fs.rmSync(partly(u.id));
    else fs.renameSync(partly(u.id), whole(name));
    q.add.run(id, u.owner, name, u.name, sniff(first), u.size, now());
    q.became.run(id, now(), u.id);
    return files.state(u.owner, u.id);
  }
  return files;
}

/** One stretch of a file, "bytes=0-99": { from, to }, null for all of it, or false for one that isn't there. */
export function stretch(header, size) {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])),
    to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from > to || from >= size ? false : { from, to };
}

/** What every answer about a file carries: nothing in it can run, be guessed at, or be used by another site. */
export const GUARD = {
  'content-security-policy': "sandbox; default-src 'none'",
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
};

/** How many bytes Hetu says there's still room for. Without the header there's no limit here; one that can't be read is refused. */
export function roomIn(header) {
  if (header === undefined) return Infinity;
  if (!/^\d{1,15}$/.test(header)) throw new Refused(400, 'X-Room has to be a whole number of bytes.');
  return Number(header);
}

/** /desk/files… for the desk, once the door has let `owner` in. readJson(req), json(res, status, data): the server's. */
export async function fileDoor(files, owner, req, res, p, { readJson, json }) {
  for (const [k, v] of Object.entries(GUARD)) res.setHeader(k, v);
  const up = /^\/desk\/files\/uploads\/([0-9a-f]{32})$/.exec(p),
    raw = /^\/desk\/files\/([0-9a-f]{16})$/.exec(p),
    parts = /^\/desk\/files\/([0-9a-f]{16})\/parts$/.exec(p);
  try {
    if (p === '/desk/files' && req.method === 'POST')
      return json(res, 201, files.begin(owner, (await readJson(req)) || {}, roomIn(req.headers['x-room'])));
    if (p === '/desk/files' && req.method === 'GET')
      return json(res, 200, {
        files: files.large(owner, Number(new URL(req.url, 'http://x').searchParams.get('least')) || 1),
      });
    if (p === '/desk/files/held' && req.method === 'POST')
      return json(res, 200, files.held(owner, (await readJson(req)) || {}));
    if (parts && req.method === 'GET') return json(res, 200, await files.parts(owner, parts[1]));
    if (up && req.method === 'GET') return json(res, 200, await files.finish(owner, up[1]));
    if (up && req.method === 'DELETE') return json(res, 200, files.cancel(owner, up[1]));
    if (up && req.method === 'PUT') {
      const at = Number(new URL(req.url, 'http://x').searchParams.get('at') ?? NaN);
      return json(res, 200, await files.part(owner, up[1], at, Number(req.headers['x-part-size'] ?? NaN), req));
    }
    if (raw && req.method === 'GET') {
      const f = files.open(owner, raw[1]),
        size = f.file.size,
        some = stretch(req.headers.range, size);
      const headers = { ...f.headers, etag: f.etag, 'accept-ranges': 'bytes', 'cache-control': 'private, no-cache' };
      if (!req.headers.range && req.headers['if-none-match'] === f.etag) {
        res.writeHead(304, { etag: f.etag, 'cache-control': headers['cache-control'] });
        return res.end();
      }
      if (some === false) {
        res.writeHead(416, { 'content-range': `bytes */${size}` });
        return res.end();
      }
      const file = await fs.promises.open(f.path).catch(() => {
        throw missing();
      });
      const { from, to } = some || { from: 0, to: size - 1 };
      res.writeHead(some ? 206 : 200, {
        ...headers,
        'content-length': to - from + 1,
        ...(some ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}),
      });
      return await pipeline(file.createReadStream({ start: from, end: to }), res).catch(() => {}); // they stopped watching
    }
    return json(res, up || raw || p === '/desk/files' ? 405 : 404, { error: 'Not here.' });
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    if (res.headersSent) return res.end();
    req.resume(); // read what's still coming, so the answer gets through
    return json(res, e.status, { error: e.message, ...e.more });
  }
}
