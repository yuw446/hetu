// Video cards (app 'shot'): a short clip made from a prompt and reference pictures by Google, paid with the person's own Gemini key.
// A second costs as much as a picture, so this differs from the Picture card (ai.js) in three ways:
//   - It only runs when its Make is pressed. No chain or timer can start it. An agent may put a card on a board and fill it in, and
//     Make takes only what the page showed when it was pressed, so nothing can be changed under someone's finger. An agent presses Make
//     itself only while its person has given it leave, up to the amount they chose (leave.js), and only on a card that an agent added.
//   - Google is asked once for each press. When it isn't clear whether Google got it, the card says so and doesn't ask again.
//     The number Google gives a clip is written down at once, so after a restart this goes on waiting for the same one.
//   - There's a limit on what a person's clips may cost in 24 hours, and what a clip may cost counts from the moment it's asked for.
// The clips and pictures are files beside the database, and so in the nightly backup. Nothing here holds one in memory.
import { haltedFor } from '../agents/halt.js';
import { elsewhere, wrongPlace } from '../../desk/agents/minds.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { kindOf, sizeOf } from './pictures.js';
import { makeLine, standIn, withPictures } from '../agents/lending.js';
import { readSpilling } from './spill.js';
import { makeLeave } from '../agents/leave.js';
import { NO_TRAIL } from '../system/trail.js';

export const APP = 'shot';
const HOST = 'https://generativelanguage.googleapis.com',
  BASE = `${HOST}/v1beta`;
/** The model, and what a second costs by how sharp it is: https://ai.google.dev/gemini-api/docs/pricing, read on December 23, 2026. */
export const MODEL = {
  id: 'gemini-omni-1.2-flash',
  name: 'Gemini Omni 1.2 Flash',
  second: { '360p': 0.023, '720p': 0.07, '1080p': 0.104 },
  out: 12,
  in: 1.5, // out, in: dollars for a million tokens
  bytes: { '360p': 5e5, '720p': 1.5e6, '1080p': 3e6 },
}; // bytes a second may take, at the most we expect
const SHAPES = ['16:9', '9:16'],
  SHORTEST = 3,
  LONGEST = 15,
  ASK = 8000; // seconds, and characters of a prompt
const REFS = 6,
  REF_SIZE = 1.5 * 1024 * 1024,
  WIDEST = 4096; // pictures a clip may start from
// With frames, its pictures are the clip's own first and last frame, and not who and what is in it. Google takes one or two that way, and
// goes from one to the other in 10 seconds at most: https://ai.google.dev/gemini-api/docs/changelog, August 27, 2026.
const ENDS = 2,
  BETWEEN = 10;
const CLIP = 64 * 1024 * 1024; // bytes of one clip
const LIMIT = 2,
  HIGHEST = 100; // dollars in 24 hours, unless they choose another, and the most they can choose
const OPEN_FOR = 30 * 60_000,
  OPEN_AT_ONCE = 20; // how long an agent's address for pictures works, and how many there can be
const SHAPED = { wide: '16:9', tall: '9:16' }; // the shapes, as agents call them
const AT_ONCE = 2,
  DAY = 24 * 3600_000,
  GONE = 7 * DAY; // GONE: how long after its card was found missing a clip goes
const EVERY = 5000,
  PATIENCE = 20 * 60_000,
  SEND = 10 * 60_000,
  QUICK = 30_000,
  LOAD = 10 * 60_000; // ms
export const ID = /^[0-9a-f]{32}$/;

/** The card's name: how its prompt begins, as desk/cards/shot.js has it. */
export const titled = (ask) => {
  const line = ask
    .replace(/<IMAGE_REF_\d+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
};
/** What a clip costs, about, in dollars. */
export const estimate = ({ res, secs }) => Math.round(MODEL.second[res] * secs * 1000) / 1000;
/** What it did cost, by what Google says it used, or null when it doesn't say. */
export function costOf(usage) {
  const into = usage?.total_input_tokens,
    out = usage?.total_output_tokens;
  if (!Number.isFinite(out) || out < 0) return null;
  return ((Number(into) || 0) * MODEL.in + (out + (Number(usage.total_thought_tokens) || 0)) * MODEL.out) / 1e6;
}
const money = (n) => `$${n.toFixed(2)}`;
/** The first bytes of an MP4. Nobody's word is taken for what a file is. */
function isClip(file) {
  const f = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(12);
    fs.readSync(f, b, 0, 12, 0);
    return b.toString('latin1', 4, 8) === 'ftyp';
  } finally {
    fs.closeSync(f);
  }
}

/**
 * dir: the folder for the files. hasKey(email): whether a Google key is saved. keyFor, whyNot, counted: as ai.js has them (waysOut in keys.js). may(email): whether this person may make clips.
 * base: Hetu's own address, for the one an agent sends pictures to, or fetches a clip from.
 * closed(email, card): whether what's in a card is kept from agents, since the person's own data or other people's words reach it (private.js). It stays so when the cord is pulled.
 * agents(email): the connected AIs that could be given leave to press Make (leave.js). still(email, conn): whether an AI is connected and not paused.
 * google: asks Google through the person's own computers when they chose that (google.js).
 * spent(email, card, { uses, failed }): for the Usage cards. every, patience: how often Google is asked how far it is, and for how long.
 */
export function makeShots({
  db,
  dir,
  desk,
  keyFor,
  hasKey = () => true,
  whyNot = () => '',
  counted = () => {},
  may = () => true,
  halted = () => 0,
  spent = () => {},
  base = '',
  agents,
  still = () => true,
  closed = () => false,
  trail = NO_TRAIL,
  google = null,
  fetchImpl = fetch,
  now = Date.now,
  every = EVERY,
  patience = PATIENCE,
  noRoom = () => '',
  onEnd = () => {},
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_shots (email TEXT NOT NULL, card TEXT NOT NULL, ask TEXT NOT NULL, secs INTEGER NOT NULL, shape TEXT NOT NULL, res TEXT NOT NULL, shown TEXT NOT NULL, gone INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_shot_refs (id TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_shot_runs (id TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, ask TEXT NOT NULL, secs INTEGER NOT NULL, shape TEXT NOT NULL, res TEXT NOT NULL, refs INTEGER NOT NULL,
      state TEXT NOT NULL, job TEXT NOT NULL, about REAL NOT NULL, cost REAL, problem TEXT NOT NULL, size INTEGER NOT NULL, ended INTEGER NOT NULL, noted INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS desk_shot_runs_card ON desk_shot_runs (email, card, at);
    CREATE TABLE IF NOT EXISTS desk_shot_limits (email TEXT PRIMARY KEY, most REAL NOT NULL)`);
  // agent: an agent put this card on the board, or sent this picture. Agents change only those.
  for (const t of ['desk_shots', 'desk_shot_refs'])
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = 'agent'`).get())
      db.exec(`ALTER TABLE ${t} ADD COLUMN agent INTEGER NOT NULL DEFAULT 0`);
  // frames: 1 when the pictures are how the clip starts and ends. passed: the sum of the words from a cord that were taken or turned down (desk/cards/shot.js).
  for (const [t, col] of [
    ['desk_shots', 'frames INTEGER NOT NULL DEFAULT 0'],
    ['desk_shots', "passed TEXT NOT NULL DEFAULT ''"],
    ['desk_shot_runs', 'frames INTEGER NOT NULL DEFAULT 0'],
  ])
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = ?`).get(col.split(' ')[0]))
      db.exec(`ALTER TABLE ${t} ADD COLUMN ${col}`);
  // leave: under which leave an agent pressed Make, or '' when a person did.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_shot_runs') WHERE name = 'leave'").get())
    db.exec("ALTER TABLE desk_shot_runs ADD COLUMN leave TEXT NOT NULL DEFAULT ''");
  // own: it was made with a picture that no agent sent, or on a card whose insides are kept from agents, so no agent gets the clip.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_shot_runs') WHERE name = 'own'").get())
    db.exec('ALTER TABLE desk_shot_runs ADD COLUMN own INTEGER NOT NULL DEFAULT 0');
  const q = {
    card: db.prepare('SELECT * FROM desk_shots WHERE email = ? AND card = ?'),
    cards: db.prepare('SELECT * FROM desk_shots WHERE email = ?'),
    keep: db.prepare(
      'INSERT INTO desk_shots (email, card, ask, secs, shape, res, shown, frames, passed, gone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT DO UPDATE SET frames = excluded.frames, passed = excluded.passed, ask = excluded.ask, secs = excluded.secs, shape = excluded.shape, res = excluded.res, shown = excluded.shown',
    ),
    gone: db.prepare('UPDATE desk_shots SET gone = ? WHERE email = ? AND card = ?'),
    byAgent: db.prepare('UPDATE desk_shots SET agent = 1 WHERE email = ? AND card = ?'),
    dropCard: db.prepare('DELETE FROM desk_shots WHERE email = ? AND card = ?'),
    refs: db.prepare('SELECT * FROM desk_shot_refs WHERE email = ? AND card = ? ORDER BY at, rowid'),
    ref: db.prepare('SELECT * FROM desk_shot_refs WHERE id = ? AND email = ?'),
    addRef: db.prepare('INSERT INTO desk_shot_refs (id, email, card, kind, size, at) VALUES (?, ?, ?, ?, ?, ?)'),
    refAt: db.prepare('UPDATE desk_shot_refs SET at = ? WHERE id = ?'),
    refByAgent: db.prepare('UPDATE desk_shot_refs SET agent = 1 WHERE id = ?'),
    dropRef: db.prepare('DELETE FROM desk_shot_refs WHERE id = ?'),
    run: db.prepare('SELECT * FROM desk_shot_runs WHERE id = ? AND email = ?'),
    runs: db.prepare('SELECT * FROM desk_shot_runs WHERE email = ? AND card = ? ORDER BY at DESC, rowid DESC'),
    going: db.prepare("SELECT * FROM desk_shot_runs WHERE state IN ('asking', 'working')"),
    begin: db.prepare(
      "INSERT INTO desk_shot_runs (id, email, card, at, ask, secs, shape, res, refs, state, job, about, cost, problem, size, ended, leave, own, frames) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'asking', '', ?, NULL, '', 0, 0, ?, ?, ?)",
    ),
    job: db.prepare("UPDATE desk_shot_runs SET job = ?, state = 'working', problem = '', ended = 0 WHERE id = ?"),
    end: db.prepare('UPDATE desk_shot_runs SET state = ?, problem = ?, cost = ?, size = ?, ended = ? WHERE id = ?'),
    noted: db.prepare('UPDATE desk_shot_runs SET noted = 1 WHERE id = ? AND noted = 0'),
    dropRun: db.prepare('DELETE FROM desk_shot_runs WHERE id = ?'),
    trim: db.prepare("DELETE FROM desk_shot_runs WHERE state = 'deleted' AND at < ?"),
    spent: db.prepare('SELECT SUM(COALESCE(cost, about)) AS n FROM desk_shot_runs WHERE email = ? AND at > ?'),
    under: db.prepare(
      "SELECT DISTINCT leave FROM desk_shot_runs WHERE email = ? AND leave <> '' AND state IN ('asking', 'working')",
    ),
    spentUnder: db.prepare('SELECT SUM(COALESCE(cost, about)) AS n FROM desk_shot_runs WHERE email = ? AND leave = ?'),
    limit: db.prepare('SELECT most FROM desk_shot_limits WHERE email = ?'),
    setLimit: db.prepare(
      'INSERT INTO desk_shot_limits (email, most) VALUES (?, ?) ON CONFLICT DO UPDATE SET most = excluded.most',
    ),
  };
  const who = (email) => String(email).toLowerCase(),
    at = (id) => path.join(dir, id),
    no = (status, error) => ({ status, error });
  const newId = () => crypto.randomBytes(16).toString('hex'),
    drop = (id) => fs.rmSync(at(id), { force: true });
  const going = new Map(); // a run's id → what stops it
  const coming = new Map(); // a picture's id, while its pieces come in → { email, card, size, at }
  const doors = new Map(); // what an agent's address for pictures ends with → { email, conn, card, ids, got, until }
  const takes = new Map(); // what an agent's address for a clip ends with → { email, conn, run, until }
  const changed = new Map(); // email → when an agent last changed a card, for the pages that are open
  const leave = makeLeave({ db, agents, most: HIGHEST, trail, now, used: (e, id) => q.spentUnder.get(e, id).n || 0 });
  const turn = makeLine(); // pictures go out for one clip at a time
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Files that a restart left half done.
  for (const f of fs.readdirSync(dir)) if (/\.(part|new)$/.test(f)) drop(f);

  const isHere = (e, card) => desk.list(e).some((b) => b.layout.panes.some((p) => p.id === card && p.app === APP));
  const cardOf = (e, card) =>
    q.card.get(e, card) || {
      email: e,
      card,
      ask: '',
      secs: 6,
      shape: '16:9',
      res: '720p',
      shown: '',
      frames: 0,
      passed: '',
    };
  const put = (c) => q.keep.run(c.email, c.card, c.ask, c.secs, c.shape, c.res, c.shown, c.frames, c.passed);
  const limitOf = (e) => q.limit.get(e)?.most ?? LIMIT,
    spentBy = (e) => q.spent.get(e, now() - DAY).n || 0;
  const busy = (r) => r.state === 'asking' || r.state === 'working';
  const show = (r) => ({
    id: r.id,
    at: r.at,
    ask: r.ask,
    secs: r.secs,
    shape: r.shape,
    res: r.res,
    refs: r.refs,
    state: r.state,
    about: r.about,
    cost: r.cost,
    problem: r.problem,
    size: r.size,
    ended: r.ended,
    ...(r.frames ? { frames: true } : {}),
    ...(r.leave ? { byAgent: true } : {}),
    ...(r.job && r.state === 'unsure' ? { again: true } : {}),
  });

  /** Everything the card shows. */
  function state(email, card) {
    const e = who(email);
    sweep(e);
    if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
    q.gone.run(0, e, card); // a look at it, even between two sweeps, ends its week
    const { ask, secs, shape, res, shown, agent, frames, passed } = cardOf(e, card),
      use = { card };
    return {
      status: 200,
      ask,
      secs,
      shape,
      res,
      shown,
      frames: !!frames,
      passed,
      refs: q.refs.all(e, card).map(({ id, size }) => ({ id, size })),
      runs: q.runs
        .all(e, card)
        .filter((r) => r.state !== 'deleted')
        .map(show),
      model: { name: MODEL.name, second: MODEL.second },
      spent: spentBy(e),
      limit: limitOf(e),
      ...(agent ? { byAgent: true, ...(waits(e, card) ? { waits: waits(e, card) } : {}) } : {}),
      ...leave.shown(e),
      hasKey: hasKey(e),
      keyNo: whyNot(e, { service: 'gemini' }, use),
    };
  }
  /**
   * Cards that have been gone for a week take their files with them. Undo and a board's history bring one back until then, and one among its board's closed cards keeps them.
   * The week starts when a sweep first finds the card missing. Nobody may have opened a Video card for longer than that.
   */
  const swept = new Map();
  function sweep(e) {
    if ((swept.get(e) || 0) > now() - 3600_000) return;
    swept.set(e, now());
    q.trim.run(now() - DAY);
    const on = new Set(desk.list(e).flatMap((b) => b.layout.panes.filter((p) => p.app === APP).map((p) => p.id)));
    const kept = new Set([...desk.closed.ids(e), ...desk.away.cards(e)]); // it may still come back from its board's closed cards, or with a closed board
    for (const c of q.cards.all(e)) {
      if (on.has(c.card)) {
        if (c.gone) q.gone.run(0, e, c.card);
        continue;
      }
      if (!c.gone) {
        q.gone.run(now(), e, c.card);
        continue;
      }
      const runs = q.runs.all(e, c.card);
      if (kept.has(c.card) || c.gone > now() - GONE || runs.some(busy)) continue;
      for (const r of runs) {
        drop(r.id);
        q.dropRun.run(r.id);
      }
      for (const r of q.refs.all(e, c.card)) {
        drop(r.id);
        q.dropRef.run(r.id);
      }
      q.dropCard.run(e, c.card);
    }
  }

  /** Keep what was changed on the card: { ask, secs, shape, res, shown, frames, passed }, each if it's there; and order: the ids of its pictures, as they should be. */
  function save(email, card, b) {
    const e = who(email);
    if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
    const c = { ...cardOf(e, card) };
    if (b?.ask !== undefined) {
      if (typeof b.ask !== 'string' || b.ask.length > ASK) return no(400, `A prompt has at most ${ASK} characters.`);
      c.ask = b.ask;
    }
    if (b?.secs !== undefined) {
      if (!Number.isInteger(b.secs) || b.secs < SHORTEST || b.secs > LONGEST)
        return no(400, `A clip is ${SHORTEST} to ${LONGEST} seconds long.`);
      c.secs = b.secs;
    }
    if (b?.shape !== undefined) {
      if (!SHAPES.includes(b.shape)) return no(400, 'It can’t have that shape.');
      c.shape = b.shape;
    }
    if (b?.res !== undefined) {
      if (!Object.hasOwn(MODEL.second, b.res)) return no(400, 'It can’t be that sharp.');
      c.res = b.res;
    }
    if (b?.shown !== undefined) {
      const r = q.run.get(String(b.shown), e);
      if (r?.card !== card || !r.size) return no(404, 'That clip isn’t kept any more.');
      c.shown = r.id;
    }
    if (b?.frames !== undefined) {
      if (typeof b.frames !== 'boolean') return no(400, 'frames is true or false.');
      c.frames = b.frames ? 1 : 0;
    }
    if (b?.passed !== undefined) {
      if (typeof b.passed !== 'string' || !/^\d{1,9} \d{1,10}$|^$/.test(b.passed))
        return no(400, 'That isn’t the sum of a text.');
      c.passed = b.passed;
    }
    if (b?.order !== undefined) {
      const had = q.refs.all(e, card),
        ids = Array.isArray(b.order) ? b.order.map(String) : [];
      if (ids.length !== had.length || new Set(ids).size !== ids.length || !had.every((r) => ids.includes(r.id)))
        return no(409, 'Its pictures changed just now. Look at them again.');
      const first = Math.min(...had.map((r) => r.at));
      ids.forEach((id, i) => q.refAt.run(first + i, id));
    }
    put(c);
    return { status: 200 };
  }
  /** The most that clips may cost in 24 hours, for all of this person's Video cards together. */
  function setLimit(email, most) {
    if (typeof most !== 'number' || !(most >= 0 && most <= HIGHEST))
      return no(400, `Choose a limit from $0 to $${HIGHEST}.`);
    q.setLimit.run(who(email), Math.round(most * 100) / 100);
    return { status: 200, limit: limitOf(who(email)) };
  }
  /** Whether that's more than now. */
  const raises = (email, most) => typeof most === 'number' && most > limitOf(who(email));

  // ---------- the pictures it starts from ----------
  /** One piece of a picture, in order: from is where it goes, whole how large it will be. The last one makes it one of the card's. */
  function addRef(email, card, id, from, whole, bytes) {
    const e = who(email),
      file = at(`${id}.part`);
    if (!ID.test(id) || !Number.isInteger(whole) || !(whole > 0) || !Number.isInteger(from) || !bytes.length)
      return no(400, 'That isn’t a piece of a picture.');
    if (whole > REF_SIZE) return no(413, 'That picture is too big.');
    for (const [k, c] of coming)
      if (c.at < now() - 10 * 60_000) {
        coming.delete(k);
        drop(`${k}.part`);
      }
    let c = coming.get(id);
    if (from === 0 && !c) {
      if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
      if (q.ref.get(id, e) || fs.existsSync(at(id))) return no(409, 'That picture is here already.');
      if (
        q.refs.all(e, card).length + [...coming.values()].filter((x) => x.email === e && x.card === card).length >=
        REFS
      )
        return no(409, `A clip starts from ${REFS} pictures at most.`);
      const none = noRoom(e, whole);
      if (none) return no(409, none);
      if (coming.size >= 30) return no(429, 'Too many pictures at once. Try again in a moment.');
      coming.set(id, (c = { email: e, card, size: 0, at: now() }));
      fs.writeFileSync(file, '', { mode: 0o600 });
    }
    if (!c || c.email !== e || c.card !== card) return no(409, 'Start that picture again.');
    if (from + bytes.length <= c.size) return { status: 200, size: c.size }; // sent twice: its answer got lost
    const fail = (status, error) => {
      coming.delete(id);
      drop(`${id}.part`);
      return no(status, error);
    };
    if (from !== c.size || from + bytes.length > whole) return fail(409, 'Start that picture again.');
    fs.appendFileSync(file, bytes);
    c.size += bytes.length;
    c.at = now();
    if (c.size < whole) return { status: 200, size: c.size };
    const all = fs.readFileSync(file),
      kind = kindOf(all),
      size = kind && sizeOf(all);
    if (!size || !(size.w > 0 && size.w <= WIDEST && size.h > 0 && size.h <= WIDEST))
      return fail(415, 'That isn’t a picture Hetu can use. Try a JPEG or a PNG.');
    fs.renameSync(file, at(id));
    coming.delete(id);
    q.addRef.run(id, e, card, kind, whole, now());
    if (!q.card.get(e, card)) put(cardOf(e, card));
    return { status: 200, size: whole, done: true };
  }
  function dropRef(email, card, id) {
    const r = q.ref.get(String(id), who(email));
    if (r?.card !== card) return no(404, 'That picture isn’t here any more.');
    if (q.runs.all(r.email, card).some((x) => x.state === 'asking'))
      return no(409, 'It’s being sent just now. Try again in a moment.');
    q.dropRef.run(r.id);
    drop(r.id);
    return { status: 200 };
  }

  // ---------- an agent that fills a card in ----------
  const waits = (e, card) => {
    const d = [...doors.values()].find((x) => x.email === e && x.card === card && x.until > now());
    return d ? d.ids.length - d.got : 0;
  };
  /**
   * What an agent puts on a card: a = { prompt, seconds, shape, sharpness, pictures, frames }, each if it's there. fresh: the card is one it's adding
   * just now, which isn't on a saved board yet. pictures is how many it's going to send: they take the place of the ones agents sent before.
   * Nothing here makes a clip, and a card that a person added is theirs alone. Answers { status, title, was, open }: open(conn) gives the
   * address for the pictures, to that agent, for once the board is saved. title: only with a new prompt, since agents read it, and the one there may be theirs.
   */
  function fill(email, card, a, fresh = false) {
    const e = who(email),
      had = q.card.get(e, card);
    if (!fresh && !had?.agent)
      return no(
        400,
        'Fran put that Video card there, so only Fran changes it. You can add one of your own with board_add_card.',
      );
    const c = { ...cardOf(e, card) },
      refs = q.refs.all(e, card);
    if (a.prompt !== undefined) {
      if (typeof a.prompt !== 'string' || !a.prompt.trim() || a.prompt.length > ASK)
        return no(400, `prompt says what the clip shows, in up to ${ASK} characters.`);
      c.ask = a.prompt.trim();
    }
    if (a.seconds !== undefined) {
      if (!Number.isInteger(a.seconds) || a.seconds < SHORTEST || a.seconds > LONGEST)
        return no(400, `seconds is a whole number from ${SHORTEST} to ${LONGEST}.`);
      c.secs = a.seconds;
    }
    if (a.shape !== undefined) {
      if (!Object.hasOwn(SHAPED, a.shape)) return no(400, 'shape is wide or tall for a Video card.');
      c.shape = SHAPED[a.shape];
    }
    if (a.sharpness !== undefined) {
      if (!Object.hasOwn(MODEL.second, a.sharpness))
        return no(400, `sharpness is one of: ${Object.keys(MODEL.second).join(', ')}.`);
      c.res = a.sharpness;
    }
    if (a.frames !== undefined) {
      if (typeof a.frames !== 'boolean') return no(400, 'frames is true or false.');
      c.frames = a.frames ? 1 : 0;
    }
    if (a.pictures !== undefined) {
      if (!Number.isInteger(a.pictures) || a.pictures < 0 || a.pictures > REFS)
        return no(400, `pictures is how many you’ll send, 0 to ${REFS}.`);
      if (refs.some((r) => !r.agent))
        return no(409, 'Fran put pictures on that card, so only Fran changes its pictures.');
      if (q.runs.all(e, card).some((r) => r.state === 'asking'))
        return no(409, 'A clip is being sent just now. Try again in a moment.');
    }
    put(c);
    q.byAgent.run(e, card);
    return {
      status: 200,
      ...(fresh || a.prompt !== undefined ? { title: titled(c.ask) } : {}),
      was: had?.ask || '',
      about: estimate(c),
      secs: c.secs,
      open: (conn = '') => {
        changed.set(e, now());
        if (a.pictures === undefined) return null;
        for (const [k, d] of doors) if (d.email === e && d.card === card) doors.delete(k);
        for (const r of refs) {
          q.dropRef.run(r.id);
          drop(r.id);
        }
        if (!a.pictures) return null;
        const token = opened(doors, { email: e, conn, card, ids: Array.from({ length: a.pictures }, newId), got: 0 });
        return { address: `${base}/shot-pictures/${token}`, minutes: OPEN_FOR / 60_000 };
      },
    };
  }
  /** A piece of a picture, sent to an agent's address. n: which picture, from 0. They come one after the other, since that's how the prompt counts them. */
  function sentIn(token, n, from, whole, bytes) {
    const d = behind(doors, token);
    if (!d) return no(404, 'This address doesn’t work any more. board_set_card with pictures gives a new one.');
    const held = desk.locks.agent(d.email, d.card);
    if (held) return no(403, held.error);
    if (desk.lampsFrom(d.email).has(d.card))
      return no(403, 'That card leads to a Lights card with real lamps now, so only Fran can change it, on the desk.');
    if (n < d.got) return { status: 200, done: true, left: d.ids.length - d.got }; // its last piece, sent twice
    if (n !== d.got || n >= d.ids.length) return no(409, `Send picture ${d.got} next.`);
    const { status, ...rest } = addRef(d.email, d.card, d.ids[n], from, whole, bytes);
    if (status !== 200) {
      d.ids[n] = newId();
      return { status, ...rest };
    }
    if (rest.done) {
      q.refByAgent.run(d.ids[n]);
      d.got++;
      changed.set(d.email, now());
      if (d.got === d.ids.length) doors.delete(token);
    }
    return { status, ...rest, left: d.ids.length - d.got };
  }
  /** An agent's address for something: made here, and forgotten after half an hour or when there are too many. */
  function opened(map, what) {
    for (const [k, d] of map) if (d.until <= now()) map.delete(k);
    while (map.size >= OPEN_AT_ONCE) map.delete(map.keys().next().value);
    const token = crypto.randomBytes(24).toString('hex');
    map.set(token, { ...what, until: now() + OPEN_FOR });
    return token;
  }
  /** What an address stands for, or null. It works only while the agent it was made for is connected and not paused. */
  function behind(map, token) {
    const d = map.get(String(token));
    if (d && d.until > now() && still(d.email, d.conn)) return d;
    map.delete(String(token));
    return null;
  }
  /** The leaves that a clip is being made under now, also one that has ended since: it's paid for, so it's finished. */
  const under = (email) => q.under.all(who(email)).map((r) => r.leave);
  /** An agent was paused, or, without conn, its person signed out: its leave and its addresses end. */
  function shut(email, conn, why) {
    const e = who(email);
    for (const map of [doors, takes])
      for (const [k, d] of map) if (d.email === e && (conn === undefined || d.conn === conn)) map.delete(k);
    leave.end(e, { conn, why });
  }
  /**
   * An agent's own two tools, conn being its connection. video_make presses Make on a card that an agent added, while its person gives it leave.
   * video_get says how the card's clips went, and where to fetch the one that's on it. Answers { status, ... } or { status, message }.
   */
  function tool(email, name, a, conn) {
    const e = who(email),
      card = String(a?.card ?? ''),
      not = (status, message) => ({ status, message });
    if (!isHere(e, card)) return not(404, 'There’s no Video card with that id on a board.');
    if (!q.card.get(e, card)?.agent)
      return not(
        403,
        'Fran put that Video card there, so its clips are Fran’s to make and to give. Add a card of your own with board_add_card.',
      );
    const hers = closed(e, card); // looked at each time, so a card that such data reached later is covered with the clips it has
    if (name === 'video_make') {
      const held = desk.locks.agent(e, card);
      if (held) return not(403, held.error);
      if (desk.locks.marked(e).has(card))
        return not(403, 'Fran marked this card as Live, so only Fran presses Make on it. Nothing was made.');
      const l = leave.on(e),
        c = cardOf(e, card),
        about = estimate(c),
        refs = q.refs.all(e, card),
        last = q.runs.all(e, card)[0];
      if (!l || l.conn !== conn)
        return not(
          403,
          `Fran hasn’t given you leave to make clips, so nothing was made. This one costs about ${money(about)}. Fran can press Make on the card, or let you: under the prompt, the line with the length opens the settings, and there “An AI may press Make”.`,
        );
      if (refs.some((r) => !r.agent))
        return not(403, 'Fran put a picture on that card, so only Fran makes clips with it. Nothing was made.');
      if (hers)
        return not(
          403,
          'Fran’s own data, or other people’s words, reached that card, so only Fran makes clips on it. Nothing was made. Add a card of your own with board_add_card.',
        );
      if (waits(e, card))
        return not(409, `The card still waits for pictures: ${waits(e, card)} to come. Send them first.`);
      if (about > l.most - l.spent + 1e-9)
        return not(
          409,
          `This would cost about ${money(about)}, and ${money(Math.max(0, l.most - l.spent))} is left of the ${money(l.most)} Fran lets you spend. Nothing was made. Ask Fran.`,
        );
      // An agent whose answer got lost tries again, so the same clip is paid for twice only when it says so.
      if (
        last &&
        !busy(last) &&
        last.state !== 'failed' &&
        a.again !== true &&
        last.at > (refs.at(-1)?.at ?? 0) &&
        last.ask === c.ask &&
        last.secs === c.secs &&
        last.shape === c.shape &&
        last.res === c.res &&
        last.refs === refs.length &&
        last.frames === c.frames
      )
        return not(
          409,
          'It was made already, just as the card is now. See video_get. To pay for another one, give again: true.',
        );
      const r = make(e, card, undefined, l);
      if (r.status !== 200) return not(r.status, `Nothing was made. The card says to Fran: “${r.error}”`);
      changed.set(e, now());
      return {
        status: 200,
        card,
        clip: r.run,
        costs_about: money(about),
        left_after: money(Math.max(0, l.most - l.spent - about)),
        next: 'It takes a minute or a few. Look with video_get, every 30 seconds or so. Don’t call video_make again for it.',
      };
    }
    const c = cardOf(e, card),
      clips = q.runs
        .all(e, card)
        .filter((r) => r.state !== 'deleted')
        .slice(0, 10),
      here = clips.find((r) => r.id === c.shown && r.size),
      l = leave.on(e);
    return {
      status: 200,
      card,
      making: clips.some(busy),
      clips: clips.map((r) => ({
        id: r.id,
        state: r.state,
        at: new Date(r.at).toISOString(),
        seconds: r.secs,
        cost: r.cost === null ? `about ${money(r.about)}` : money(r.cost),
        ...(r.problem ? { problem: hers || r.own ? 'The card says what went wrong, to Fran.' : r.problem } : {}),
        ...(r.id === c.shown ? { on_the_card: true } : {}),
      })),
      ...(here && (hers || here.own)
        ? {
            next: 'The clip on the card has something of Fran’s in it, or could have, so only Fran can give it to you.',
          }
        : {}),
      ...(here && !here.own && !hers
        ? {
            download: {
              clip: here.id,
              from: `${base}/shot-clips/${opened(takes, { email: e, conn, run: here.id })}`,
              minutes: OPEN_FOR / 60_000,
              bytes: here.size,
              how: 'An MP4, with GET. The address is a secret for this clip.',
            },
          }
        : {}),
      ...(l && l.conn === conn
        ? { leave: { left: money(Math.max(0, l.most - l.spent)), until: new Date(l.until).toISOString() } }
        : {}),
    };
  }
  /** The file behind an agent's address for a clip, as file() gives it, or null. */
  function taken(token) {
    const t = behind(takes, token),
      r = t && q.run.get(t.run, t.email);
    return r && !r.own && !closed(t.email, r.card) ? file(t.email, t.run) : null;
  }
  /** When an agent last changed one of this person's cards, or 0. */
  const stamp = (email) => changed.get(who(email)) || 0;

  // ---------- asking Google ----------
  /** A request to Google with the key. It goes to that one address and follows no redirect, which would take the key along. */
  const ask = (r, key, to, signal, { method = 'GET', body, length } = {}) =>
    (google?.out(r.email, r.card, ['clip', 'look', 'cancel']) || fetchImpl)(`${BASE}${to}`, {
      method,
      signal,
      redirect: 'error',
      headers: {
        'x-goog-api-key': key,
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
        ...(length ? { 'content-length': String(length) } : {}),
      },
      ...(body ? { body, duplex: 'half' } : {}),
    });
  /** Google's own words for what went wrong, in short. They're shown as text. */
  const words = (j) => {
    const x = Array.isArray(j) ? j[0] : j,
      m = x?.error?.message;
    return typeof m === 'string' ? m.replace(/\s+/g, ' ').slice(0, 300) : '';
  };
  /** Why Google refused, for the card. */
  const down = (said, status) =>
    elsewhere(said)
      ? `${wrongPlace('Google')} Nothing was spent.`
      : `Google turned this down: ${said || (status ? `it answered ${status}` : 'it didn’t say why')}`;
  const json = async (r) => {
    const t = await r.text().catch(() => '');
    try {
      return JSON.parse(t.slice(0, 200_000));
    } catch {
      return null;
    }
  };
  const end = (r, state, problem = '', cost = null, size = 0) => {
    q.end.run(state, problem, cost, size, now(), r.id);
    onEnd(r, state);
    if (state === 'unsure') note(r, { cost: cost ?? r.about }); // it may be paid for, so it counts as if it were
  };
  /** What a clip used, for the key's own count and the Usage cards: once for each clip, however often it's looked for. Neither may stop a clip that's here from being kept. */
  function note(r, { cost = null, usage = null, failed = false, refused = false }) {
    if (!q.noted.run(r.id).changes) return;
    const uses =
      failed && !cost
        ? []
        : [
            {
              model: MODEL.id,
              in: Number(usage?.total_input_tokens) || 0,
              out: Number(usage?.total_output_tokens) || 0,
              cost: cost ?? r.about,
            },
          ];
    try {
      counted(r.email, { service: 'gemini' }, { card: r.card, uses, failed: failed ? 1 : 0, refused });
      spent(r.email, r.card, { uses, failed: failed ? 1 : 0 });
    } catch (err) {
      console.error('video card:', String(err.message || err));
    }
  }

  /** Make one: what's saved on the card now, once. seen: what the page showed when Make was pressed, { ask, secs, shape, res, frames, refs: their ids }. under: the leave an agent presses it by. */
  function make(email, card, seen, under = null) {
    const e = who(email);
    if (halted(e)) return no(409, haltedFor(e));
    if (!isHere(e, card)) return no(404, 'That card isn’t on a saved board.');
    const c = cardOf(e, card),
      about = estimate(c),
      refs = q.refs.all(e, card),
      all = q.going.all().filter((r) => r.email === e);
    if (!c.ask.trim()) return no(400, 'Write what the clip should show first.');
    if (
      seen !== undefined &&
      JSON.stringify([seen?.ask, seen?.secs, seen?.shape, seen?.res, !!seen?.frames, seen?.refs]) !==
        JSON.stringify([c.ask, c.secs, c.shape, c.res, !!c.frames, refs.map((r) => r.id)])
    )
      return no(
        409,
        'This card changed just before you pressed, so nothing was made. Look at it again, then press Make.',
      );
    if (all.some((r) => r.card === card)) return no(409, 'It’s making one already.');
    if (all.length >= AT_ONCE) return no(409, `${AT_ONCE} clips are being made already. Wait for one of them.`);
    // One picture needs no tag: there's only one that can be meant.
    if (c.frames) {
      if (!refs.length || refs.length > ENDS)
        return no(
          400,
          refs.length
            ? 'A clip has one picture to start with and one to end with. Take the others out.'
            : 'Add the picture it starts with, and the one it ends with if you like.',
        );
      if (refs.length === ENDS && c.secs > BETWEEN)
        return no(400, `From one picture to another takes ${BETWEEN} seconds at most. Choose a shorter length.`);
      if (/<IMAGE_REF_\d+>/.test(c.ask))
        return no(400, 'Pictures to start and end with need no tags. Take them out of the prompt.');
    } else if (
      (refs.length > 1 && refs.some((_, i) => !c.ask.includes(`<IMAGE_REF_${i}>`))) ||
      new RegExp(`<IMAGE_REF_(?!(?:${refs.map((_, i) => i).join('|') || 'x'})>)`).test(c.ask)
    )
      return no(
        400,
        refs.length > 1
          ? 'The prompt has to name each picture, and no others. Tap a picture to put its tag in.'
          : 'The prompt names a picture that isn’t here. Add it, or take its tag out.',
      );
    const left = limitOf(e) - spentBy(e);
    if (about > left + 1e-9)
      return no(
        409,
        `This would cost about ${money(about)}, and ${money(Math.max(0, left))} is left of your ${money(limitOf(e))} for 24 hours. You can change the limit under the prompt.`,
      );
    // It has to fit before it's paid for. The ones being made count as large as they can get.
    const full = noRoom(
      e,
      [...all, c].reduce((n, r) => n + MODEL.bytes[r.res] * r.secs, 0),
    );
    if (full) return no(409, full);
    const why = whyNot(e, { service: 'gemini' }, { card });
    if (why) return no(409, why);
    if (!may(e)) return no(403, 'You can’t make clips here.');
    const off = google?.missing(e);
    if (off) return no(409, off);
    let key = '';
    try {
      if (under) trail.act({ do: 'clip-by-agent', who: e, by: under.conn, leave: under.id, card, about });
      key = keyFor(e, 'gemini', { card });
    } catch (err) {
      console.error('video card:', String(err.message || err));
      return no(503, 'Hetu can’t note down that your key is used, so it didn’t ask. Nothing was spent.');
    }
    if (!key) return no(409, 'This card needs your Google API key.');
    const id = newId();
    q.begin.run(
      id,
      e,
      card,
      now(),
      c.ask,
      c.secs,
      c.shape,
      c.res,
      refs.length,
      about,
      under?.id || '',
      refs.some((r) => !r.agent) || closed(e, card) ? 1 : 0,
      c.frames,
    );
    run(id, e, (r, signal) => send(r, key, refs, signal));
    return { status: 200, run: id };
  }
  /** Do something for a clip that's being made. Whatever goes wrong is written on it. */
  function run(id, e, what) {
    const stop = new AbortController();
    going.set(id, stop);
    const done = (async () => {
      try {
        await what(q.run.get(id, e), stop.signal);
      } catch (err) {
        const r = q.run.get(id, e);
        if (r && busy(r)) {
          console.error('video card:', String(err.message || err));
          end(
            r,
            'unsure',
            stop.signal.aborted
              ? 'Stopped. It may have cost something all the same.'
              : 'Something went wrong here before the clip came. It may have cost something all the same.',
          );
        }
      } finally {
        going.delete(id);
      }
    })();
    stop.done = done;
  }

  async function send(r, key, refs, signal) {
    const files = refs.map((f) => {
      const path = at(f.id),
        b = Buffer.alloc(12),
        h = fs.openSync(path, 'r');
      try {
        fs.readSync(h, b, 0, 12, 0);
        return { path, size: fs.fstatSync(h).size, kind: f.kind, starts: b.toString('base64') };
      } finally {
        fs.closeSync(h);
      }
    });
    const stands = files.map((f) => [standIn(f), f]);
    const body = (background) =>
      JSON.stringify({
        model: MODEL.id,
        input: [
          ...stands.map(([data, f]) => ({ type: 'image', mime_type: f.kind, data })),
          { type: 'text', text: r.ask },
        ],
        response_format: {
          type: 'video',
          aspect_ratio: r.shape,
          resolution: r.res,
          duration: `${r.secs}s`,
          delivery: 'uri',
        },
        generation_config: {
          video_config: { task: r.frames ? 'image_to_video' : files.length ? 'reference_to_video' : 'text_to_video' },
        },
        ...(background ? { background: true, store: true } : {}),
      });
    const post = async (background) => {
      const limited = AbortSignal.any([AbortSignal.timeout(SEND), signal]),
        sent = await turn(limited);
      let whole;
      try {
        whole = withPictures(body(background), stands, sent);
        return await ask(r, key, '/interactions', limited, { method: 'POST', body: whole.bits, length: whole.length });
      } finally {
        sent();
      }
    };
    let res;
    try {
      res = await post(true);
      if (res.status === 400) {
        // Turned away for how it was asked, so nothing was made or paid. Only when waiting in the background is what Google minds is it asked the other way.
        const said = words(await json(res));
        if (!/background/i.test(said)) {
          note(r, { failed: true });
          return end(r, 'failed', down(said), 0);
        }
        res = await post(false);
      }
    } catch (err) {
      if (err.byComputer && err.offline)
        return end(r, 'failed', `${err.message}${/[.!?]$/.test(err.message) ? '' : '.'} Nothing was spent.`, 0);
      if (['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(err.cause?.code))
        return end(r, 'failed', 'Google can’t be reached just now. Nothing was spent.', 0);
      return end(
        r,
        'unsure',
        `${signal.aborted ? 'Stopped' : 'The connection to Google broke'} before it said it had the prompt. It may have cost something all the same.`,
      );
    }
    if (!res.ok) {
      const said = words(await json(res)),
        sure = res.status < 500;
      note(r, {
        failed: true,
        refused: res.status === 401 || /API key not valid/i.test(said),
        ...(sure ? {} : { cost: r.about }),
      });
      return sure
        ? end(
            r,
            'failed',
            res.status === 429 ? `Google says it’s too much for now: ${said || 'try later'}` : down(said, res.status),
            0,
          )
        : end(r, 'unsure', 'Google had trouble of its own. It may have cost something all the same.');
    }
    const got = await read(res);
    const job = /^[\w.\-/]{1,300}$/.test(String(got.json?.id || '')) ? String(got.json.id) : '';
    if (job) q.job.run(job, r.id);
    if (await settle(q.run.get(r.id, r.email), key, got, signal)) return;
    if (!job) return end(r, 'unsure', 'Google’s answer couldn’t be read. It may have cost something all the same.');
    await follow(q.run.get(r.id, r.email), key, signal);
  }
  const read = (res) => readSpilling(res.body, () => at(`${newId()}.new`), CLIP);

  /** Ask how far it is until it's over. These requests cost nothing, so one that fails is asked again. */
  async function follow(r, key, signal) {
    const until = now() + patience;
    for (let failed = 0; ;) {
      await pause(every, signal);
      const why = !may(r.email)
        ? 'You can’t make clips here any more.'
        : whyNot(r.email, { service: 'gemini' }, { card: r.card });
      if (why) return end(r, 'unsure', `${why} Google may have made the clip.`);
      let res = null;
      try {
        res = await ask(
          r,
          key,
          `/interactions/${encodeURIComponent(r.job)}`,
          AbortSignal.any([AbortSignal.timeout(LOAD), signal]),
        );
        if (res.ok) {
          failed = 0;
          if (await settle(r, key, await read(res), signal)) return;
        } else {
          await res.body?.cancel().catch(() => {});
          if ([401, 403, 404].includes(res.status))
            return end(
              r,
              'unsure',
              res.status === 404
                ? 'Google doesn’t have this clip any more.'
                : 'Google no longer takes the key, so the clip can’t be fetched.',
            );
          failed++;
        }
      } catch (err) {
        if (signal.aborted) throw err;
        if (err.tooBig) return end(r, 'unsure', 'The clip is too big to keep here.');
        // Their computer may be asleep. Google keeps the clip, so this goes on waiting for both.
        if (!(err.byComputer && err.offline)) failed++;
        else if (now() > until)
          return end(
            r,
            'unsure',
            'None of your computers is on, so the clip can’t be fetched. Open the Hetu app on your Mac, then look again: that costs nothing.',
          );
      }
      if (now() > until || failed > 20)
        return end(r, 'unsure', 'Google hasn’t finished it yet. Look again in a while: that costs nothing.');
    }
  }
  const pause = (ms, signal) =>
    new Promise((go, stop) => {
      if (signal.aborted) return stop(signal.reason);
      const t = setTimeout(() => {
          signal.removeEventListener('abort', off);
          go();
        }, ms),
        off = () => {
          clearTimeout(t);
          stop(signal.reason);
        };
      signal.addEventListener('abort', off, { once: true });
    });

  /** What Google's answer means for this clip. Answers whether it's over. */
  async function settle(r, key, { json: j, files }, signal) {
    try {
      if (
        !j ||
        !['completed', 'failed', 'cancelled', 'incomplete', 'requires_action', 'requires_continuation'].includes(
          j.status,
        )
      )
        return false;
      const cost = costOf(j.usage),
        part = (Array.isArray(j.steps) ? j.steps : [])
          .filter((s) => s?.type === 'model_output')
          .flatMap((s) => (Array.isArray(s.content) ? s.content : []))
          .findLast((x) => x?.type === 'video');
      if (!part) {
        // Google doesn't always say what one that came to nothing cost. Then what it may have cost stays counted.
        note(r, { failed: true, cost: cost ?? r.about, usage: j.usage });
        const said =
          words(j) ||
          (j.status === 'cancelled'
            ? 'It was stopped.'
            : 'Google gave no reason. A prompt or picture it doesn’t allow does this.');
        end(r, 'failed', `No clip came. ${said}`, cost);
        return true;
      }
      const file = at(`${newId()}.new`);
      try {
        const inside = files.get(part.data);
        if (inside) fs.renameSync(inside.path, file);
        else if (typeof part.data === 'string' && part.data)
          fs.writeFileSync(file, Buffer.from(part.data, 'base64'), { mode: 0o600 });
        else await load(r, key, part.uri, file, signal);
        const { size } = fs.statSync(file);
        if (!isClip(file)) throw new Error('not an MP4');
        fs.renameSync(file, at(r.id));
        note(r, { cost: cost ?? r.about, usage: j.usage });
        end(r, 'done', '', cost ?? r.about, size);
        const c = cardOf(r.email, r.card);
        put({ ...c, shown: r.id });
      } catch (err) {
        fs.rmSync(file, { force: true });
        if (signal.aborted) throw err;
        console.error('video card:', String(err.message || err));
        end(
          r,
          'unsure',
          err.tooBig
            ? 'The clip is too big to keep here.'
            : 'Google made the clip, but it didn’t arrive. Look again: that costs nothing.',
          cost,
        );
      }
      return true;
    } finally {
      for (const f of files.values()) fs.rmSync(f.path, { force: true });
    }
  }
  /** Fetch a clip from where Google keeps it for a while. Only its number is taken from the address, so the key can go nowhere else. */
  async function load(r, key, uri, file, signal) {
    const id = /\/files\/([A-Za-z0-9_-]{1,100})(?=[:?/]|$)/.exec(String(uri || ''))?.[1];
    if (!id) throw new Error('no address for the clip');
    for (let n = 0; ; n++) {
      const far = await google?.file(
        r.email,
        r.card,
        key,
        id,
        file,
        AbortSignal.any([AbortSignal.timeout(LOAD), signal]),
      );
      if (far?.size) return;
      const got = far ? null : await ask(r, key, `/files/${id}`, AbortSignal.any([AbortSignal.timeout(QUICK), signal])),
        state = far ? far.state : got.ok ? (await json(got))?.state : '';
      if (state === 'ACTIVE' && !far) break;
      if (state === 'FAILED' || n > 60) throw new Error(`the file is ${state || got?.status}`);
      await pause(every, signal);
    }
    const limited = AbortSignal.any([AbortSignal.timeout(LOAD), signal]);
    let got = await fetchImpl(`${BASE}/files/${id}:download?alt=media`, {
      headers: { 'x-goog-api-key': key },
      redirect: 'manual',
      signal: limited,
    });
    for (let n = 0; got.status >= 300 && got.status < 400; n++) {
      // Google may send it on to where the file is. There it goes without the key, and only to Google.
      const to = new URL(got.headers.get('location') || '', HOST);
      if (
        n > 3 ||
        to.protocol !== 'https:' ||
        to.port ||
        !/(^|\.)(googleapis|googleusercontent)\.com$/.test(to.hostname)
      )
        throw new Error('sent on to somewhere else');
      await got.body?.cancel().catch(() => {});
      got = await fetchImpl(to.href, { redirect: 'manual', signal: limited });
    }
    if (!got.ok || !got.body) throw new Error(`the clip answered ${got.status}`);
    let size = 0;
    await pipeline(
      Readable.fromWeb(got.body),
      async function* (from) {
        for await (const x of from) {
          size += x.length;
          if (size > CLIP) throw Object.assign(new Error('the clip is too big'), { tooBig: true });
          yield x;
        }
      },
      fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }),
    );
  }

  /** Go on with the ones a restart cut off, and look again for one that was lost. Neither makes a new one. */
  function resume(r) {
    let key = '';
    try {
      key =
        may(r.email) && !whyNot(r.email, { service: 'gemini' }, { card: r.card })
          ? keyFor(r.email, 'gemini', { card: r.card })
          : '';
    } catch (err) {
      console.error('video card:', String(err.message || err));
    }
    if (!key) {
      end(r, 'unsure', 'The clip can’t be fetched without your Google key.', r.cost);
      return false;
    }
    q.job.run(r.job, r.id);
    run(r.id, r.email, (x, signal) => follow(x, key, signal));
    return true;
  }
  function start() {
    for (const r of q.going.all())
      if (r.job) resume(r);
      else
        end(
          r,
          'unsure',
          'Hetu restarted before Google said it had the prompt. It may have cost something all the same.',
        );
  }
  function again(email, card, id) {
    const r = q.run.get(String(id), who(email));
    if (r?.card !== card || r.state !== 'unsure' || !r.job) return no(404, 'There’s nothing to look for.');
    if (q.going.all().some((x) => x.email === r.email && x.card === card))
      return no(409, 'Wait for the one it’s making.');
    return resume(r) ? { status: 200 } : no(409, 'This card needs your Google API key.');
  }
  /** Stop waiting, and ask Google to stop too. What's done by then may be paid for. */
  async function stop(email, card) {
    const r = q.runs.all(who(email), card).find(busy),
      s = r && going.get(r.id);
    if (!s) return { status: 200 };
    s.abort();
    await s.done;
    const after = q.run.get(r.id, r.email);
    if (after.job && after.state === 'unsure')
      try {
        const key = keyFor(r.email, 'gemini', { card });
        if (key)
          await (
            await ask(after, key, `/interactions/${encodeURIComponent(after.job)}/cancel`, AbortSignal.timeout(QUICK), {
              method: 'POST',
              body: '{}',
            })
          ).body?.cancel();
      } catch (err) {
        console.error('video card:', String(err.message || err));
      }
    return { status: 200 };
  }

  // ---------- the clips ----------
  /** Delete one. What it cost stays counted until its 24 hours are over. */
  function remove(email, card, id) {
    const r = q.run.get(String(id), who(email));
    if (r?.card !== card) return no(404, 'That clip isn’t here any more.');
    if (busy(r)) return no(409, 'Stop it first.');
    drop(r.id);
    if (r.at > now() - DAY) q.end.run('deleted', '', r.cost, 0, r.ended, r.id);
    else q.dropRun.run(r.id);
    const c = cardOf(r.email, card);
    if (c.shown === r.id) put({ ...c, shown: q.runs.all(r.email, card).find((x) => x.size)?.id || '' });
    return { status: 200 };
  }
  /** Where a clip or a picture is, { path, kind, size }, or null when this person has none by that id. */
  function file(email, id) {
    const e = who(email),
      run = ID.test(id) && q.run.get(id, e),
      ref = ID.test(id) && !run && q.ref.get(id, e);
    if (!ref && !run?.size) return null;
    try {
      return { path: at(id), kind: ref ? ref.kind : 'video/mp4', size: fs.statSync(at(id)).size };
    } catch {
      return null;
    }
  }
  /** For a test: when nothing is being made any more. */
  const quiet = async () => {
    while (going.size) await Promise.all([...going.values()].map((s) => s.done));
  };
  /** The same words, settings and pictures on a new card (copies.js), without its clips. It's a person's own from now on, so no agent changes it or makes a clip with it. */
  function copy(email, from, card) {
    const e = who(email),
      c = q.card.get(e, from),
      refs = q.refs.all(e, from).filter((r) => fs.existsSync(at(r.id)));
    if (c) put({ ...c, card, shown: '' });
    for (const r of refs) {
      const id = newId();
      fs.copyFileSync(at(r.id), at(id));
      q.addRef.run(id, e, card, r.kind, r.size, now());
    }
    return { status: 200 };
  }

  return {
    copy,
    fill,
    sentIn,
    tool,
    taken,
    shut,
    under,
    leave,
    stamp,
    raises,
    state,
    save,
    setLimit,
    addRef,
    dropRef,
    make,
    stop,
    again,
    remove,
    file,
    /** The clip on a card, by its id, for whoever it's shown to (friends/results.js). Asking isn't a look at the card. */
    shownOn: (email, card) => q.card.get(who(email), card)?.shown || '',
    start,
    quiet,
  };
}

/** What a Range asks for, of a file this large: { from, to }, null for all of it, or false when there's no such stretch. Safari plays a video only this way. */
export function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])),
    to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to && from < size ? { from, to } : false;
}
