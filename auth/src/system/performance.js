// How the machines Hetu runs on are doing, for the owner only (Settings, Performance): disk, memory and processor now and over time, and what
// takes room in Hetu's own data. It answers sizes and counts, and the names of the owner's own boards, never what's in anything.
//
// - The server is read here. A computer paired with Hetu sends five figures of its own, and three of its graphics card if it can read one, (../client/CONTRACT.md) once someone switched that on
//   there, and they're kept the same way under its id. Those stay figures: never which programs, files or windows.
// - A reading every 5 minutes, kept for 2 days; one row for each hour, kept for 31 days; one for each day, kept for good.
// - It runs in a container, and sees the whole server's memory and processor (/proc) and the disk its data is on, but not which other app uses what.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kindsIn } from '../people/allowance.js';

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
export const EVERY = 5 * MINUTE;
const KEPT = { point: 2 * DAY, hour: 31 * DAY };
export const SPANS = {
  day: { step: 'point', ms: DAY },
  week: { step: 'hour', ms: 7 * DAY },
  month: { step: 'hour', ms: 30 * DAY },
  year: { step: 'day', ms: 365 * DAY },
};
const STEP = { point: EVERY, hour: HOUR, day: DAY };
export const FULL = 0.8,
  FINE = 0.75; // an email when the disk is this full, and another only after it was below the second
const FEW_DAYS = 3 * DAY,
  FRESH = MINUTE;
export const SERVER = 'server';

/** The computer this runs on, now. ticks: what its processors did since they started, idle or in all. */
export function readMachine(dir) {
  const d = fs.statfsSync(dir),
    ticks = os
      .cpus()
      .reduce(
        (n, { times }) => ({ idle: n.idle + times.idle, all: n.all + Object.values(times).reduce((a, b) => a + b, 0) }),
        { idle: 0, all: 0 },
      );
  // Like df: what only the system may still fill counts for neither.
  const disk = (d.blocks - d.bfree) * d.bsize;
  return { disk, diskAll: disk + d.bavail * d.bsize, mem: os.totalmem() - os.freemem(), memAll: os.totalmem(), ticks };
}
const busy = (from, to) =>
  from && to.all > from.all ? Math.max(0, Math.min(1, 1 - (to.idle - from.idle) / (to.all - from.all))) : null;

/**
 * How many ms until the disk is full at the pace of these points ({ at, disk }): null when it's too early to say, Infinity when it isn't filling up.
 * A straight line through all of them, so one big file more or less doesn't decide it.
 */
export function untilFull(points, all) {
  if (points.length < 2 || points.at(-1).at - points[0].at < FEW_DAYS) return null;
  const mid = (k) => points.reduce((n, p) => n + p[k], 0) / points.length,
    at = mid('at'),
    disk = mid('disk');
  const pace =
    points.reduce((n, p) => n + (p.at - at) * (p.disk - disk), 0) / points.reduce((n, p) => n + (p.at - at) ** 2, 0);
  return pace * 365 * DAY < all / 1000 ? Infinity : Math.max(0, (all - points.at(-1).disk) / pace);
}

/** The bytes of the files in a folder and the ones in it. */
function sizeOf(at) {
  let n = 0;
  try {
    for (const f of fs.readdirSync(at, { withFileTypes: true })) {
      const p = path.join(at, f.name);
      if (f.isDirectory()) n += sizeOf(p);
      else if (f.isFile())
        try {
          n += fs.statSync(p).size;
        } catch {
          /* just gone */
        }
    }
  } catch {
    /* not there */
  }
  return n;
}

/**
 * dir: where Hetu keeps its data. build: which code runs now (buildOf). pieces: { url, token } of the notes, or null. clients: the owner's
 * computers, or null. warn({ used, all }): the disk is nearly full; it answers whether anyone was told.
 */
export function makePerformance({
  db,
  dir,
  desk,
  owner = '',
  build = '',
  pieces = null,
  clients = null,
  warn = () => false,
  read = () => readMachine(dir),
  fetchImpl = fetch,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS performance_points (machine TEXT NOT NULL, step TEXT NOT NULL, at INTEGER NOT NULL, disk REAL NOT NULL, disk_all REAL NOT NULL,
      mem REAL NOT NULL, mem_all REAL NOT NULL, cpu REAL, mem_most REAL NOT NULL, cpu_most REAL, PRIMARY KEY (machine, step, at)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS performance_builds (build TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS performance_told (what TEXT PRIMARY KEY, at INTEGER NOT NULL);`);
  // A graphics card's came later, and only a computer sends them: Hetu's server has none.
  const columns = db.prepare('PRAGMA table_info(performance_points)').all();
  for (const c of ['gpu', 'gpu_most', 'gmem', 'gmem_most', 'gmem_all'])
    if (!columns.some((x) => x.name === c)) db.exec(`ALTER TABLE performance_points ADD COLUMN ${c} REAL`);
  const has = (table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  const q = {
    put: db.prepare(
      'INSERT OR REPLACE INTO performance_points (machine, step, at, disk, disk_all, mem, mem_all, cpu, mem_most, cpu_most, gpu, gpu_most, gmem, gmem_most, gmem_all) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    sum: db.prepare(`INSERT OR REPLACE INTO performance_points (machine, step, at, disk, disk_all, mem, mem_all, cpu, mem_most, cpu_most, gpu, gpu_most, gmem, gmem_most, gmem_all)
      SELECT machine, ?, ?, AVG(disk), MAX(disk_all), AVG(mem), MAX(mem_all), AVG(cpu), MAX(mem_most), MAX(cpu_most), AVG(gpu), MAX(gpu_most), AVG(gmem), MAX(gmem_most), MAX(gmem_all)
      FROM performance_points WHERE machine = ? AND step = ? AND at >= ? AND at < ? GROUP BY machine`),
    drop: db.prepare('DELETE FROM performance_points WHERE step = ? AND at < ?'),
    since: db.prepare(
      'SELECT at, disk, disk_all, mem, mem_all, cpu, mem_most, cpu_most, gpu, gpu_most, gmem, gmem_most, gmem_all FROM performance_points WHERE machine = ? AND step = ? AND at >= ? ORDER BY at',
    ),
    last: db.prepare(
      'SELECT at, disk, disk_all, mem, mem_all, cpu, gpu, gmem, gmem_all FROM performance_points WHERE machine = ? AND step = ? ORDER BY at DESC LIMIT 1',
    ),
    built: db.prepare('INSERT OR IGNORE INTO performance_builds (build, at) VALUES (?, ?)'),
    builds: db.prepare('SELECT at FROM performance_builds WHERE at >= ? ORDER BY at'),
    told: db.prepare('SELECT 1 FROM performance_told WHERE what = ?'),
    tell: db.prepare('INSERT OR REPLACE INTO performance_told (what, at) VALUES (?, ?)'),
    untell: db.prepare('DELETE FROM performance_told WHERE what = ?'),
  };
  if (build) q.built.run(build, now());
  let from = null; // the ticks at the last reading

  /** Keep how a machine is, and what its hour and its day come to with it. */
  function keep(machine, { disk, diskAll, mem, memAll, cpu = null, gpu = null, gmem = null, gmemAll = null }) {
    const at = now(),
      hour = Math.floor(at / HOUR) * HOUR,
      day = Math.floor(at / DAY) * DAY;
    db.exec('SAVEPOINT performance');
    try {
      q.put.run(machine, 'point', at, disk, diskAll, mem, memAll, cpu, mem, cpu, gpu, gpu, gmem, gmem, gmemAll);
      q.sum.run('hour', hour, machine, 'point', hour, hour + HOUR);
      q.sum.run('day', day, machine, 'hour', day, day + DAY);
      for (const [step, ms] of Object.entries(KEPT)) q.drop.run(step, at - ms);
      db.exec('RELEASE performance');
    } catch (e) {
      db.exec('ROLLBACK TO performance; RELEASE performance');
      throw e;
    }
  }
  /** What a computer says of itself: row is that computer (clients.js). Only the owner's are kept, one reading in about 5 minutes, and only these figures. */
  function take(row, body) {
    if (!owner || row.email !== String(owner).toLowerCase())
      return { status: 404, error: 'This Hetu doesn’t keep figures of that computer.' };
    const b = body && typeof body === 'object' ? body : {},
      size = (some, all) =>
        Number.isFinite(some) && Number.isFinite(all) && some >= 0 && all > 0 && some <= all && all < 1e18;
    const part = (x) => x === null || (Number.isFinite(x) && x >= 0 && x <= 1),
      cpu = b.cpu ?? null,
      card = (b.gpu ?? null) === null ? {} : { gpu: b.gpu, gmem: b.gmem ?? 0, gmemAll: b.gmemAll };
    if (
      !size(b.mem, b.memAll) ||
      !size(b.disk, b.diskAll) ||
      !part(cpu) ||
      ('gpu' in card && !(part(card.gpu) && size(card.gmem, card.gmemAll)))
    )
      return { status: 400, error: 'Those figures don’t fit.' };
    if (now() - (q.last.get(row.id, 'point')?.at ?? 0) < EVERY - MINUTE)
      return { status: 429, error: 'One reading every 5 minutes is enough.' };
    keep(row.id, { disk: b.disk, diskAll: b.diskAll, mem: b.mem, memAll: b.memAll, cpu, ...card });
    return { status: 200 };
  }
  /** What a computer said last, or null if it never did. fresh: it's still saying it. */
  function said(id) {
    const p = q.last.get(id, 'point') ?? q.last.get(id, 'hour') ?? q.last.get(id, 'day');
    return p
      ? {
          cpu: p.cpu,
          mem: p.mem,
          memAll: p.mem_all,
          disk: p.disk,
          diskAll: p.disk_all,
          ...(p.gpu === null ? {} : { gpu: p.gpu, gmem: p.gmem, gmemAll: p.gmem_all }),
          at: p.at,
          fresh: now() - p.at < 3 * EVERY,
        }
      : null;
  }
  /** One reading of the server, and a warning when its disk is nearly full. */
  function tick() {
    const m = read();
    keep(SERVER, { ...m, cpu: busy(from, m.ticks) });
    from = m.ticks;
    const full = m.disk / m.diskAll;
    if (full < FINE) q.untell.run('disk');
    else if (full >= FULL && !q.told.get('disk') && warn({ used: m.disk, all: m.diskAll })) q.tell.run('disk', now());
  }
  /** The server now. Its processor: since the last reading, or what that said when it was a moment ago. */
  function server() {
    const { ticks, ...m } = read(),
      cpu =
        from && ticks.all - from.all > 10_000 * os.cpus().length
          ? busy(from, ticks)
          : (q.last.get(SERVER, 'point')?.cpu ?? null);
    return { id: SERVER, name: 'Hetu server', on: true, ...m, cpu };
  }

  // ---------- what takes room ----------
  /** Sizes by the kind of thing, everyone's together (allowance.js), and what's nobody's own. */
  function kindsHere() {
    const kind = (id, table, bytes) => {
      if (!has(table)) return null;
      const r = db.prepare(`SELECT COUNT(*) AS n, SUM(${bytes}) AS bytes FROM ${table}`).get();
      return { id, n: Number(r.n), bytes: Number(r.bytes || 0) };
    };
    return [
      ...kindsIn(db),
      kind('card-files', 'desk_made_files', 'octet_length(body)'),
      kind('signatures', 'seals', 'octet_length(body) + octet_length(sig)'),
      kind('history', 'performance_points', '80'),
    ].filter(Boolean);
  }
  /** What the notes take, from their own service: { kinds, each: Map(note -> bytes) }, or null while it can't be reached. */
  async function notes() {
    if (!pieces || !owner) return { kinds: [], each: new Map(), all: 0 };
    try {
      const r = await fetchImpl(`${pieces.url}/desk/sizes`, {
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': owner },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) {
        await r.body?.cancel();
        return null;
      }
      const { now: newest, old, files, each, all } = await r.json();
      return {
        kinds: [
          { id: 'notes', ...newest },
          { id: 'note-versions', ...old },
          { id: 'files', ...files },
        ],
        each: new Map(each),
        all,
      };
    } catch {
      return null;
    }
  }
  // Row by row: grouping in SQL would sort them, and carry whole versions along for that, which is more than this small server's memory.
  /** Bytes by board: the owner's own by name. A custom card or a note that's on several is counted once, as shared. */
  function byBoard(total, noted) {
    const mine = desk.list(owner),
      whose = String(owner).toLowerCase(),
      size = new Map(mine.map((b) => [b.id, 0])),
      cards = new Map(),
      things = new Map();
    for (const b of mine)
      for (const p of b.layout.panes) {
        cards.set(p.id, b.id);
        for (const t of [p.made && `made ${p.made}`, p.piece && `note ${p.piece}`])
          if (t) things.set(t, (things.get(t) ?? new Set()).add(b.id));
      }
    let shared = 0,
      others = 0;
    const onBoard = (id, n) => {
      if (size.has(id)) size.set(id, size.get(id) + n);
    };
    const thing = (t, n) => {
      const on = things.get(t);
      if (on?.size > 1) shared += n;
      else if (on) onBoard([...on][0], n);
    };
    const rows = (table, key, bytes, put) => {
      if (has(table))
        for (const r of db.prepare(`SELECT email, ${key} AS k, ${bytes} AS n FROM ${table}`).iterate()) {
          if (r.email !== whose) others += Number(r.n || 0);
          else put(r.k, Number(r.n || 0));
        }
    };
    rows('desk_boards', 'id', 'octet_length(layout)', onBoard);
    rows('desk_history', 'board', 'octet_length(doc)', onBoard);
    for (const [table, bytes] of [
      ['desk_pictures', 'size'],
      ['desk_shot_runs', 'size'],
      ['desk_shot_refs', 'size'],
      ['desk_style_refs', 'size'],
      ['desk_ai_runs', 'octet_length(ask) + octet_length(came_in) + octet_length(answer)'],
    ])
      rows(table, 'card', bytes, (card, n) => onBoard(cards.get(card), n));
    rows('desk_made_versions', 'id', 'octet_length(code) + octet_length(ports)', (id, n) => thing(`made ${id}`, n));
    for (const [id, n] of noted.each) thing(`note ${id}`, n);
    const boards = mine
      .map((b) => ({ name: b.name, cards: b.layout.panes.length, bytes: size.get(b.id) }))
      .sort((a, b) => b.bytes - a.bytes);
    const rest = Math.max(0, total - shared - others - boards.reduce((n, b) => n + b.bytes, 0));
    return [
      ...boards,
      ...[
        ['shared', shared],
        ['others', others],
        ['none', rest],
      ]
        .filter(([, n]) => n > 0)
        .map(([id, bytes]) => ({ id, bytes })),
    ];
  }
  let had = null;
  /** What takes room in Hetu: { total, kinds, boards, missing }. missing: the notes couldn't be asked, so they aren't in it. */
  async function room() {
    if (had && now() - had.at < FRESH) return had.said;
    const noted = await notes(),
      told = noted ?? { kinds: [], each: new Map(), all: 0 };
    const kinds = [
        ...kindsHere(),
        ...told.kinds,
        { id: 'log', bytes: sizeOf(path.join(dir, 'trail')) },
        { id: 'copy', bytes: sizeOf(path.join(dir, 'snap')) },
      ],
      counted = kinds.reduce((n, k) => n + k.bytes, 0);
    // What's left is the databases' own: indexes, small tables, and room they keep for later.
    const total = Math.max(counted, sizeOf(dir) + told.all),
      said = {
        total,
        kinds: [...kinds, { id: 'rest', bytes: total - counted }]
          .filter((k) => k.bytes > 0)
          .sort((a, b) => (a.id === 'rest') - (b.id === 'rest') || b.bytes - a.bytes),
        boards: byBoard(total, told),
        missing: !noted,
      };
    if (noted) had = { at: now(), said };
    return said;
  }

  // ---------- what the page asks ----------
  const computers = () =>
    (clients?.present(owner) ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      on: c.on,
      figures: said(c.id),
      jobs: c.line?.filter((j) => j.began).length ?? 0,
      waiting: c.line?.filter((j) => !j.began).length ?? 0,
      seenAt: clients.computers(owner).find((x) => x.id === c.id)?.seenAt ?? null,
    }));
  const machines = () => ({ machines: [server(), ...computers()] });
  /** How its disk went: week, what came in 7 days, and full, the ms until it's full. */
  function pace(id, m) {
    const points = q.since.all(id, 'hour', now() - KEPT.hour),
      week = points.find((p) => p.at >= now() - 7 * DAY),
      full = untilFull(points, m.diskAll);
    return {
      week: week && points.at(-1).at - week.at >= 6 * DAY ? m.disk - week.disk : null,
      full: full === null ? null : Number.isFinite(full) ? Math.round(full) : 'never',
    };
  }
  async function details({ mailed = false } = {}) {
    const m = server();
    return { ...m, ...(await room()), ...pace(SERVER, m), mailed };
  }
  /** One of the owner's computers, from what it said last. Null when it isn't theirs or never said anything. */
  function computer(id) {
    const c = computers().find((x) => x.id === id);
    if (!c?.figures) return null;
    const { figures, ...rest } = c;
    return { ...rest, ...figures, ...pace(id, figures) };
  }
  function history(span, machine = SERVER) {
    const s = Object.hasOwn(SPANS, span) ? SPANS[span] : null;
    if (!s) return null;
    const to = now(),
      start = to - s.ms,
      points = q.since.all(machine, s.step, start - STEP[s.step]);
    return {
      from: start,
      to,
      step: STEP[s.step],
      releases: machine === SERVER ? q.builds.all(start).map((r) => r.at) : [],
      points: points.map((p) => ({
        at: Math.max(start, p.at),
        disk: p.disk,
        mem: p.mem,
        cpu: p.cpu,
        memMost: p.mem_most,
        cpuMost: p.cpu_most,
        ...(p.gpu === null ? {} : { gpu: p.gpu, gpuMost: p.gpu_most, gmem: p.gmem, gmemMost: p.gmem_most }),
      })),
      diskAll: points.at(-1)?.disk_all ?? null,
      memAll: points.at(-1)?.mem_all ?? null,
      gmemAll: points.findLast((p) => p.gmem_all)?.gmem_all ?? null,
    };
  }
  return { tick, keep, take, machines, details, computer, history };
}
