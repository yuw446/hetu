// The Hetu client: a small program on a person's own computer (../client) that lets their cards use what is there, such as
// a local AI model. This is the server's side: pairing a computer, knowing what it offers, and handing it jobs.
//
// The client calls out and holds the connection open (server-sent events), so nothing on the person's computer listens and
// no port is opened. Its answers come back as ordinary posts, small ones, because nginx lets 64 KB through at once.
//
// Its token is good for this and nothing else: fetching jobs meant for that computer and answering them. It opens no board,
// note, key or app. Only a hash of it is kept here. What a client says is shown as text, like any answer of a card.
import { abilitiesFor, isWork, offersFor, refusedFor } from './work-computers.js';
import { dayIn, refusedByDay } from './agent-day.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { canOf, makeNoticing } from './able.js';
import { makeWorkload } from './workload.js';
import { eventOf } from './live-event.js';
import { clientUpdate, makeSendUpdate, updateFor, versionFor } from './client-files.js';
import { makeClientNews } from './client-news.js';
import { makeClientAgents } from './client-agents.js';
import { LENT, lentIn, makeClientLent } from './client-lent.js';
import { makeSilence } from './silence.js';

const MAX_COMPUTERS = 10,
  MAX_OFFERS = 100,
  MAX_JOBS = 20; // jobs under way or waiting on one computer
const MAX_TEXT = {
  model: 400_000,
  picture: 3_000_000,
  [LENT]: 3_000_000,
  tool: 90_000,
  render: 4_000,
  agent: 40_000,
  still: 3_000_000,
  hand: 4_000,
}; // characters in one answer. A picture comes as base64, and an emoji of a tool counts twice here
const HELD = 9_000_000; // characters of pictures on their way, from all computers together: this server has little memory
const CODE_MS = 10 * 60_000,
  WRONG_A_MINUTE = 600; // high, so a stranger's guesses don't keep anyone from pairing; at 40 random bits they still get nowhere
const MAX_MS = 10 * 60_000; // the longest one job may take, waiting its turn included
const BEAT = 20_000; // a sign of life, so nothing in between closes a quiet connection
const SEEN = 10 * 60_000; // how old the time a computer was last there may get in the database. Hetu itself knows it to the minute
const QUIET = 150_000; // a client says what it offers every minute; silent this long, it's gone
// What a client may do is fixed in its own record when it's paired. A new kind of ability takes another code, made for that computer and typed
// there (renew), so whoever has a stolen token can't give themselves more.
const ABILITIES = ['model', 'browser', 'open', 'light', 'tool', 'render', 'agent', 'read', 'card'];
// What a computer may offer: models that write, and programs that make pictures. Both take words and give something back, and do nothing else there.
const ENGINES = ['model', 'picture'];
const NEEDS = ['closed', 'silent', 'browse', 'password', 'joiner', 'model']; // why a program for pictures isn't ready, as in desk/boards/due.js
const MAX_JOIN = 6; // the most pictures one that makes pictures may say it joins, as in desk/cords/patch.js
// And what it may hold open for them: live jobs, which take what someone does as it happens. Each needs an ability of its own, because
// whoever has a stolen token could otherwise show a page of their own making and read what is typed there.
const LIVE = ['browser', 'light', 'strip', 'card'];
const UNDER = { strip: 'light', still: 'render' }; // an LED strip comes under the ability for lamps: the yes for each card is at that computer
// Programs there that may get a file from a File card (opened.js), each by name, and Blender for one picture of it (rendered.js). They have an ability of their own too.
const HANDS = ['open', 'still'];
const DRAWN = ['picture', 'still', LENT]; // what gives back a picture
/** Whether a job gives back a picture: made here, or of a render that's done. */
const drawn = (j) => DRAWN.includes(j.engine) || !!j.picture;
// What the owner's connected AIs may use there (far-tools.js): tools of MCP servers that someone switched on at that computer, and renders
// with Blender, which are part of the client. Each has an ability of its own as well.
const TOOLS = ['tool', 'render'];
const sayBy = (by) => (by ? { by } : {}); // who the question there is from (cards/asker.js)
// Asking Google for a card of this person's (google.js). It writes nothing there and opens nothing, and a computer gets Google's key only
// after a yes on the desk for the half it offers, so it needs no ability of its own.
// Copies of the owner's own files (homes.js), each behind a yes on the desk for that computer. It needs no ability of its own for the same reason.
const KEEPS = 'keep',
  TAKES = 'hand', // files for the AIs that work there (../agents/takers.js), with two yeses too
  KEPT_ID = 'files';
// Claude Code, which works on one card with the few tools Hetu hands it for that (agent.js). It has an ability of its own, and nothing but agent.js and xray-agent.js asks it.
const AGENT_NEEDS = ['limit', 'missing', 'signin', 'old', 'account']; // why Claude Code can't answer there: the day's answers are used up, it isn't installed, signed in or new enough, or another account than Work's is
const AGENT = 'agent',
  RUN_MS = 30 * 60_000; // the computer stops one after ten minutes, unless someone there chose longer
const TOKEN = /^hetu_pc_[A-Za-z0-9_-]{43}$/; // one a client made itself: 32 random bytes
const HALF = /^[A-Za-z0-9_-]{43}$/; // a computer's public half, 32 bytes
const BEGIN_MS = 120_000,
  GOOGLE_MS = 12 * 60_000; // how long it may take to begin, waiting its turn there included, and all of it
const MAX_SAID = 8_000_000,
  MAX_FILE = 64 * 1024 * 1024; // bytes of one answer of Google's, and of a clip
const MAX_UNREAD = 1024 * 1024,
  SLOWEST = 250; // bytes a computer may leave unfetched when the next is handed over, and bytes in a ms on a slow line
export const MAX_PART = 4 * 1024 * 1024; // bytes that come at once, as nginx lets through at /desk/client/file/
const USE_MS = 130_000; // a use takes, starting its server included
export const MAX_SHOWN = 500 << 10; // bytes in one picture of a live job
const READY_MS = 30_000,
  ASK_MS = 150_000,
  MAX_BEHIND = 256 << 10; // how long it may take to open, also after a question at that computer, and how much may wait to go down the line
const HAND_MS = 5 * 60_000,
  STILL_MS = 16 * 60_000, // to get the file and render it
  HAND_ASK_MS = 6 * 60_000; // a big file may take a while to get there
const FIELDS = ['number', 'whole', 'yes', 'choice', 'text']; // what a tool may take
/** What the client and this file agreed on: ../client/CONTRACT.md. */
const CONTRACT = 1;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // none that look like another
const OFFER = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,59}$/;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const line = (s, n) =>
  String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
    .slice(0, n);

/** A failure in words for the card. offline: nothing was asked, because the computer isn't there. */
export class ClientTrouble extends Error {
  constructor(message, offline = false) {
    super(message);
    this.offline = offline;
  }
}
/** Someone or something here ended it, so it didn't fail. */
const ended = (message, offline) => Object.assign(new ClientTrouble(message, offline), { stopped: true });

/**
 * allowed(email): whether this person may have computers here, asked again at every use.
 * changed(email): told when one comes, goes, offers something else, or begins or ends an answer (live.js).
 * grace: how long a job waits for a lost connection to come back. took: how long a client has to say it has a job. beat: how often a sign of life goes down an open line.
 */
export function makeClients({
  db,
  allowed = () => true,
  now = Date.now,
  grace = 20_000,
  took = 15_000,
  beat = BEAT,
  changed = () => {},
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_computers (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, system TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '',
      may TEXT NOT NULL DEFAULT '[]', offers TEXT NOT NULL DEFAULT '[]', added_at INTEGER NOT NULL, seen_at INTEGER)`);
  // keeps: its client can keep boards to open without internet (kept.js), as it said last.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_computers') WHERE name = 'keeps'").get())
    db.exec('ALTER TABLE desk_computers ADD COLUMN keeps INTEGER NOT NULL DEFAULT 0');
  const q = {
    all: db.prepare('SELECT * FROM desk_computers WHERE email = ? ORDER BY added_at, id'),
    get: db.prepare('SELECT * FROM desk_computers WHERE id = ?'),
    byToken: db.prepare('SELECT * FROM desk_computers WHERE token = ?'),
    add: db.prepare(
      'INSERT INTO desk_computers (id, email, name, token, system, version, may, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    offer: db.prepare('UPDATE desk_computers SET offers = ?, version = ?, seen_at = ?, keeps = ? WHERE id = ?'),
    drop: db.prepare('DELETE FROM desk_computers WHERE id = ? AND email = ?'),
    renew: db.prepare('UPDATE desk_computers SET token = ?, may = ?, version = ? WHERE id = ? AND token = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  const codes = new Map(); // hash of a code → { email, until, computer }. computer: it lets that one do more, and pairs nothing. In memory: a restart only means asking for another.
  const lines = new Map(); // computer → { res, run, heard, missed, beat }: its open connection
  const jobs = new Map(); // job → { computer, text, next, onText, took, end(error, result) }. A live one has live: { ready, onPicture, onEvent }
  const used = new Map(); // "computer/model" → when it was asked last: it may still be loaded there
  const load = makeWorkload({ db, now }); // what each is doing, and what waits there. Only models and pictures: what is held open or handed over stands in no line
  let said = 0; // counts up each time any computer says something
  const silence = makeSilence({ signs: (id) => lines.get(id)?.sign ?? 0 });
  const met = []; // told when a computer's line opens, with its row
  const back = []; // told when a computer says what it offers, with whose it is
  const seen = new Map(); // computer → when it last said what it offers
  const could = new Map(); // computer → the abilities its client has, as it said last
  let wrong = [];

  // ---------- pairing ----------
  /**
   * A code to type on the computer. It works once, for ten minutes, and a new one takes the place of the last.
   * computer: one that is paired already. Then the code is only for that one, to let it do what its client has learned since.
   */
  function code(email, computer = null) {
    const e = who(email);
    if (computer !== null) {
      if (q.get.get(String(computer))?.email !== e)
        return { status: 404, error: 'That computer isn’t there any more.' };
    } else if (q.all.all(e).length >= MAX_COMPUTERS)
      return { status: 400, error: `${MAX_COMPUTERS} computers is the most. Remove one first.` };
    for (const [k, c] of codes) if (c.email === e || c.until < now()) codes.delete(k);
    const text = Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(''),
      until = now() + CODE_MS;
    codes.set(hash(text), { email: e, until, computer });
    return { status: 200, code: `${text.slice(0, 4)}-${text.slice(4)}`, until };
  }
  /** The code in what a client sent, if it's right and for this: { c }, or { no } with the answer. It's used up by that. computer: the one that sent it, or null. */
  function taken(b, computer) {
    wrong = wrong.filter((t) => t > now() - 60_000);
    if (wrong.length >= WRONG_A_MINUTE)
      return { no: { status: 429, error: 'Too many wrong codes just now. Wait a minute.' } };
    if ((b.contract ?? 1) !== CONTRACT)
      return {
        no: {
          status: 400,
          error:
            'This client and this Hetu are too far apart in version. Download the client again from Hetu’s Settings.',
        },
      };
    const key = hash(
        String(b.code ?? '')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, ''),
      ),
      c = codes.get(key);
    if (!c || c.until < now() || c.computer !== computer || !allowed(c.email)) {
      wrong.push(now());
      return {
        no: {
          status: 403,
          error: 'That code isn’t right, or it’s over ten minutes old. Get a new one in Hetu’s Settings.',
        },
      };
    }
    codes.delete(key);
    return { c };
  }
  const asked = (b, email) => abilitiesFor(email, ABILITIES, b.abilities);
  /** The client's half: the code, for a token of its own. */
  function pair(body) {
    const b = body && typeof body === 'object' ? body : {},
      { c, no } = taken(b, null);
    if (no) return no;
    if (q.all.all(c.email).length >= MAX_COMPUTERS)
      return { status: 400, error: `${MAX_COMPUTERS} computers is the most.` };
    const id = `pc-${crypto.randomBytes(4).toString('hex')}`,
      token = `hetu_pc_${crypto.randomBytes(32).toString('base64url')}`;
    const name = line(b.name, 40) || 'My computer',
      may = asked(b, c.email),
      refused = refusedFor(c.email, b, may);
    if (refused) return { status: 400, error: refused };
    q.add.run(id, c.email, name, hash(token), line(b.system, 40), line(b.version, 20), JSON.stringify(may), now());
    return { status: 200, id, name, token, ...(isWork(c.email) ? { work: true } : {}) };
  }
  /**
   * Let a paired computer do what its client can do now. It takes both: the token it has, and a code made for this very computer, typed there. It stays
   * the same computer, with its name, its cards and its kept boards. The client makes the new token itself and writes it down first, so when this
   * answer gets lost it still has the right one. The old token ends here, and with it any copy of it.
   */
  function renew(row, body) {
    const b = body && typeof body === 'object' ? body : {};
    if (!TOKEN.test(String(b.token))) return { status: 400, error: 'That isn’t a pass Hetu can use.' };
    const { no } = taken(b, row.id);
    if (no) return no;
    if (
      !q.renew.run(hash(b.token), JSON.stringify(asked(b, row.email)), line(b.version, 20), row.id, row.token).changes
    )
      return { status: 409, error: 'That computer changed just now. Get a new code and try again.' };
    endAll(row.id, `${row.name} is connecting again. Run it again.`);
    shut(row.id, 'renewed');
    return { status: 200, id: row.id, may: asked(b, row.email) };
  }
  /** The computer a request comes from, by its token, or null. */
  function from(authorization) {
    const token = /^Bearer (hetu_pc_[\w-]{40,60})$/.exec(String(authorization || ''))?.[1],
      row = token && q.byToken.get(hash(token));
    return row && allowed(row.email) ? row : null;
  }

  // ---------- the connection ----------
  /** Live jobs end with the line, at once: nothing can be pressed there without it, and the client closes them too. */
  const endLive = (computer, message) => {
    for (const j of [...jobs.values()]) if (j.live && j.computer === computer) j.end(new ClientTrouble(message));
  };
  const tell = (computer, what) => {
    const l = lines.get(computer);
    if (l) l.res.write(`data: ${JSON.stringify(what)}\n\n`);
    return !!l;
  };
  /** The same for a job with a body that comes in pieces: a text in the JSON, put there piece by piece, so that a large one isn't copied whole. */
  function tellLarge(computer, what) {
    const l = lines.get(computer),
      { body, ...request } = what.request,
      text = JSON.stringify({ ...what, request: { ...request, body: '' } }),
      at = text.lastIndexOf('"body":""') + 8;
    l.res.write(`data: ${text.slice(0, at)}`);
    // Byte for byte: read as Latin-1, a letter of more than one byte passes through as it is, also when it's cut in two.
    for (const b of body) l.res.write(Buffer.from(JSON.stringify(b.toString('latin1')).slice(1, -1), 'latin1'));
    l.res.write(`${text.slice(at)}\n\n`);
  }
  /** gone: the computer went away, and may come back. */
  const endAll = (computer, message, gone = false) => {
    for (const j of [...jobs.values()])
      if (j.computer === computer) j.end(Object.assign(new ClientTrouble(message), { gone }));
  };
  /** A computer whose line is open and that says nothing any more, asleep most likely: what Claude Code did there is given up, so that it can go on
   *  elsewhere. A run that has ended here can't act or answer any more, whatever still goes on there. */
  function giveUp(computer) {
    for (const j of [...jobs.values()])
      if (j.agent && j.computer === computer) {
        const { name } = q.get.get(computer);
        tell(computer, { type: 'stop', job: j.id });
        j.end(
          Object.assign(new ClientTrouble(`${name} went quiet partway. It may have gone to sleep.`), { gone: true }),
        );
      }
  }
  const quiet = (l) => l.heard <= now() - QUIET;
  const connected = (id) => {
    const l = lines.get(id);
    return !!l && !l.missed && !quiet(l);
  };
  const look = makeNoticing({ row: (id) => q.get.get(id), on: connected, offers: (r) => offersOf(r), changed });
  /** A computer said something, so it's there. */
  function hears(id) {
    const l = lines.get(id);
    if (l) Object.assign(l, { heard: now(), missed: false, sign: ++said });
  }
  /** It didn't take a job: nothing more goes there until it's heard from. What it's doing already goes on. */
  function misses(id) {
    const l = lines.get(id);
    if (l) l.missed = true;
    look(id);
  }
  /** Hold a client's connection open. run: made up by the client each time it starts, so a restart is told from a dropped line. */
  function open(row, res, run) {
    const id = row.id,
      old = lines.get(id);
    if (old) {
      clearInterval(old.beat);
      old.res.end(old.run === run ? '' : `data: ${JSON.stringify({ type: 'replaced' })}\n\n`);
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    const l = { res, run, heard: now() };
    l.beat = setInterval(() => {
      if (!from.still(id)) return shut(id, 'removed');
      res.write(': still here\n\n');
      if (quiet(l)) giveUp(id);
      look(id); // it fell silent, or is heard again
    }, beat);
    l.beat.unref();
    lines.set(id, l);
    changed(row.email);
    endLive(id, `${row.name} lost its connection for a moment. Open it again.`);
    for (const j of [...jobs.values()])
      if (j.computer === id && j.run !== run)
        j.end(
          Object.assign(new ClientTrouble(`The Hetu client on ${row.name} restarted partway. Run it again.`), {
            gone: true,
          }),
        );
    res.write(
      `data: ${JSON.stringify({ type: 'hello', contract: CONTRACT, name: row.name, latest: versionFor(row.system), ...(clientUpdate(undefined, updateFor(row.system)) ? { update: true } : {}) })}\n\n`,
    );
    for (const hear of met) hear(row);
    res.on('error', () => {});
    res.on('close', () => {
      clearInterval(l.beat);
      if (lines.get(id) !== l) return;
      lines.delete(id);
      changed(row.email);
      endLive(id, `${row.name} lost its connection. Open it again.`);
      setTimeout(() => {
        if (!lines.has(id)) endAll(id, `${row.name} lost its connection partway. Run it again.`, true);
      }, grace).unref();
    });
  }
  from.still = (id) => {
    const r = q.get.get(id);
    return !!r && allowed(r.email);
  };
  function shut(id, why) {
    const l = lines.get(id);
    if (l) {
      lines.delete(id);
      clearInterval(l.beat);
      l.res.end(`data: ${JSON.stringify({ type: why })}\n\n`);
    }
  }

  /** What a computer says of a tool: what it's for, whether each use asks someone there, and what it takes. All of it is shown as text. */
  const toolSaid = (o) => ({
    about: line(o.about, 800),
    asks: o.asks !== false,
    fields: (Array.isArray(o.fields) ? o.fields : [])
      .slice(0, 12)
      .filter((f) => f && FIELDS.includes(f.kind) && line(f.name, 60))
      .map((f) => ({
        name: line(f.name, 60),
        kind: f.kind,
        ...(line(f.about, 200) ? { about: line(f.about, 200) } : {}),
        ...(f.need === true ? { need: true } : {}),
        ...(f.kind === 'choice'
          ? {
              choices: (Array.isArray(f.choices) ? f.choices : [])
                .slice(0, 30)
                .map((c) => line(c, 60))
                .filter(Boolean),
            }
          : {}),
        ...Object.fromEntries(['min', 'max', 'most'].filter((k) => Number.isFinite(f[k])).map((k) => [k, f[k]])),
      })),
  });
  /** What a computer offers now. It says so when it connects, when that changes, and every minute, which shows it's there. */
  function offer(row, body) {
    const may = JSON.parse(row.may);
    hears(row.id);
    const list = offersFor(row.email, body?.offers)
      .slice(0, MAX_OFFERS)
      .filter(
        (o) =>
          o &&
          (([...ENGINES, LENT].includes(o.engine) && may.includes('model')) ||
            ([...LIVE, ...HANDS, ...TOOLS].includes(o.engine) && may.includes(UNDER[o.engine] || o.engine)) ||
            (o.engine === AGENT && may.includes(AGENT)) ||
            ([KEEPS, TAKES].includes(o.engine) && o.id === KEPT_ID) ||
            (o.engine === 'google' && o.id === 'google' && HALF.test(o.key))) &&
          OFFER.test(o.id),
      )
      .map((o) => ({
        id: o.id,
        engine: o.engine,
        name: line(o.name, 80) || o.id,
        sees: o.sees === true,
        on: o.on !== false,
        ...(o.engine === 'picture' && o.on === false && NEEDS.includes(o.needs) ? { needs: o.needs } : {}),
        ...(o.engine === AGENT && o.on === false && AGENT_NEEDS.includes(o.needs) ? { needs: o.needs } : {}),
        ...(o.engine === AGENT ? { ...dayIn(o), ...(o.alone === true ? { alone: true } : {}) } : {}),
        ...(o.engine === LENT ? lentIn(o) : {}),
        ...(o.away === true ? { away: true } : {}),
        ...(o.plan === true ? { plan: true } : {}),
        ...(o.engine === 'picture' && Number.isInteger(o.joins) && o.joins > 1
          ? { joins: Math.min(o.joins, MAX_JOIN) }
          : {}),
        ...(o.engine === 'picture' && o.boxes === true ? { boxes: true } : {}),
        ...(o.engine === 'strip' && Number.isInteger(o.blocks) && o.blocks > 0 && o.blocks <= 2000
          ? { blocks: o.blocks }
          : {}),
        ...(o.engine === 'browser' && o.reads === true && may.includes('read') ? { reads: true } : {}),
        ...(o.engine === 'google' ? { key: o.key } : {}),
        ...(TOOLS.includes(o.engine) ? toolSaid(o) : {}),
      }));
    const offers = JSON.stringify([...new Map(list.map((o) => [`${o.engine} ${o.id}`, o])).values()]),
      version = line(body?.version, 20),
      keeps = body?.keeps === true && !isWork(row.email) ? 1 : 0,
      t = now();
    seen.set(row.id, t);
    // Most say the same every minute. Writing that down would make everything that's kept until something is written (../boards/kept.js) be worked out again.
    if (offers !== row.offers || version !== row.version || keeps !== row.keeps || !(row.seen_at > t - SEEN))
      q.offer.run(offers, version, t, keeps, row.id);
    could.set(row.id, asked({ abilities: body?.can }, row.email));
    look(row.id);
    news.heard(row.id, body?.news);
    for (const tell of back) tell(row.email);
    return { status: 200 };
  }

  /**
   * What a client says about its jobs, in order: { job, n, took }, { job, n, text }, { job, n, done, tokens, cut } or { job, n, error, offline }. Of one that asks Google also { job, n, begins } and { job, n, status }: see google(). Of a model also { job, n, begins }, once, when its first piece came, though that may be thought and not text. Of a live one also { job, n, asks }, { job, n, ready } and { job, n, event }, and no text. n counts up from 0 for each job, so a post that is sent twice is heard once.
   * gone: jobs nobody waits for any more, for the client to drop. begun: those that ask Google and that this computer may ask now. It asks only for a job
   * that's named there: whatever Hetu passes over here is a no.
   */
  function say(row, body) {
    hears(row.id);
    const gone = new Set(),
      begun = new Set(),
      count = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
    for (const s of (Array.isArray(body?.says) ? body.says : []).slice(0, 200)) {
      const j = jobs.get(String(s?.job));
      if (!j || j.computer !== row.id) {
        gone.add(String(s?.job).slice(0, 40));
        continue;
      }
      if (j.google && s.begins === true) {
        // Said again after its answer got lost, it gets the same one. One that's out of order ends the job, and Google was never asked.
        if (!j.begun() && s.n !== j.next)
          j.end(new ClientTrouble('The computer lost count, so Google wasn’t asked. Try again.', true));
        else {
          if (s.n === j.next) j.next++;
          if (!j.begun()) j.google(s);
        }
        if (jobs.get(String(s.job)) === j && j.begun()) begun.add(String(s.job));
        else gone.add(String(s.job));
        continue;
      }
      if (s.n !== j.next) {
        if (s.n > j.next) {
          j.end(new ClientTrouble('Part of the answer went missing. Run it again.', !!j.google && !j.begun()));
          gone.add(String(s.job));
        }
        continue;
      }
      j.next++;
      j.took();
      if (j.live) {
        if (s.asks === true) j.live.asks();
        if (s.ready === true) j.live.ready();
        if (s.event && typeof s.event === 'object') j.live.event(s.event);
      } else if (j.asks && s.asks === true) j.asks();
      else if (j.begins && s.begins === true) j.begins();
      else if (j.google) {
        if (!j.google(s)) gone.add(String(s.job));
        continue;
      } else if (j.agent && s.lost === true) {
        j.end(Object.assign(new ClientTrouble('That conversation isn’t on the computer any more.'), { lost: true }));
        continue;
      } else if (j.agent && s.sums) j.onSums?.(s);
      else if (MAX_TEXT[j.engine] && typeof s.text === 'string' && s.text) {
        const anew = !!j.agent && s.new === true;
        if (anew) j.text = ''; // what it said before was between two steps, and isn't the answer
        const picture = drawn(j);
        if (j.text.length + s.text.length > (picture ? MAX_TEXT.picture : MAX_TEXT[j.engine])) {
          j.end(
            new ClientTrouble(
              picture
                ? 'The picture was too big, so Hetu stopped it.'
                : TOOLS.includes(j.engine)
                  ? 'The tool’s answer got too long, so Hetu stopped it.'
                  : 'The model’s answer got too long, so Hetu stopped it.',
            ),
          );
          tell(row.id, { type: 'stop', job: s.job });
          continue;
        }
        if (picture && [...jobs.values()].reduce((n, x) => n + (drawn(x) ? x.text.length : 0), s.text.length) > HELD) {
          j.end(new ClientTrouble('Too many pictures came at once. Run it again.'));
          tell(row.id, { type: 'stop', job: s.job });
          continue;
        }
        j.text += s.text;
        try {
          j.onText?.(s.text, anew);
        } catch (e) {
          console.error('client job:', e);
        }
      }
      if (typeof s.error === 'string')
        j.end(
          Object.assign(
            new ClientTrouble(
              line(s.error, 300) || (TOOLS.includes(j.engine) ? 'The tool didn’t answer.' : 'The model didn’t answer.'),
              s.offline === true && !j.text,
            ),
            j.agent && refusedByDay(s) ? { limit: true } : {},
          ),
        );
      else if (s.done === true)
        j.end(null, {
          tokens: { in: count(s.tokens?.in), out: count(s.tokens?.out) },
          ...{ text: j.text, cut: s.cut === true },
          ...(j.agent ? { held: count(s.held) } : {}),
          by: j.by,
        });
    }
    return { status: 200, gone: [...gone], ...(begun.size ? { begun: [...begun].filter((x) => !gone.has(x)) } : {}) };
  }

  // ---------- for the cards ----------
  const offersOf = (row) => {
    try {
      return JSON.parse(row.offers);
    } catch {
      return [];
    }
  };
  /** reads: agents may read a page in that browser, once let on the card. away: what it's asked leaves that computer. plan: it counts against the person's own Claude plan (Claude Code there). */
  const marks = (o) => ({
    ...(o.away ? { away: true } : {}),
    ...(o.plan ? { plan: true } : {}),
    ...(o.reads ? { reads: true } : {}),
  });
  const askable = (r, o) => o.on && connected(r.id);
  const mine = (email, engine) =>
    allowed(who(email))
      ? q.all.all(who(email)).flatMap((r) =>
          offersOf(r)
            .filter((o) => o.engine === engine)
            .map((o) => ({ r, o })),
        )
      : [];
  /** The models, or with engine 'picture' the makers of pictures, that this person's computers offered last: [{ id, name, sees, on }]. on: whether it can be asked now. With several computers
   *  there's also each model on whichever of them is best placed, as "any/…". */
  function list(email, engine = 'model') {
    const all = mine(email, engine),
      several = new Set(all.map(({ r }) => r.id)).size > 1,
      any = new Map();
    for (const { r, o } of all) {
      const a = any.get(o.id) || { id: `any/${o.id}`, name: `${o.name} on any computer`, sees: true, on: false };
      any.set(o.id, {
        ...a,
        ...marks(a),
        ...marks(o),
        sees: a.sees && o.sees,
        on: a.on || askable(r, o),
        ...(engine === 'picture'
          ? { joins: Math.min(a.joins || MAX_JOIN, o.joins || 1), boxes: a.boxes !== false && !!o.boxes }
          : {}),
      });
    }
    return [
      ...(several ? any.values() : []),
      ...all.map(({ r, o }) => ({
        id: `${r.id}/${o.id}`,
        name: `${o.name} on ${r.name}`,
        sees: o.sees,
        on: askable(r, o),
        ...marks(o),
        ...(o.joins ? { joins: o.joins } : {}),
        ...(o.boxes ? { boxes: true } : {}),
        ...(o.blocks ? { blocks: o.blocks } : {}),
      })),
    ];
  }
  const jobsOn = (computer) => [...jobs.values()].filter((j) => j.computer === computer).length;
  /** Which computer answers for an "any/…" model: one that can now, with the least to do, and of those the one that used it last. */
  function pick(email, id, engine) {
    if (!String(id).startsWith('any/')) return id;
    const could = mine(email, engine)
      .filter(({ r, o }) => o.id === id.slice(4) && askable(r, o))
      .map(({ r, o }) => ({ id: `${r.id}/${o.id}`, busy: jobsOn(r.id) }));
    return could.sort((a, b) => a.busy - b.busy || (used.get(b.id) || 0) - (used.get(a.id) || 0))[0]?.id || null;
  }
  /** What a card on this model has to wait for, by name: '' when it can be asked now, null when it isn't shared by any computer any more. */
  function waitsFor(email, id, engine = 'model') {
    const could = mine(email, engine).filter(({ r, o }) =>
      String(id).startsWith('any/') ? id.slice(4) === o.id : id === `${r.id}/${o.id}`,
    );
    if (!could.length) return null;
    return could.some(({ r, o }) => askable(r, o)) ? '' : could.length > 1 ? 'one of your computers' : could[0].r.name;
  }
  /** What's missing when waitsFor names one: { on: that computer, app: what isn't ready there, or '' when the computer itself isn't connected }. Null when nothing is.
   *  A closed app, one whose server is off and one with no model chosen look the same from here, and so do a computer that's off or asleep and a closed client. */
  function lacks(email, id, engine = 'model') {
    const on = waitsFor(email, id, engine);
    if (!on) return null;
    const there = mine(email, engine).find(
      ({ r, o }) =>
        (String(id).startsWith('any/') ? id.slice(4) === o.id : id === `${r.id}/${o.id}`) && connected(r.id),
    );
    return there
      ? { on: there.r.name, app: there.o.name, ...(there.o.needs ? { needs: there.o.needs } : {}) }
      : { on, app: '' };
  }

  /**
   * Ask a model on one of this person's computers. id: from list(). request: { system, messages, maxTokens }, in the OpenAI
   * chat format, passed on as text. With engine 'picture' it's { prompt, width, height, image? or images? }, image being a JPEG in base64 and images several of them in order, for one whose offer says that it joins that many, and
   * boxes? where things go, as CONTRACT.md has them, for one whose offer says so, and the text that comes back is the picture in base64: whoever asked checks that it is one. card: whose question it is, for the desk to show. onTook: the computer has it all, or never will. Resolves to { text, tokens: { in, out }, cut, by }, or throws a ClientTrouble.
   */
  function ask(email, id, request, { signal, onText, onTook = () => {}, engine = 'model', card = '', big = 0 } = {}) {
    return new Promise((resolve, reject) => {
      if (!ENGINES.includes(engine)) throw new Error(`not something to ask a model for: ${engine}`);
      const at = String(pick(email, id, engine) ?? ''),
        computer = at.slice(0, at.indexOf('/')),
        local = at.slice(computer.length + 1),
        row = q.get.get(computer);
      if (signal?.aborted) throw new ClientTrouble('Stopped.', true);
      if (!at)
        throw new ClientTrouble(
          engine === 'picture'
            ? 'None of your computers that can make it is connected.'
            : 'None of your computers with that model is connected.',
          true,
        );
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more. Choose another model.', true);
      if (!connected(computer))
        throw new ClientTrouble(
          `${row.name} isn’t connected. Start the Hetu client there, and check that the computer is awake.`,
          true,
        );
      const offered = offersOf(row).find((o) => o.engine === engine && o.id === local);
      if (!offered) throw new ClientTrouble(`${row.name} doesn’t share that model any more.`, true);
      // One that doesn't join pictures would leave them all out without saying so.
      if (request.images?.length > (offered.joins || 1))
        throw new ClientTrouble(`${offered.name} on ${row.name} can’t join ${request.images.length} pictures.`);
      if (request.boxes?.length && !offered.boxes)
        throw new ClientTrouble(`${offered.name} on ${row.name} can’t be told where things go.`, true);
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} questions waiting already.`, true);
      const wire =
        engine === 'picture'
          ? {
              prompt: request.prompt,
              width: request.width,
              height: request.height,
              ...(request.images ? { images: request.images } : request.image ? { image: request.image } : {}),
              ...(request.boxes?.length ? { boxes: request.boxes } : {}),
            }
          : { system: request.system, messages: request.messages, maxTokens: request.maxTokens };
      used.set(at, now());
      resolve(send(row, offered, wire, { signal, onText, onTook, engine, card, big }));
    });
  }
  /** Hand a job to a computer, once it's settled that it may have it (ask above, client-lent.js). guest: the loan it's for, when it's a friend's. */
  function send(row, offered, wire, { signal, onText, onTook = () => {}, engine, card = '', guest = '', big = 0 }) {
    const computer = row.id;
    return new Promise((resolve, reject) => {
      const job = crypto.randomBytes(12).toString('hex');
      const stop = () => {
        tell(computer, { type: 'stop', job });
        j.end(ended('Stopped.'));
      };
      const slow = setTimeout(() => {
        tell(computer, { type: 'stop', job });
        j.end(new ClientTrouble(`${row.name} took over ${MAX_MS / 60_000} minutes, so Hetu stopped waiting.`));
      }, MAX_MS);
      const late = took + big / SLOWEST;
      const silent = silence(row, late, (why, asleep) => {
        if (asleep) misses(computer);
        tell(computer, { type: 'stop', job });
        j.end(new ClientTrouble(why, true));
      });
      const j = {
        computer,
        engine,
        card,
        by: `${offered.name} on ${row.name}`,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        onText,
        took: () => {
          silent();
          onTook();
          if (load.note(computer, job, 'got')) changed(row.email);
        },
        begins() {
          if (load.note(computer, job, 'begun')) changed(row.email);
        },
        cancel(text, offline) {
          tell(computer, { type: 'stop', job });
          j.end(ended(text, offline));
        },
        end(err, result) {
          if (!jobs.delete(job)) return;
          load.end(computer, job, !err ? 'done' : err.stopped ? 'stopped' : 'failed');
          changed(row.email);
          clearTimeout(slow);
          silent();
          onTook();
          signal?.removeEventListener('abort', stop);
          if (err) reject(err);
          else resolve(result);
        },
      };
      jobs.set(job, j);
      load.add(computer, { id: job, card, engine, model: offered.id, name: offered.name, ...(guest ? { guest } : {}) });
      changed(row.email);
      signal?.addEventListener('abort', stop, { once: true });
      tell(computer, {
        type: 'job',
        job,
        engine,
        id: offered.id,
        request: wire,
      });
      wire = null; // a picture in it isn't held for as long as the answer takes
    });
  }

  /**
   * Hold something open on one of this person's computers, such as a browser. id: from list(email, engine), and never "any/…": what is typed
   * goes to a computer someone chose. request: passed on as it is. onAsks(): someone at that computer has to say yes first.
   * Resolves once it's open to { do(what), close() }, or throws a ClientTrouble. what: { type: 'go', 'input' or 'size', … }; do gives false when
   * it didn't go. onPicture(a JPEG, as a Buffer); onEvent({ kind, text, on, host, why }); onEnd(message), once, unless close() ended it.
   * All of it is what that computer says: whoever asked checks it and shows it as text.
   */
  function live(
    email,
    id,
    request,
    {
      engine = 'browser',
      onPicture = () => {},
      onEvent = () => {},
      onEnd = () => {},
      onAsks = () => {},
      card = '',
      by = null,
    } = {},
  ) {
    return new Promise((resolve, reject) => {
      const at = String(id ?? ''),
        computer = at.slice(0, at.indexOf('/')),
        local = at.slice(computer.length + 1),
        row = q.get.get(computer);
      if (!LIVE.includes(engine)) throw new Error(`not a live engine: ${engine}`);
      if (!computer || computer === 'any') throw new ClientTrouble('Choose which computer opens it.', true);
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      const offered = offersOf(row).find((o) => o.engine === engine && o.id === local);
      if (!offered) throw new ClientTrouble(`${row.name} doesn’t share that any more.`, true);
      if (!askable(row, offered))
        throw new ClientTrouble(
          `${row.name} isn’t connected. Start the Hetu client there, and check that the computer is awake.`,
          true,
        );
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      const job = crypto.randomBytes(12).toString('hex'),
        began = performance.now();
      let open = false,
        sent = 0;
      const stop = (e) => {
        if (jobs.has(job)) {
          tell(computer, { type: 'stop', job });
          j.end(e);
        }
      };
      const silent = silence(row, took, (why) => stop(new ClientTrouble(why, true)));
      const late = () => stop(new ClientTrouble(`It took too long to open on ${row.name}.`));
      let slow = setTimeout(late, READY_MS),
        asked = false;
      const safely = (fn, ...a) => {
        try {
          fn(...a);
        } catch (e) {
          console.error('live job:', e);
        }
      };
      const j = {
        computer,
        engine,
        card,
        by: `${offered.name} on ${row.name}`,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        took: () => silent(),
        live: {
          ready: () => {
            if (open) return;
            open = true;
            clearTimeout(slow);
            resolve({
              do: act,
              close: () => {
                closed = true;
                stop(new ClientTrouble('Closed.'));
              },
            });
          },
          asks: () => {
            if (open || asked) return;
            asked = true;
            clearTimeout(slow);
            slow = setTimeout(late, ASK_MS);
            safely(onAsks);
          },
          event: (e) => {
            if (open) safely(onEvent, eventOf(e));
          },
          picture: (jpeg) => {
            if (open) safely(onPicture, jpeg);
          },
        },
        end(err) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(slow);
          changed(row.email);
          if (!open) reject(err || new ClientTrouble(`It closed on ${row.name} before it was open.`));
          else if (!closed) safely(onEnd, err?.message || '');
        },
      };
      let closed = false;
      const act = (what) => {
        const l = lines.get(computer);
        // Behind a line this slow, what is pressed now would arrive too late to mean anything. A size always goes: see the contract.
        if (!jobs.has(job) || !l || (what?.type !== 'size' && l.res.writableLength > MAX_BEHIND)) return false;
        return tell(computer, { type: 'do', job, n: sent++, at: Math.round(performance.now() - began), do: what });
      };
      jobs.set(job, j);
      used.set(at, now());
      changed(row.email);
      tell(computer, { type: 'job', job, engine, id: local, request, ...sayBy(by) });
    });
  }
  /**
   * Hand a file to a program on one of this person's computers. id: "<computer>/<program>", never "any/…". job: the number under which that
   * computer may fetch the file (opened.js). what: { name, size, sum }. Resolves once the program was started with it, after a yes there. With
   * engine 'still' it renders the file: onBegins() after the yes, and it resolves to the picture, a JPEG in base64.
   */
  function hand(email, id, job, { name, size, sum, by = null }, { engine = 'open', onBegins = null } = {}) {
    return new Promise((resolve, reject) => {
      const computer = id.slice(0, id.indexOf('/')),
        local = id.slice(computer.length + 1),
        row = q.get.get(computer);
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      const offered = offersOf(row).find((o) => o.engine === engine && o.id === local);
      if (!offered) throw new ClientTrouble(`${row.name} doesn’t open files in that program any more.`, true);
      if (!askable(row, offered))
        throw new ClientTrouble(
          `${row.name} isn’t connected. Start the Hetu app there, and check that the computer is awake.`,
          true,
        );
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      const stop = (text, offline) => {
        if (jobs.has(job)) {
          tell(computer, { type: 'stop', job });
          j.end(new ClientTrouble(text, offline));
        }
      };
      const silent = silence(row, took, (why) => stop(why, true));
      let slow = setTimeout(() => stop(`It took too long to open on ${row.name}.`), HAND_MS);
      const j = {
        computer,
        engine,
        card: '',
        by: offered.name,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        took: () => silent(),
        asks: () => {
          clearTimeout(slow);
          slow = setTimeout(() => stop(`Nobody at ${row.name} said yes.`), HAND_ASK_MS);
        },
        begins:
          onBegins &&
          (() => {
            clearTimeout(slow);
            slow = setTimeout(() => stop(`It took too long on ${row.name}.`), STILL_MS);
            onBegins();
          }),
        stop: () => stop('Ended before it was open.'),
        end(err) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(slow);
          changed(row.email);
          if (err) reject(err);
          else resolve(j.text);
        },
      };
      jobs.set(job, j);
      changed(row.email);
      tell(computer, { type: 'job', job, engine, id: local, request: { name, size, sum }, ...sayBy(by) });
    });
  }
  /**
   * Ask one computer to take a file, or for a part of one it keeps (homes.js). request: { do: 'take', sum, size } or { do: 'give', sum, size, part }.
   * gives: the file that this job may fetch, once, for as long as the job is open. takes: { size, fits(bytes) } of the part that comes back.
   * engine 'hand': a file for an AI there (../agents/takers.js). Resolves once it's taken, to what the computer said of it, or to the part's bytes. Throws a ClientTrouble; one with offline: true says nothing about the file.
   */
  function keep(email, computer, request, { ms, gives = '', takes = null, engine = KEEPS }) {
    return new Promise((resolve, reject) => {
      const row = q.get.get(computer),
        job = crypto.randomBytes(12).toString('hex');
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      const offered = offersOf(row).find((o) => o.engine === engine);
      if (!offered || !askable(row, offered))
        throw new ClientTrouble(
          `${row.name} isn’t connected, or doesn’t ${engine === KEEPS ? 'keep files' : 'take files for AIs'} any more.`,
          true,
        );
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      const stop = (text) => {
        if (jobs.has(job)) {
          tell(computer, { type: 'stop', job });
          j.end(new ClientTrouble(text, true));
        }
      };
      const silent = silence(row, took, (why) => stop(why)),
        slow = setTimeout(() => stop(`It took too long on ${row.name}.`), ms);
      const j = {
        computer,
        engine,
        card: '',
        by: offered.name,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        took: () => silent(),
        gives,
        takes,
        coming: null,
        over: new AbortController(),
        stop,
        end(err, bytes) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(slow);
          j.coming?.destroy();
          j.over.abort(); // nothing more is read for it, or sent
          if (err) reject(err);
          else if (takes && !Buffer.isBuffer(bytes)) reject(new ClientTrouble(`${row.name} sent nothing.`));
          else resolve(takes ? bytes : j.text);
        },
      };
      jobs.set(job, j);
      tell(computer, { type: 'job', job, engine, id: KEPT_ID, request });
    });
  }
  const keeping = (row, job, engine = KEEPS) => {
    const j = jobs.get(job);
    return j?.engine === engine && j.computer === row.id ? j : null;
  };
  /** The file that this job may fetch, the first time it's asked for: { file, signal }, or null. signal: the job is over, so the rest of it doesn't go. */
  const handed = (row, job, engine = KEEPS) => {
    const j = keeping(row, job, engine),
      file = j?.gives;
    if (j) j.gives = '';
    return file ? { file, signal: j.over.signal } : null;
  };
  /** End whatever a computer is fetching or sending of the files it keeps. */
  const keepNoMore = (computer, why, engine = KEEPS) => {
    for (const j of [...jobs.values()]) if (j.engine === engine && j.computer === computer) j.stop(why);
  };
  /** How big the part is that this job has to bring, the first time, or 0. req: ended when nobody waits for it any more. */
  const brings = (row, job, req) => {
    const j = keeping(row, job);
    if (!j?.takes || j.coming) return 0;
    j.coming = req;
    return j.takes.size;
  };
  function brought(row, job, bytes) {
    const j = keeping(row, job);
    if (!j?.takes) return { status: 404, error: 'Nobody waits for that any more.' };
    const good = j.takes.fits(bytes);
    j.coming = null;
    if (good) j.end(null, bytes);
    else j.end(new ClientTrouble(`The copy on ${nameOf(row.email, row.id)} isn’t the same as the file any more.`));
    return { status: 200 };
  }
  /** This person's computers, and whether each keeps files: [{ id, name, on, offers }]. */
  const keepers = (email, engine = KEEPS) =>
    allowed(who(email))
      ? q.all.all(who(email)).map((r) => ({
          id: r.id,
          name: r.name,
          on: connected(r.id),
          offers: offersOf(r).some((o) => o.engine === engine && o.on),
        }))
      : [];
  const framesOf = (o) => o.engine === 'render' && o.id === 'picture'; // a frame of a render, which comes as a picture
  /** The tools this person's computers let their AIs use: [{ tool, name, computer, about, asks, fields, on }]. */
  const tools = (email) =>
    TOOLS.flatMap((engine) => mine(email, engine)).map(({ r, o }) => ({
      tool: `${r.id}/${o.id}`,
      name: o.name,
      computer: r.name,
      about: o.about,
      asks: o.asks,
      on: askable(r, o),
      inputs: o.fields,
      ...(framesOf(o) ? { frames: true } : {}),
    }));
  /**
   * Use one of them. id: from tools(), on that computer and no other. inputs: checked there, against what someone there switched on. onAsks(): someone there
   * has to say yes first, and nothing here can say it for them. Resolves to { text, cut }, or throws a ClientTrouble. picture: text is a JPEG in base64,
   * a frame of a render, and only that one use may be so long.
   */
  function use(email, id, inputs, { signal, by = null, onAsks = () => {} } = {}) {
    return new Promise((resolve, reject) => {
      const computer = id.slice(0, id.indexOf('/')),
        local = id.slice(computer.length + 1),
        row = q.get.get(computer);
      if (signal?.aborted) throw new ClientTrouble('Stopped.', true);
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      const offered = offersOf(row).find((o) => TOOLS.includes(o.engine) && o.id === local);
      if (!offered) throw new ClientTrouble(`${row.name} doesn’t let that tool be used any more.`, true);
      if (!connected(computer))
        throw new ClientTrouble(
          `${row.name} isn’t connected. The Hetu app has to run there, with the computer awake.`,
          true,
        );
      if (!offered.on)
        throw new ClientTrouble(
          `The tools are stopped on ${row.name}. Only someone there can let them be used again.`,
          true,
        );
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      const job = crypto.randomBytes(12).toString('hex');
      const end = (e) => {
          if (jobs.has(job)) {
            tell(computer, { type: 'stop', job });
            j.end(e);
          }
        },
        stop = () => end(ended('Stopped.'));
      const silent = silence(row, took, (why) => end(new ClientTrouble(why, true)));
      const late = () => end(new ClientTrouble(`It took too long on ${row.name}.`));
      let slow = setTimeout(late, USE_MS),
        asked = false;
      const j = {
        computer,
        engine: offered.engine,
        picture: framesOf(offered),
        card: '',
        by: `${offered.name} on ${row.name}`,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        took: () => silent(),
        asks: () => {
          if (asked) return;
          asked = true;
          clearTimeout(slow);
          slow = setTimeout(late, ASK_MS + USE_MS);
          onAsks();
        },
        end(err, result) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(slow);
          signal?.removeEventListener('abort', stop);
          changed(row.email);
          if (err) reject(err);
          else resolve(j.picture ? { ...result, picture: true } : result);
        },
      };
      jobs.set(job, j);
      changed(row.email);
      signal?.addEventListener('abort', stop, { once: true });
      tell(computer, { type: 'job', job, engine: offered.engine, id: local, request: { args: inputs }, ...sayBy(by) });
    });
  }
  /**
   * Start Claude Code on one of this person's computers, for agent.js and xray-agent.js. id: from list(email, 'agent'). make(job, computer): the request, made now
   * that the job has its number. onText(text, anew): what it says as it comes; anew: a new message begins, so what came before isn't the answer.
   * onSums({ sums, from, to }): it sums the conversation up. Resolves to { text, tokens, held }: what it said last, and how many tokens the conversation takes. Throws a ClientTrouble: with lost, its saved conversation isn't there; with offline or gone, the computer
   * wasn't there, or went away.
   */
  function run(email, id, make, { signal, card = '', turn = 1, onText, onSums } = {}) {
    return new Promise((resolve, reject) => {
      const at = String(pick(email, id, AGENT) ?? ''),
        computer = at.slice(0, at.indexOf('/')),
        local = at.slice(computer.length + 1),
        row = q.get.get(computer),
        offered = row && offersOf(row).find((o) => o.engine === AGENT && o.id === local);
      if (signal?.aborted) throw ended('Stopped.', true);
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      if (!offered) throw new ClientTrouble(`Claude Code is switched off for Hetu on ${row.name}.`, true);
      if (!askable(row, offered))
        throw new ClientTrouble(
          `${row.name} isn’t connected. The Hetu app has to run there, with the computer awake.`,
          true,
        );
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      const job = crypto.randomBytes(12).toString('hex'),
        over = (e) => {
          if (jobs.has(job)) {
            tell(computer, { type: 'stop', job });
            j.end(e);
          }
        },
        stop = () => over(ended('Stopped.'));
      const silent = silence(row, took, (why, asleep) => {
          if (asleep) misses(computer); // so another computer is asked next
          over(new ClientTrouble(why, true));
        }),
        slow = setTimeout(() => over(new ClientTrouble(`It took too long on ${row.name}.`)), RUN_MS);
      const j = {
        id: job,
        computer,
        engine: AGENT,
        agent: true,
        card,
        by: `${offered.name} on ${row.name}`,
        run: lines.get(computer).run,
        text: '',
        ...{ next: 0, onText, onSums },
        took: () => silent(),
        cancel: stop,
        end(err, result) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(slow);
          signal?.removeEventListener('abort', stop);
          changed(row.email);
          if (err) reject(err);
          else resolve(result);
        },
      };
      const request = make(job, computer);
      jobs.set(job, j);
      used.set(at, now());
      changed(row.email);
      signal?.addEventListener('abort', stop, { once: true });
      tell(computer, { type: 'job', job, try: turn, engine: AGENT, id: local, request });
    });
  }
  /** A run went on to another card (agent.js), so its line among the computer's jobs names that one. */
  function moved(job, card) {
    const j = jobs.get(job);
    if (!j?.agent) return;
    j.card = card;
    changed(q.get.get(j.computer)?.email);
  }
  const { agents, agentFor } = makeClientAgents({ on: (email) => mine(email, AGENT), askable });
  /** Have a computer show the owner, in its own window, how many answers a day it gives. The number is set there, and the client decides whether it opens. Answers whether it's connected. */
  const showDay = (computer) => tell(computer, { type: 'show', what: 'agent-day' });
  /** Tell a computer to delete saved conversations. Answers whether it's connected. */
  const forget = (computer, chats) => tell(computer, { type: 'forget', chats });
  /** The computers that offer to ask Google, with what google.js needs to choose one: [{ id, name, half, on, busy, used }]. */
  const googles = (email) =>
    mine(email, 'google').map(({ r, o }) => ({
      id: r.id,
      name: r.name,
      half: o.key,
      on: askable(r, o),
      busy: jobsOn(r.id),
      used: used.get(`${r.id}/google`) || 0,
    }));
  /**
   * Have a computer ask Google for something (google.js). make(job): the request, made only now that it's handed over. Resolves with Google's
   * answer once its status is here: { status, body: a stream of its bytes }, or with to, a path, once the file is there: { size, sha }.
   * onBegins(): it's asking now, so the request won't go to another.
   * A computer says that it begins right before it asks, and asks only when Hetu's answer to that has the job in begun. So until
   * then a ClientTrouble is offline: nothing was asked. After that it isn't, unless the computer itself says that it asked nothing.
   */
  function google(email, computer, make, { signal, card = '', to = '', onBegins = () => {} } = {}) {
    return new Promise((resolve, reject) => {
      const row = q.get.get(computer),
        offered = row && offersOf(row).find((o) => o.engine === 'google');
      if (signal?.aborted) throw new ClientTrouble('Stopped.', true);
      if (!row || row.email !== who(email) || !allowed(row.email))
        throw new ClientTrouble('That computer isn’t paired with Hetu any more.', true);
      if (!offered || !askable(row, offered))
        throw new ClientTrouble(`${row.name} isn’t connected, or doesn’t ask Google any more.`, true);
      if (jobsOn(computer) >= MAX_JOBS)
        throw new ClientTrouble(`${row.name} has ${MAX_JOBS} things to do already.`, true);
      // What it hasn't fetched yet waits in this server's memory, also after its job was given up.
      if (lines.get(computer).res.writableLength > MAX_UNREAD)
        throw new ClientTrouble(`${row.name} is still fetching what came before.`, true);
      const job = crypto.randomBytes(12).toString('hex');
      let request = make(job);
      let begun = false,
        status = 0,
        size = 0,
        out = null,
        fd = null;
      const sum = crypto.createHash('sha256');
      const body = new ReadableStream({
        start(c) {
          out = c;
        },
        cancel() {
          over(ended('Stopped.'));
        },
      });
      // The computer hears that it's over also when it says so first: then it drops the job either way.
      const over = (err) => {
        if (jobs.has(job)) {
          tell(computer, { type: 'stop', job });
          j.end(err);
        }
      };
      const stop = () => over(ended('Stopped.', !begun));
      const silent = silence(
        row,
        took + (request.body || []).reduce((n, b) => n + b.length, 0) / SLOWEST,
        (why, asleep) => {
          if (asleep) misses(computer);
          over(new ClientTrouble(why, true));
        },
      );
      const late = setTimeout(() => over(new ClientTrouble(`${row.name} didn’t get to it in time.`, true)), BEGIN_MS),
        slow = setTimeout(() => over(new ClientTrouble(`It took too long on ${row.name}.`)), GOOGLE_MS);
      /** Bytes of the answer, in order. Answers whether they're wanted. */
      const add = (bytes) => {
        if ((size += bytes.length) > (fd === null ? MAX_SAID : MAX_FILE)) {
          over(Object.assign(new ClientTrouble('Google’s answer was too big, so Hetu stopped it.'), { tooBig: true }));
          return false;
        }
        if (fd === null) out.enqueue(new Uint8Array(bytes));
        else {
          fs.writeSync(fd, bytes);
          sum.update(bytes);
        }
        return true;
      };
      const j = {
        computer,
        engine: 'google',
        card,
        by: `Google by way of ${row.name}`,
        run: lines.get(computer).run,
        text: '',
        next: 0,
        took: () => silent(),
        begun: () => begun,
        google(s) {
          if (s.begins === true) {
            begun = true;
            silent();
            clearTimeout(late);
            onBegins();
            return true;
          }
          if (typeof s.error === 'string') {
            j.end(
              new ClientTrouble(
                line(s.error, 300) || 'Google wasn’t asked.',
                !begun || (s.offline === true && !status),
              ),
            );
            return true;
          }
          if (s.took === true) return true;
          if (!begun) {
            over(new ClientTrouble(`${row.name} answered before it began.`));
            return false;
          }
          if (s.status !== undefined) {
            if (
              status ||
              !Number.isInteger(s.status) ||
              s.status < 200 ||
              s.status > 599 ||
              (s.status > 299 && s.status < 400) ||
              [204, 205].includes(s.status)
            ) {
              over(new ClientTrouble('Google’s answer couldn’t be read.'));
              return false;
            }
            status = s.status;
            if (!to) resolve({ status, body });
            return true;
          }
          if (typeof s.text === 'string' && status) return add(Buffer.from(s.text));
          if (s.done === true && status) {
            // A file is whole only when both ends counted the same. Without one, what came is Google's word on why there's none yet.
            if (fd !== null && (s.size !== size || s.sha !== sum.digest('hex')))
              j.end(new ClientTrouble('The file didn’t arrive whole.'));
            else j.end(null);
            return true;
          }
          over(new ClientTrouble('Google’s answer couldn’t be read.'));
          return false;
        },
        /** One part: from where, and its bytes. A file's go to where it's kept, by a name that only this server knows. */
        part(at, bytes) {
          if (!status || !Number.isInteger(at) || !bytes.length || at > size)
            return { status: 409, error: 'That part isn’t next.' };
          if (at + bytes.length <= size) return { status: 200, got: size }; // sent twice: its answer got lost
          if (at !== size) return { status: 409, error: 'That part isn’t next.' };
          if (to && fd === null) {
            if (size) return { status: 409, error: 'That part isn’t next.' };
            fd = fs.openSync(to, 'wx', 0o600);
          }
          return add(bytes) ? { status: 200, got: size } : { status: 413, error: 'That’s too big.' };
        },
        end(err) {
          if (!jobs.delete(job)) return;
          silent();
          clearTimeout(late);
          clearTimeout(slow);
          signal?.removeEventListener('abort', stop);
          changed(row.email);
          const file = fd !== null;
          if (file) {
            fs.closeSync(fd);
            if (err) fs.rmSync(to, { force: true });
          }
          if (err) {
            reject(err);
            try {
              out.error(err);
            } catch {
              /* it was let go of */
            }
            return;
          }
          try {
            out.close();
          } catch {
            /* it was let go of */
          }
          resolve(file ? { size } : { status, body });
        },
      };
      jobs.set(job, j);
      used.set(`${computer}/google`, now());
      changed(row.email);
      signal?.addEventListener('abort', stop, { once: true });
      const it = { type: 'job', job, engine: 'google', id: 'google', request };
      if (request.body) tellLarge(computer, it);
      else tell(computer, it);
      it.request = null;
      request = null; // the pictures in it aren't held for as long as the answer takes
    });
  }
  /** Whether this computer has this job and it asks Google, asked before a part of its answer is read. */
  const asking = (row, job) => {
    const j = jobs.get(job);
    return !!j?.google && j.computer === row.id;
  };
  /** One part of Google's answer, from the computer that has the job. */
  function part(row, job, at, bytes) {
    hears(row.id);
    return asking(row, job) ? jobs.get(job).part(at, bytes) : { status: 404, error: 'Nobody waits for that any more.' };
  }
  /** Take a handed file back before it's open. */
  const unhand = (job) => jobs.get(job)?.stop?.();
  /** Tell a computer that nothing more is taken back for this job. One that is away hears it when it sends the next save. */
  const letGo = (computer, job) => {
    tell(computer, { type: 'stop', job });
  };
  const has = (email, id) => q.get.get(id)?.email === who(email);
  const nameOf = (email, id) => {
    const r = q.get.get(id);
    return r && r.email === who(email) ? r.name : 'a computer that was removed';
  };

  /** One picture of a live job, from the computer that has it. */
  function picture(row, job, jpeg) {
    const j = jobs.get(job);
    hears(row.id);
    if (!j?.live || j.computer !== row.id) return { status: 404, error: 'Nobody waits for that any more.' };
    if (!Buffer.isBuffer(jpeg) || jpeg.length > MAX_SHOWN || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff)
      return { status: 400, error: 'That isn’t a JPEG.' };
    j.live.picture(jpeg);
    return { status: 200 };
  }
  /** Whether this computer has this live job, asked before its picture is read. */
  const holds = (row, job) => {
    const j = jobs.get(job);
    return !!j?.live && j.computer === row.id;
  };

  // ---------- for Settings ----------
  /** What its client could do and wasn't allowed when it was paired. */
  const more = (r) => (could.get(r.id) || []).filter((a) => !JSON.parse(r.may).includes(a));
  const computers = (email) =>
    q.all.all(who(email)).map((r) => ({
      id: r.id,
      more: connected(r.id) ? more(r) : [],
      name: r.name,
      system: r.system,
      version: r.version,
      latest: versionFor(r.system),
      addedAt: r.added_at,
      seenAt: Math.max(r.seen_at ?? 0, seen.get(r.id) ?? 0) || null,
      on: connected(r.id),
      keeps: !!r.keeps,
      models: offersOf(r)
        .filter((o) => ENGINES.includes(o.engine))
        .map((o) => ({
          id: `${r.id}/${o.id}`,
          name: o.name,
          sees: o.sees,
          on: o.on && connected(r.id),
          ...(o.engine === 'picture' ? { draws: true } : {}),
          ...marks(o),
        })),
    }));
  /** This person's computers, and whether each was paired for an ability: [{ name, system, on, may }]. */
  const pairedFor = (email, ability) =>
    q.all.all(who(email)).map((r) => ({
      name: r.name,
      system: r.system,
      on: connected(r.id),
      may: JSON.parse(r.may).includes(ability),
    }));
  /** End one that a computer is working on, or take it out of the line there. One that hadn't begun has cost nothing. */
  function cancel(email, id) {
    const j = jobs.get(String(id)),
      computer = load.where(String(id)),
      row = computer && q.get.get(computer);
    if (!j || !row || row.email !== who(email) || !allowed(row.email))
      return { status: 404, error: 'That one is already over.' };
    const waits = load.of(computer).line.find((x) => x.id === String(id)).began === null;
    j.cancel(waits ? `Taken out of the line on ${row.name}.` : `Stopped on ${row.name}.`, waits);
    return { status: 200 };
  }
  /** Which of the cards that wait may come to this computer. */
  const comes = (r, all) =>
    all
      .filter((x) =>
        x.model.startsWith('any/')
          ? offersOf(r).some((o) => o.engine === x.engine && o.id === x.model.slice(4))
          : x.model.startsWith(`${r.id}/`),
      )
      .map((x) => x.card);
  /** Who is there now, for the icons on the desk: [{ id, name, on, cards, line, recent, day, pending }]. cards: those it answers. The next three: workload.js.
   *  pending: the cards that will come to it but haven't been sent, from ai.js. */
  const present = (email, waiting = []) =>
    allowed(who(email))
      ? q.all.all(who(email)).map((r) => ({
          id: r.id,
          name: r.name,
          on: connected(r.id),
          can: canOf(offersOf(r)),
          ...load.of(r.id),
          pending: comes(r, waiting),
          cards: [...new Set([...jobs.values()].filter((j) => j.computer === r.id && j.card).map((j) => j.card))],
          agents: [
            ...new Set([...jobs.values()].filter((j) => j.computer === r.id && j.agent && j.card).map((j) => j.card)),
          ],
        }))
      : [];
  /** Where a card's job is on this person's computers: { on, ahead, began (null: not yet), usual }, or null when none has it. */
  function placed(email, card) {
    for (const r of q.all.all(who(email))) {
      const line = load.of(r.id).line,
        i = line.findIndex((x) => x.card === card);
      if (i >= 0) return { on: r.name, ahead: i, began: line[i].began, usual: line[i].usual };
    }
    return null;
  }
  function remove(email, id) {
    if (!q.drop.run(String(id), who(email)).changes) return { status: 404, error: 'That computer is already gone.' };
    could.delete(id);
    news.gone(id);
    shut(id, 'removed');
    changed(who(email));
    endAll(id, 'That computer was removed from Hetu.');
    load.forget(id);
    return { status: 200 };
  }
  /** A short question, to see that a model answers. */
  async function tryOut(email, id) {
    const start = now();
    try {
      const r = await ask(
        email,
        id,
        { messages: [{ role: 'user', content: 'Say hello in one short sentence.' }], maxTokens: 2000 },
        { signal: AbortSignal.timeout(50_000) },
      );
      return { status: 200, text: r.text.trim().slice(0, 300), ms: now() - start };
    } catch (e) {
      if (!(e instanceof ClientTrouble)) throw e;
      return {
        status: 409,
        error:
          e.message === 'Stopped.'
            ? 'It didn’t answer within 50 seconds. A large model can take that long to start, so try once more.'
            : e.message,
      };
    }
  }
  const lent = makeClientLent({
    rows: (email) => (allowed(who(email)) ? q.all.all(who(email)) : []),
    offersOf,
    connected,
    send,
  });
  /** Let a computer know that the boards it keeps changed (kept.js). */
  const told = (id) => tell(id, { type: 'boards' });
  const news = makeClientNews({
    mine: (email) => q.all.all(who(email)).filter((r) => allowed(r.email)),
    connected,
    tell,
    whose: (id) => ((r) => (r && allowed(r.email) ? r.email : ''))(q.get.get(id)),
  });
  return {
    code,
    pair,
    renew,
    from,
    sendUpdate: makeSendUpdate(now),
    open,
    offer,
    say,
    ask,
    ...lent,
    live,
    picture,
    holds,
    hand,
    unhand,
    keep,
    keepNoMore,
    keeping,
    handed,
    brings,
    brought,
    keepers,
    tools,
    use,
    googles,
    google,
    asking,
    part,
    letGo,
    has,
    nameOf,
    list,
    computers,
    pairedFor,
    present,
    cancel,
    remove,
    tryOut,
    told,
    ...news.out,
    waitsFor,
    lacks,
    placed,
    run,
    hears,
    agents,
    agentFor,
    /** One line to a computer of theirs that is there now. Whether it went. */
    tellOne: (email, id, what) => has(email, id) && connected(id) && tell(id, what),
    forget,
    showDay,
    moved,
    onMet: (hear) => {
      met.push(hear);
    },
    onBack: (tell) => {
      back.push(tell);
    },
  };
}
