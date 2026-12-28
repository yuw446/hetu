// Semantic cards on the desk (app 'ai', called Claude cards at first): a card holds what Fran asks for, an AI does it with the text that comes in, and the
// answer goes out to the next card (desk/agents/ai.js draws them). Chains run here and not in the page, so they go on when the
// board is closed, and a timer can start one by itself. This keeps each card's ask, its answer and what each run did,
// asks the AI the card is set to (minds.js) with a key that never leaves this server, and limits how many runs a day it will pay for.
//
// An AI here reads the text that comes in and writes text back, so nothing in a note or in an earlier answer can make it
// change anything. The one exception is a card with others plugged into its tools socket: it may use those, each after
// Fran's yes and only through the gate in uses.js (tooling.js has the rounds).

import { MESSAGE } from './evolve.js';
import crypto from 'node:crypto';
import { makeUsage } from './usage.js';
import { FIXES } from '../../desk/agents/why.js';
import { MORE_RUNS, makeMoreRuns, usedUp } from './ai-more.js';
import { startsOf } from '../../desk/agents/ais-out.js';
import { promptFor, events } from '../../desk/agents/minds.js';
export { promptFor, events };
import { outside } from '../people/keys.js';
import { NO_TRAIL } from '../system/trail.js';
import { running } from '../../desk/agents/board-ai.js';
import { FROZEN, awake } from '../../desk/cards/frozen-rules.js';
import { PAINTER, usualModel } from '../cards/painters.js';
import { makeLine } from './lending.js';
import { AT_ONCE, STEPS, WAITS, asksOne, roundOf, nextInLine, setOff, ready } from '../../desk/cords/patch.js';
import { calledIn } from '../../desk/cards/dress.js';
import { makeAiState } from './ai-state.js';
import { makeAiPictures } from './ai-pictures.js';
import { makeAiTakes } from './ai-takes.js';
import { makeAiOne } from './ai-one.js';
import { makeAiDraw } from './ai-draw.js';
import { reached, describe } from './ai-words.js';
export { reached, describe };
import { makeAiChoose } from './ai-choose.js';
import { makeAiJob } from './ai-job.js';
import { matches } from './ai-matches.js';
import { makeAiSends } from './ai-sends.js';
import { makeAiApi } from './ai-api.js';
import { makeAiComing } from './ai-coming.js';
import { makeAiRounds } from './ai-rounds.js';
import { makeAiStop } from './ai-stop.js';
import { makeAiWho } from './ai-who.js';
import { makeAiBoards } from './ai-boards.js';
import { makeAiAsking } from './ai-asking.js';
import { makeAiClock } from './ai-clock.js';
import { haltedFor, update } from './halt.js';
import { TOP } from '../../desk/boards/grow-rules.js';

export const MAX_ASK = 4000; // characters
const MAX_MS = 5 * 60 * 1000,
  DECIDE_MS = 20_000,
  DAY = 24 * 3600 * 1000;
const TOGETHER = 60,
  MAX_WATCHING = 20; // ms of writing sent to a page at once, and a person's pages that watch
const PER_PERSON = 6; // …and of all of one person's boards: each holds an answer in this server's memory
const MAX_TRY = 16_000; // the text an In card is tried with
const PER_MINUTE = 30; // the most times a minute a webhook's address answers
const WAIT_PICTURE = 90_000; // how long a run waits for an open page to send a picture: a tab out of sight looks only once a minute
const SAW = 1000; // characters a Look-for card may say it saw
const QUEUE = 20; // runs from one card that may be under way or waiting
const KEPT = 20; // runs remembered for each card
const GIVES = new Set([
  'ai',
  'paint',
  'ask',
  'route',
  'arrival',
  'spot',
  'listen',
  'chain',
  'enter',
  'leave',
  'hook',
  'loop',
  'usage',
  'send',
  'job',
  'source',
  'api',
  'ais',
]); // cards whose text is kept here
const KEPT_ROUNDS = 200; // and rounds for each loop
const CARD = /^[a-z0-9][a-z0-9-]{0,39}$/;

const BUSY = new Set(['queue', 'skip', 'replace', 'beside']); // what a new run does while the last one of the same card still goes
const RETRY = [3000, 20_000]; // how long to wait before asking an AI again when it's busy or can't be reached
const RETRY_LOOP = [...RETRY, 60_000, 180_000, 300_000]; // a loop has hours of work behind it, so it waits longer
const PAUSE = (ms, signal) =>
  new Promise((r) => {
    const t = setTimeout(r, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        r();
      },
      { once: true },
    );
  });

export { matches };

/** A failure to show on the card. */
class Trouble extends Error {}

/** The date and time in a time zone, as text that sorts: "2026-12-22 08:00". */
const local = (ms, tz) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);
/** Whether a timer that last went off (or was turned on) at since goes off now. Every so many minutes, or once a day at a time. */
export function due(pane, since, at) {
  if (!pane.daily) return at - since >= pane.every * 60_000;
  const now = local(at, pane.tz),
    today = `${now.slice(0, 10)} ${pane.daily}`;
  return now >= today && local(since, pane.tz) < today;
}

/**
 * desk: the boards (desk.js). readNote(email, id): a note's { title, body }, or null when it can't be read.
 * whatsNew(since, type): what of that type the apps added after that time, [{ type, label, url, props, first_at }] (Hetu's graph).
 * outsOf(email, card): the text a custom card last gave out, by outlet (made.js).
 * keyFor(email, service, use): this person's key for an AI ('anthropic', 'openai', 'gemini'), or '' when there's none. Asked before every call.
 * whyNot(email, { service } or { id }, use): why a card may not have that key, in words, or '' (keycards.js). use: { card: its id }, or { models: true }.
 * keysNow(email): the boards and switches as they are now, for whyNot to judge many cards by at once (keycards.js).
 * counted(email, { service } or { id }, { card, uses, failed, refused }): told of each request that went out with a key (keys.js).
 * trail: where answers to an Ask me first card are written down (trail.js). keyFor and routers.get throw when a key's use can't be.
 * hasKey(email, service): whether there is one, for the cards to say so beforehand.
 * routers: { list(email), get(email, id, use) }, the routers saved in Settings (keys.js), and outFetch, the fetch() for their addresses.
 * clients: { list(email) → [{ id, name, sees, on }], waitsFor(email, id) → who has to connect first, onBack(tell(email)), ask(email, id, { model, system, messages, maxTokens }, { signal, onText }) → { text, tokens: { in, out }, cut } },
 *   the models on a person's own computers. ask throws an Error in words for the card, with offline: true when the model was never asked. None without it.
 *   Those that make pictures are asked for with engine: 'picture', and take { prompt, width, height, image }, or images in its place, in order, for one that joins several (joins, in list()).
 * pictures: where the pictures that Picture cards made are kept (pictures.js). None: there are no Picture cards.
 * tickets: feedback on Hetu (feedback.js), for a chain that new tickets set off.
 * sends: where Send webhook cards send to, and the sending (sends.js). None without the internet, or when their secret can't be read.
 * searches: which Semantic cards may search the web, and the searching (web-search.js).
 * calls: what API call cards ask, and the asking (api-calls.js). None without the internet.
 * sources: what Source cards read, and the reading (sources.js). None without the internet.
 * usage: what the cards spent (usage.js), shared with the custom cards' own requests. away: this Hetu is a copy on their own computer (../home), where only the models there can be asked.
 * allowed(email): whether this person may have Semantic cards, asked again whenever a chain starts by itself.
 * onEnd(chain): told when a chain came to its end by itself (pings.js).
 * together(email): every profile of theirs, Personal first. The day's runs are counted together. isOwner(email): whether they're an owner. Only an owner's cards see what's new in the apps and the feedback, or have an address of
 * their own on the web (Webhook). Anyone's make pictures, on a key of their own; how much they keep is counted (../people/allowance.js).
 */
export function makeAi({
  db,
  desk,
  keyFor,
  whyNot = () => '',
  keysNow = () => null,
  counted = () => {},
  hasKey = () => true,
  routers = null,
  outFetch = outside,
  clients = null,
  google = null,
  moved = () => {},
  pictures: album = null,
  styles = null,
  readNote,
  whatsNew = null,
  tickets = null,
  sends = null,
  calls = null,
  sources: feeds = null,
  searches = null,
  outsOf = () => ({}),
  rowsOf = () => '',
  itemsOf = async () => null,
  fileText = () => null,
  linksOf = () => '',
  statsOf = () => '',
  pageOf = async () => '',
  pageText = () => '',
  trail = NO_TRAIL,
  allowed = () => true,
  isOwner = () => true,
  together = (email) => [email],
  halted = () => 0,
  onEnd = () => {},
  friendsWords = () => '', // why a card waits for a press, when a friend wrote in what it reads (friends/visitors.js)
  model = 'claude-opus-5-6',
  perDay = 100,
  fetchImpl = fetch,
  now = Date.now,
  usage = makeUsage({ db, now }),
  pause = PAUSE,
  waitPicture = WAIT_PICTURE,
  away = false,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_ai (
      email TEXT NOT NULL, card TEXT NOT NULL, ask TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', answered_at INTEGER,
      problem TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, PRIMARY KEY (email, card));
    CREATE TABLE IF NOT EXISTS desk_ai_runs (id INTEGER PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER,
      why TEXT NOT NULL, ask TEXT NOT NULL, came_in TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', problem TEXT NOT NULL DEFAULT '',
      tokens_in INTEGER, tokens_out INTEGER, counts INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS desk_ai_runs_at ON desk_ai_runs (email, at);
    CREATE TABLE IF NOT EXISTS desk_chains (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, board TEXT NOT NULL, doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_timers (email TEXT NOT NULL, pane TEXT NOT NULL, since INTEGER NOT NULL, what TEXT NOT NULL DEFAULT '', PRIMARY KEY (email, pane));`);
  db.exec(`CREATE TABLE IF NOT EXISTS desk_hooks (
      email TEXT NOT NULL, card TEXT NOT NULL, token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, card))`);
  // sent: whether a text ever came. Addresses from before this was kept count as if one had.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_hooks') WHERE name = 'sent'").get())
    db.exec('ALTER TABLE desk_hooks ADD COLUMN sent INTEGER NOT NULL DEFAULT 0; UPDATE desk_hooks SET sent = 1');
  // A loop that stopped partway, or ended: where it was, so it can go on from there.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_loops (email TEXT NOT NULL, card TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (email, card))',
  );
  // A Usage card that's on: what it watches, whether it's at its limit now, when it last went off, and owed: what it has to
  // say once there are AI runs left for what it sets off.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_meters (
      email TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL, over INTEGER NOT NULL, fired_at INTEGER, owed TEXT, PRIMARY KEY (email, card))`);
  // Added after the table first went out (to staging): which way out an If or a Switch last chose, and later how sure (0 to 1) a decision model was.
  for (const [name, is] of Object.entries({ way: "TEXT NOT NULL DEFAULT ''", sure: 'REAL' }))
    if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai') WHERE name = ?").get(name))
      db.exec(`ALTER TABLE desk_ai ADD COLUMN ${name} ${is}`);
  // And later: who answered, as shown on the card (none: Claude, before there was a choice).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai') WHERE name = 'fix'").get())
    db.exec("ALTER TABLE desk_ai ADD COLUMN fix TEXT NOT NULL DEFAULT ''"); // what kind of cause its problem has (FIXES in desk/agents/why.js)
  for (const t of ['desk_ai', 'desk_ai_runs'])
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = 'who'`).get())
      db.exec(`ALTER TABLE ${t} ADD COLUMN who TEXT NOT NULL DEFAULT ''`);
  // And for a card that evolves: what the AI said to the person beside the result, and the run whose result it started from.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai_runs') WHERE name = 'said'").get())
    db.exec("ALTER TABLE desk_ai_runs ADD COLUMN said TEXT NOT NULL DEFAULT ''");
  // And for one that uses other cards: each use (tooling.js), and whether text from outside Hetu could have reached what it wrote (none: from before this was kept).
  // by_loop: paid from what a loop was allowed, and so not from the day's limit.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai_runs') WHERE name = 'by_loop'").get())
    db.exec('ALTER TABLE desk_ai_runs ADD COLUMN by_loop INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai_runs') WHERE name = 'steps'").get())
    db.exec(
      "ALTER TABLE desk_ai_runs ADD COLUMN steps TEXT NOT NULL DEFAULT ''; ALTER TABLE desk_ai_runs ADD COLUMN outside INTEGER",
    );
  // And for a Picture card: what its maker was sent, as made in make(): { words, pictures: [{ as, only }], style: [the ids of the style's pictures] }.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_ai_runs') WHERE name = 'went'").get())
    db.exec("ALTER TABLE desk_ai_runs ADD COLUMN went TEXT NOT NULL DEFAULT ''");
  const q = {
    went: db.prepare('UPDATE desk_ai_runs SET went = ? WHERE id = ?'),
    said: db.prepare('UPDATE desk_ai_runs SET said = ? WHERE id = ?'),
    by: db.prepare('UPDATE desk_ai SET who = ? WHERE email = ? AND card = ?'),
    runBy: db.prepare('UPDATE desk_ai_runs SET who = ? WHERE id = ?'),
    way: db.prepare('UPDATE desk_ai SET way = ?, sure = ? WHERE email = ? AND card = ?'),
    get: db.prepare('SELECT * FROM desk_ai WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card, updated_at FROM desk_ai WHERE email = ?'),
    asks: db.prepare("SELECT card, ask FROM desk_ai WHERE email = ? AND ask <> ''"),
    save: db.prepare(`INSERT INTO desk_ai (email, card, ask, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(email, card) DO UPDATE SET ask = excluded.ask, updated_at = excluded.updated_at`),
    // A card whose prompt only ever came in by a cord has no row yet: nothing was typed on it to save.
    answer:
      db.prepare(`INSERT INTO desk_ai (answer, answered_at, problem, updated_at, email, card) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(email, card) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at, problem = excluded.problem, updated_at = excluded.updated_at`),
    problem: db.prepare(`INSERT INTO desk_ai (problem, updated_at, email, card) VALUES (?, ?, ?, ?)
      ON CONFLICT(email, card) DO UPDATE SET problem = excluded.problem, updated_at = excluded.updated_at`),
    fix: db.prepare('UPDATE desk_ai SET fix = ? WHERE email = ? AND card = ?'),
    arrived: db.prepare(`INSERT INTO desk_ai (answer, answered_at, updated_at, email, card) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(email, card) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at, problem = '', updated_at = excluded.updated_at`),
    loop: db.prepare('SELECT doc FROM desk_loops WHERE email = ? AND card = ?'),
    saveLoop: db.prepare(
      'INSERT INTO desk_loops (email, card, doc) VALUES (?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET doc = excluded.doc',
    ),
    dropLoop: db.prepare('DELETE FROM desk_loops WHERE email = ? AND card = ?'),
    byLoop: db.prepare('UPDATE desk_ai_runs SET by_loop = 1 WHERE id = ?'),
    drop: db.prepare('DELETE FROM desk_ai WHERE email = ? AND card = ?'),
    people: db.prepare('SELECT email FROM desk_ai UNION SELECT email FROM desk_hooks'),
    start: db.prepare('INSERT INTO desk_ai_runs (email, card, at, why, ask, came_in) VALUES (?, ?, ?, ?, ?, ?)'),
    end: db.prepare(
      'UPDATE desk_ai_runs SET ended = ?, answer = ?, problem = ?, tokens_in = ?, tokens_out = ?, counts = ? WHERE id = ?',
    ),
    count: db.prepare(
      'SELECT COALESCE(SUM(counts), 0) AS n FROM desk_ai_runs WHERE email = ? AND at > ? AND by_loop = 0',
    ),
    countOf: db.prepare(
      'SELECT COALESCE(SUM(counts), 0) AS n FROM desk_ai_runs WHERE email = ? AND card = ? AND at > ?',
    ),
    rounds: db.prepare('UPDATE desk_ai_runs SET counts = ? WHERE id = ?'),
    steps: db.prepare('UPDATE desk_ai_runs SET steps = ? WHERE id = ?'),
    stain: db.prepare('UPDATE desk_ai_runs SET outside = ? WHERE id = ?'),
    history: db.prepare('SELECT * FROM desk_ai_runs WHERE email = ? AND card = ? ORDER BY at DESC, id DESC LIMIT ?'),
    past: db.prepare('SELECT * FROM desk_ai_runs WHERE email = ? AND card = ? AND id = ?'),
    madeBy: db.prepare(
      'SELECT ask, came_in FROM desk_ai_runs WHERE email = ? AND card = ? AND answer = ? ORDER BY id LIMIT 1',
    ),
    // Old runs go, but not today's: they are what the daily limit counts.
    trim: db.prepare(
      'DELETE FROM desk_ai_runs WHERE email = ? AND card = ? AND at < ? AND id NOT IN (SELECT id FROM desk_ai_runs WHERE email = ? AND card = ? ORDER BY id DESC LIMIT ?)',
    ),
    dropRuns: db.prepare('DELETE FROM desk_ai_runs WHERE email = ? AND card = ? AND at < ?'),
    addChain: db.prepare('INSERT INTO desk_chains (email, board, doc) VALUES (?, ?, ?)'),
    keepChain: db.prepare('UPDATE desk_chains SET doc = ? WHERE id = ?'),
    dropChain: db.prepare('DELETE FROM desk_chains WHERE id = ?'),
    timers: db.prepare('SELECT * FROM desk_timers'),
    timer: db.prepare(
      'INSERT INTO desk_timers (email, pane, since, what) VALUES (?, ?, ?, ?) ON CONFLICT(email, pane) DO UPDATE SET since = excluded.since, what = excluded.what',
    ),
    hookOf: db.prepare('SELECT token FROM desk_hooks WHERE email = ? AND card = ?'),
    hook: db.prepare(
      'INSERT INTO desk_hooks (token, created_at, email, card) VALUES (?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET token = excluded.token, created_at = excluded.created_at',
    ),
    hookSent: db.prepare('UPDATE desk_hooks SET sent = 1 WHERE email = ? AND card = ? AND sent = 0'),
    everSent: db.prepare('SELECT sent FROM desk_hooks WHERE email = ? AND card = ?'),
    hooked: db.prepare('SELECT * FROM desk_hooks WHERE token = ?'),
    hooks: db.prepare('SELECT * FROM desk_hooks WHERE email = ?'),
    dropHook: db.prepare('DELETE FROM desk_hooks WHERE email = ? AND card = ?'),
    meters: db.prepare('SELECT * FROM desk_meters'),
    meterOf: db.prepare('SELECT * FROM desk_meters WHERE email = ? AND card = ?'),
    meter: db.prepare(
      'INSERT INTO desk_meters (email, card, what, over, fired_at, owed) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(email, card) DO UPDATE SET what = excluded.what, over = excluded.over, fired_at = excluded.fired_at, owed = excluded.owed',
    ),
    dropMeter: db.prepare('DELETE FROM desk_meters WHERE email = ? AND card = ?'),
    dropTimer: db.prepare('DELETE FROM desk_timers WHERE email = ? AND pane = ?'),
  };
  // Runs this server was in the middle of when it stopped. Their chains go on (below), but a card that had used others doesn't do that over.
  const half = new Set(
    db
      .prepare("SELECT email, card FROM desk_ai_runs WHERE ended IS NULL AND steps <> ''")
      .all()
      .map((r) => `${r.email} ${r.card}`),
  );
  // Nor is a text sent again that may have gone out.
  for (const c of [...(sends?.cut || []), ...(calls?.cut || [])]) half.add(c);
  db.prepare("UPDATE desk_ai_runs SET ended = at, problem = 'Hetu restarted partway.' WHERE ended IS NULL").run();

  // Chains under way or queued, oldest first: { id, email, board, from: the card that set it off, beside, given: what its cards gave
  // out so far, by card, waiting: Map(card → why), running: Map(card → { why, partial, stop }),
  // away: Map(card → { at, why, ask, parts, on }), waiting for the computer its AI is on, with what it will send,
  // held: Map(an Ask me first or Send webhook card, or a loop that wasn't allowed its runs yet → { at, why, parts, text }), waiting for a yes,
  // loops: Map(a loop card → { round, of, budget, spent, start, last, prompt }), those going round, trouble: the first thing that went wrong,
  // meter: whether a Usage card set it off, up: the chain cards it runs inside, outermost first, [{ board, card }], parent: { chain, card, row }, the chain card it runs for, on another board, again: { card, parts } for a past run done over }.
  const chains = db
    .prepare('SELECT * FROM desk_chains ORDER BY id')
    .all()
    .map((r) => {
      const { running: all, waiting, held = [], away = [], loops = [], again, ...c } = JSON.parse(r.doc),
        running = all.filter(([id]) => !half.has(`${r.email} ${id}`));
      for (const [id] of all)
        if (half.has(`${r.email} ${id}`))
          q.problem.run(
            [sends, calls].some((x) => x?.cut.has(`${r.email} ${id}`))
              ? 'Hetu restarted while this was being sent. Look whether it arrived before you send it again.'
              : 'Hetu restarted while this card was using others. Look at what it did in its past runs before you run it again.',
            now(),
            r.email,
            id,
          );
      return {
        out: {},
        ...c,
        id: r.id,
        email: r.email,
        board: r.board,
        again: all.length > 0,
        waiting: new Map(again ? waiting : [...waiting, ...running]),
        running: new Map(),
        held: new Map(held),
        away: new Map(away),
        loops: new Map(loops),
      };
    });
  // Those that run for a chain card: that card is still at work, and mustn't start another.
  for (const c of chains) {
    const p = c.parent && chains.find((o) => o.id === c.parent.chain);
    if (p?.waiting.has(c.parent.card)) {
      p.waiting.delete(c.parent.card);
      p.running.set(c.parent.card, { why: 'chain', partial: '', inside: true, stop: () => stopInner(c) });
    }
  }
  const who = (email) => String(email).toLowerCase();
  let uses = null; // the gate to the cards that a card may use (uses.js), which is made after this

  // ---------- pages that watch ----------
  // While a board's cards are at work, its open page is told of each piece an AI writes, and to look again when a card starts or ends.
  // A half-written answer goes nowhere else: the next cards get it once it's whole.
  const watchers = new Map(); // "email board" → { email, tells: Set, look, pieces: Map(card → { run, at, text }), timer }
  function watch(email, board, tell) {
    const e = who(email),
      key = `${e} ${board}`,
      w = watchers.get(key) || { email: e, tells: new Set(), look: false, pieces: new Map(), timer: null };
    if ([...watchers.values()].reduce((n, x) => n + (x.email === e ? x.tells.size : 0), 0) >= MAX_WATCHING) return null;
    w.tells.add(tell);
    watchers.set(key, w);
    for (const c of chains)
      if (c.email === e && c.board === board)
        for (const [card, r] of c.running) if (r.partial) tell({ card, run: r.run, at: 0, text: r.partial });
    tell({ look: true });
    return () => {
      if (w.tells.delete(tell) && !w.tells.size) {
        clearTimeout(w.timer);
        if (watchers.get(key) === w) watchers.delete(key);
      }
    };
  }
  /** Something to tell the pages, held for a moment so that many small pieces go as one. */
  function news({ email, board }, note) {
    const w = watchers.get(`${email} ${board}`);
    if (!w) return;
    note(w);
    w.timer ||= setTimeout(() => {
      const all = [...[...w.pieces].map(([card, x]) => ({ card, ...x })), ...(w.look ? [{ look: true }] : [])];
      w.timer = null;
      w.look = false;
      w.pieces = new Map();
      for (const tell of w.tells) for (const x of all) tell(x);
    }, TOGETHER);
  }
  const changed = (chain) =>
    news(chain, (w) => {
      w.look = true;
    });
  function wrote(chain, card, me, text) {
    const at = me.partial.length;
    me.partial += text;
    news(chain, (w) => {
      const had = w.pieces.get(card);
      if (had?.run === me.run) had.text += text;
      else w.pieces.set(card, { run: me.run, at, text });
    });
  }
  const more = makeMoreRuns({ db, usage, now });
  const allowed24 = (e) => perDay + (perDay ? more.extra(together(e)[0]) : 0),
    ranToday = (e) => together(e).reduce((n, x) => n + q.count.get(x, now() - DAY).n, 0);
  const left = (email) => Math.max(0, allowed24(who(email)) - ranToday(who(email)));
  /** Whether the desk asks for more runs: they're used up, and it's an owner's to say. Where none are allowed at all, that stays. */
  const asksRuns = (email) => perDay > 0 && isOwner(who(email)) && !left(email);
  /** That question: { n: how many ran, more, minds: what they'd cost by each AI that would do them (ai-more.js) }, or null. */
  function moreRuns(email) {
    const e = who(email);
    if (!asksRuns(e)) return null;
    const on = more.cards(e),
      all = minds(e),
      makers = painters(e),
      pictures = clients?.list(e, 'picture') || [],
      bases = routers?.list(e) || [];
    const ais = boardsOf(e)
      .flatMap((b) => b.layout.panes)
      .filter((p) => on.has(p.id) && (['ai', 'paint', 'repo'].includes(p.app) || asksOne(p)))
      .map((p) => {
        const paint = p.app === 'paint',
          id = p.who || (paint ? PAINTER : 'claude'),
          m = (paint ? makers : all).find((x) => x.id === id);
        if (!m) return null; // taken away: it can't run
        if (id === 'lent') return null; // not theirs to pay
        if (id === 'client') {
          const its = (paint ? pictures : clients.list(e)).find((x) => x.id === p.model);
          return its
            ? {
                card: p.id,
                id,
                name: its.name,
                model: '',
                mind: { client: true, plan: its.plan === true, away: its.away === true },
              }
            : null;
        }
        const model =
            p.model || (paint ? usualModel(id) : p.app === 'route' && p.by === 'model' ? m.decides : m.model) || '',
          known = m.service !== 'router';
        const about = paint ? m.models.find((x) => x.id === model)?.about?.[p.fine ? 1 : 0] : undefined;
        return {
          card: p.id,
          id,
          name: m.name,
          model,
          about,
          mind: {
            base: bases.find((x) => x.id === id)?.base || '',
            asks: { want: known ? { service: m.service } : { id } },
          },
        };
      })
      .filter(Boolean);
    return { n: ranToday(e), more: MORE_RUNS, minds: more.quote(e, ais) };
  }
  /** Their yes to that, which runs nothing itself. said: what goes into the trail with it. */
  function allowRuns(email, said = {}) {
    const e = who(email),
      asked = moreRuns(e);
    if (!asked) return { status: 409, error: 'There are AI runs left already.' };
    try {
      trail.act(
        {
          do: 'more-runs',
          who: e,
          n: asked.more,
          ran: asked.n,
          cost: asked.minds.map((m) => ({ model: m.model || m.name, way: m.way, all: m.all })),
          ...said,
        },
        'grant',
      );
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    more.give(e, together(e));
    return { status: 200, left: left(e), more: asked.more };
  }
  /** The boards as they run: a card that follows its board has that board's AI on it (desk/agents/board-ai.js), and a frozen card has nothing on and no cords (desk/cards/frozen-rules.js). Not for saving. */
  const boardsOf = (email) =>
    desk.look(email).map((b) => {
      const r = running(b),
        layout = awake(r.layout);
      return layout === r.layout ? r : { ...r, layout };
    });
  const layoutOf = (email, board) => boardsOf(email).find((b) => b.id === board)?.layout || null;
  /** err: what stopped it. Its `fix`, a word from FIXES, says what kind of cause that was, where it's known. */
  const failed = (email, card, text, err = null) => {
    q.problem.run(text, now(), email, card);
    q.fix.run(Object.hasOwn(FIXES, err?.fix || '') ? err.fix : '', email, card);
  };

  const { state, check } = makeAiState({
    desk,
    GIVES,
    keysNow,
    hasKey,
    clients,
    album,
    tickets,
    sends,
    jobs: () => jobCards(),
    feeds,
    searches,
    isOwner,
    now,
    usage,
    q,
    chains,
    who,
    allowed24,
    left,
    moreRuns,
    layoutOf,
    loopState: (...a) => loopState(...a),
    apiState: (...a) => apiState(...a),
    painters: (...a) => painters(...a),
    notFor: (...a) => notFor(...a),
    minds: (...a) => minds(...a),
    reading: (...a) => reading(...a),
    queued: (...a) => queued(...a),
    lacksFor: (...a) => lacksFor(...a),
    takes: makeAiTakes({ clients, loans: clients?.loans, styles, usesOf: () => uses }).takes,
  });

  function save(email, card, { ask } = {}, { quiet = false } = {}) {
    if (!CARD.test(card)) return { status: 400, error: 'That isn’t a card.' };
    if (typeof ask !== 'string' || ask.length > MAX_ASK)
      return { status: 400, error: `Keep it under ${MAX_ASK} characters.` };
    const held = desk.locks?.card(email, card);
    if (held) return held;
    q.save.run(who(email), card, ask, now());
    if (!quiet) desk.asked(email, card);
    return { status: 200 };
  }

  /** What each of a person's Semantic cards is asked to do, by card. */
  const asks = (email) => new Map(q.asks.all(who(email)).map((r) => [r.card, r.ask]));

  /** What a card's last runs did: what set each off, what came in and what came out. */
  const history = (email, card) =>
    q.history
      .all(who(email), card, q.history.get(who(email), card, 1)?.why === 'round' ? KEPT_ROUNDS : KEPT)
      .map((r) => ({
        id: r.id,
        at: r.at,
        ended: r.ended,
        why: r.why,
        ask: r.ask,
        cameIn: JSON.parse(r.came_in),
        answer: r.answer,
        said: r.said,
        ...(r.steps ? { steps: JSON.parse(r.steps) } : {}),
        ...(r.went ? { went: JSON.parse(r.went) } : {}),
        by: r.who,
        problem: r.problem,
        tokens: (r.tokens_in || 0) + (r.tokens_out || 0),
      }));

  const isPaint = (email, card) =>
    boardsOf(who(email)).some((b) => b.layout.panes.some((p) => p.id === card && p.app === 'paint'));
  /** Give a card back the answer of one of its past runs. */
  function putBack(email, card, id) {
    const r = q.past.get(who(email), card, Number(id) || 0);
    if (!r?.answer || (isPaint(email, card) && !album?.has(email, r.answer)))
      return { status: 404, error: 'That run isn’t kept any more.' };
    const held = desk.locks?.card(email, card);
    if (held) return held;
    q.answer.run(r.answer, r.ended || r.at, '', now(), who(email), card);
    q.by.run(r.who, who(email), card);
    // What that run had read of outside Hetu is on the card again, or isn't any more.
    // Not known, from before this was kept: then it may have. A Picture card's runs keep no mark, so there's nothing to bring back.
    if (!isPaint(email, card)) uses?.mark(email, card, r.outside !== 0);
    return { status: 200 };
  }

  /** The last pictures these Picture cards made, oldest first, each with the words it was made from: [{ id, card, at, words }]. */
  const lastDrawn = (email, ids) =>
    (
      album?.last(
        email,
        ids.filter((id) => isPaint(email, id)),
      ) || []
    ).map((x) => {
      const r = q.madeBy.get(who(email), x.card, x.id);
      return {
        ...x,
        words: r
          ? [
              ...JSON.parse(r.came_in)
                .filter((p) => !p.picture && !p.kept && !p.style && !p.boxes)
                .map((p) => String(p.text ?? '').trim()),
              r.ask,
            ]
              .filter(Boolean)
              .join('\n\n')
              .slice(0, 4000)
          : '',
      };
    });
  const hasMade = (email, card) =>
    boardsOf(who(email)).some((b) => b.layout.panes.some((p) => p.id === card && p.app === 'made'));
  /** What a custom card holds on to of the pictures it was given (made.js). change: { keep: an id } or { drop: [ids] }. */
  function holding(email, card, change = null) {
    if (!album || !hasMade(email, card)) return { status: 404, error: 'That card isn’t on a board yet.' };
    if (typeof change?.keep === 'string') {
      const no = album.hold(email, card, change.keep);
      if (no)
        return {
          status: no === 'full' ? 409 : 404,
          error:
            no === 'full'
              ? 'There’s no room to keep more pictures. Let some go first.'
              : 'That picture isn’t kept any more.',
        };
    }
    if (Array.isArray(change?.drop)) album.letGo(email, card, change.drop.slice(0, 500), shown(who(email)));
    return { status: 200, kept: album.holds(email, card) };
  }

  /** Forget cards that are on none of this person's boards. A day's grace: a new card's board may not be saved yet. */
  function tidy(e) {
    const on = desk.near(e);
    for (const r of q.all.all(e))
      if (!on.has(r.card) && r.updated_at < now() - DAY) {
        q.drop.run(e, r.card);
        q.dropLoop.run(e, r.card);
        q.dropRuns.run(e, r.card, now() - DAY);
        album?.forget(e, r.card);
      }
    for (const [card, at] of album?.holders?.(e) || [])
      if (!on.has(card) && at < now() - DAY) album.letGo(e, card, undefined, shown(e));
    sends?.tidy(e, on);
    calls?.tidy(e, on);
    feeds?.tidy(e, on);
    for (const r of q.hooks.all(e)) if (!on.has(r.card) && r.created_at < now() - DAY) q.dropHook.run(e, r.card);
  }
  /** The same for everyone, once a day: so it doesn't wait until they next run something. */
  function tidyAll() {
    jobCards()?.tidy();
    for (const e of new Set([
      ...q.people.all().map((r) => r.email),
      ...(album?.people?.() || []),
      ...(sends?.people?.() || []),
      ...(calls?.people() || []),
    ]))
      try {
        tidy(e);
      } catch (err) {
        console.error('AI cards', String(err?.message || err));
      }
  }

  // ---------- chains ----------
  /**
   * Set off a chain: from a Semantic card itself, or from what is plugged into some. saw: the words of a Look-for card, whose
   * page found the object. Each time is a run of its own, working from what set it off. When the same card's last
   * run isn't over, its "If it's still running" (busy) says what happens: queue (the usual), skip, replace or beside.
   * again: a past run of a Semantic card (its id), to do over with what came in then and what the card asks now.
   * outlet: the trigger outlet of a custom card that said it's done. ticket: the feedback it's about, by id. Each ticket is
   * a matter of its own, so a newer one waits its turn rather than replace another.
   * For a loop started on its own card, loop.approve: how many AI runs it may make; loop.goOn: go on from where it last stopped. For a custom card, loop.busy: one of BUSY,
   * as its code says with each trigger.
   */
  function run(
    email,
    board,
    from,
    why = 'you',
    saw = '',
    again = null,
    outlet = null,
    pictures = null,
    ticket = undefined,
    loop = {},
  ) {
    const r = setGoing(email, board, from, why, saw, again, outlet, pictures, ticket, loop);
    // Not started: let go of its pictures, which would take up the room of the next ones.
    if (r.status !== 200 || r.skipped)
      for (const id of Object.values(pictures && typeof pictures === 'object' ? pictures : {}).slice(0, TOP))
        takePicture(email, id);
    return r;
  }
  function setGoing(
    email,
    board,
    from,
    why,
    saw,
    again,
    outlet,
    pictures,
    ticket,
    { approve, goOn: resume, busy: asked },
  ) {
    const e = who(email),
      layout = layoutOf(e, board),
      pane = layout?.panes.find((p) => p.id === from);
    if (!pane) return { status: 404, error: 'That card isn’t on this board any more.' };
    if (halted(e)) return { status: 409, error: haltedFor(e) };
    if (pane.frozen || pane.wait) return { status: 409, error: pane.frozen ? FROZEN : WAITS };
    if (pane.app === 'loop') {
      if (
        chains.some(
          (c) => c.email === e && c.board === board && [c.loops, c.running, c.waiting, c.held].some((m) => m.has(from)),
        )
      )
        return { status: 409, error: 'It’s going already, or waiting for your yes.' };
      const plan = planOf(e, layout, pane, resume),
        no = plan.problem || short(plan, approve);
      if (no) return { status: 409, error: no };
    }
    if (pane.app === 'spot') {
      if (typeof saw !== 'string' || !saw.trim() || saw.length > SAW)
        return { status: 400, error: 'It didn’t say what it saw.' };
      why = 'spot';
    }
    if (pane.app === 'listen') {
      if (typeof saw !== 'string' || !saw.trim() || saw.length > MAX_TRY)
        return { status: 400, error: 'It didn’t say what it heard.' };
      why = 'heard';
    }
    // Trying out a chain on its own board, from its In card.
    if (['enter', 'hook'].includes(pane.app) && (typeof (saw ?? '') !== 'string' || (saw || '').length > MAX_TRY))
      return { status: 400, error: 'That’s too much text.' };
    if (pane.app === 'made') why = 'card';
    if (pane.app === 'usage' && why !== 'usage')
      return { status: 400, error: 'A Usage card goes off by itself, at its limit.' };
    if (pane.app === 'ais' && why !== 'ais') return { status: 400, error: 'A Connected AIs card goes off by itself.' };
    look(e); // before this run spends anything, so a limit it goes over is seen to be crossed
    // Writing to a card that evolves, or passing its result on as it is.
    const say = pane.app === 'ai' ? String(saw || '').trim() : '',
      pass = pane.app === 'ai' && outlet === 'text';
    if (say && !pane.evolve)
      return { status: 409, error: 'This card doesn’t take messages now. Turn Evolve on first.' };
    if (say.length > MESSAGE) return { status: 400, error: `At most ${MESSAGE} characters.` };
    const hers = why === 'you'; // pressed, or written, by the person themselves
    if (say) why = 'said';
    if (pass && !q.get.get(e, from)?.answer) return { status: 409, error: 'There’s nothing to pass on yet.' };
    if (pane.app === 'ai') saw = '';
    const own = STEPS.has(pane.app),
      past = again === null ? null : q.past.get(e, from, Number(again) || 0);
    if (again !== null && (!past || !['ai', 'paint'].includes(pane.app)))
      return { status: 404, error: 'That run isn’t kept any more.' };
    const first = own
      ? [from]
      : pane.app === 'ais'
        ? startsOf(layout, from, outlet)
        : setOff(layout, from, pane.app === 'made' || (pane.app === 'pd' && outlet) ? String(outlet) : null);
    const busy = say
        ? 'queue'
        : own
          ? 'skip'
          : ticket && pane.busy === 'replace'
            ? 'queue'
            : (pane.app === 'made' && BUSY.has(asked) && asked) ||
              pane.busy ||
              (['midi', 'pd'].includes(pane.app) ? 'skip' : 'queue'),
      had = chains.filter((c) => c.email === e && c.board === board && c.from === from);
    // One that only waits for a computer makes room for this newer one, so they don't pile up while it's off. A ticket's never does.
    const old =
        own || ticket || busy === 'skip'
          ? []
          : had.filter((c) => c.away.size && !c.running.size && !c.held.size && !c.loops.size),
      same = had.filter((c) => !old.includes(c));
    // Pressed again once its own part is done: the cards after it may be at work for minutes yet, and that's no reason to leave the press out.
    const anew = busy === 'skip' && own && hers && same.length > 0 && same.every((c) => !stillAt(c, from));
    if (same.length && busy === 'skip' && !anew) return { status: 200, skipped: true };
    if (same.length >= QUEUE && busy !== 'replace')
      return { status: 429, error: `${QUEUE} runs are waiting already, so this one was left out.` };
    const says = ['enter', 'hook'].includes(pane.app); // even when it says nothing: not what it said last time
    if (saw || says) q.arrived.run(saw || '', now(), now(), e, from);
    if (saw && pane.app === 'hook') {
      q.hookSent.run(e, from);
      desk.mark(e);
    } // what was sent is theirs: the cards it reached are kept from agents from now on (private.js)
    // These show what they made out or got, and custom cards take it from there, so they're of use with no AI after them.
    if (!first.length && ['hook', 'listen', 'spot', 'usage', 'ais'].includes(pane.app)) return { status: 200 };
    if (!first.length) return { status: 400, error: 'Plug it into a Semantic card first.' };
    if (first.every((id) => layout.panes.find((p) => p.id === id).wait)) return { status: 409, error: WAITS };
    // A loop is paid from what it's allowed, so the day's limit doesn't stop it.
    // A Usage card may say it's the runs that ran out: what it sets off asks for one when it needs it.
    // Nor does it stop a Source card from looking: that asks no AI.
    if (
      !left(e) &&
      !['usage', 'send', 'api'].includes(pane.app) &&
      !pass &&
      !first.every((id) => ['source', 'api', 'job'].includes(layout.panes.find((p) => p.id === id).app)) &&
      !first.some((id) => layout.panes.find((p) => p.id === id).app === 'loop')
    ) {
      for (const id of first) failed(e, id, limit(e));
      return { status: 429, error: limit(e) };
    }
    if (pane.app === 'loop') {
      const unwritten = allowing(e, board, from, planOf(e, layout, pane, resume).most);
      if (unwritten) return unwritten;
    }
    tidy(e);
    for (const c of busy === 'replace' ? had : old) end(c);
    const chain = {
      email: e,
      board,
      from,
      ticket,
      pressed: (hers && !['midi', 'pd'].includes(pane.app)) || undefined,
      at: now(),
      meter: pane.app === 'usage' || undefined,
      beside: busy === 'beside',
      anew: anew || undefined,
      say: say || undefined,
      pass: pass || undefined,
      given: pane.app === 'made' ? { [from]: outsOf(e, from) } : saw || says ? { [from]: saw || '' } : {},
      out: {},
      over: past ? { card: from, parts: JSON.parse(past.came_in), outside: past.outside } : undefined,
      waiting: new Map(first.map((id) => [id, why])),
      running: new Map(),
      held: new Map(),
      away: new Map(),
      loops: new Map(),
      approve: Number(approve) || 0,
      goOn: resume === true,
    };
    // The pictures the page took as it started this: only in memory, never kept.
    const took = new Map(),
      take = (id) => {
        if (!took.has(id)) took.set(id, takePicture(e, id));
        return took.get(id);
      }; // one may be for several cards
    // By card, and by "card from" for each of the pictures it joins. A page from before that sends one for a card.
    chain.pics = new Map(
      Object.entries(pictures && typeof pictures === 'object' ? pictures : {})
        .slice(0, TOP)
        .map(([card, id]) => [card, take(id)]),
    );
    chain.id = Number(q.addChain.run(e, board, '').lastInsertRowid);
    chains.push(chain);
    keep(chain);
    go(e, board);
    soon(e); // it may be one more that waits
    return { status: 200 };
  }
  const { picture, takePicture, give, pictureFor, picturesFor, joinedInto, styleFor, styled } = makeAiPictures({
    Trouble,
    album,
    styles,
    isOwner,
    now,
    waitPicture,
    q,
    chains,
    who,
    changed,
  });

  // ---------- webhooks ----------
  desk.countSent((email, card) => !!q.everSent.get(who(email), card)?.sent || !!q.get.get(who(email), card)?.answer);
  /** Whether a webhook card has an address already. */
  const hooked = (email, card) => !!q.hookOf.get(who(email), card);
  /** The secret in a webhook card's address, made the first time it's asked for. fresh: a new one, so the old address stops working. */
  function hook(email, board, card, fresh = false) {
    const e = who(email);
    if (!isOwner(e)) return { status: 403, error: 'Webhooks are for whoever this Hetu belongs to.' };
    if (layoutOf(e, board)?.panes.find((p) => p.id === card)?.app !== 'hook')
      return { status: 404, error: 'That card isn’t on this board any more.' };
    let token = q.hookOf.get(e, card)?.token;
    if (!token || fresh) {
      token = crypto.randomBytes(24).toString('hex');
      q.hook.run(token, now(), e, card);
    }
    return { status: 200, token };
  }
  const rang = new Map(); // when each address was called in the last minute
  /** Something was sent to a webhook's address. Whoever sent it learns only whether it was taken. */
  function called(token, text) {
    const h = q.hooked.get(token),
      b =
        h &&
        boardsOf(h.email).find((x) =>
          x.layout.panes.some((p) => p.id === h.card && p.app === 'hook' && p.on && !p.wait),
        );
    if (!b || !allowed(h.email) || !isOwner(h.email)) return { status: 404, error: 'Nothing listens here.' };
    if (halted(h.email)) return { status: 503, error: 'Not just now. Try again later.' };
    const recent = (rang.get(token) || []).filter((at) => at > now() - 60_000);
    if (recent.length >= PER_MINUTE) return { status: 429, error: `At most ${PER_MINUTE} times a minute.` };
    rang.set(token, [...recent, now()]);
    // With only its trigger plugged in, what was sent doesn't matter: the notices of most services are longer than a chain takes.
    if (!b.layout.cables.some((c) => c.from === h.card && c.out === 'text')) text = '';
    if (text.length > MAX_TRY) return { status: 413, error: `At most ${MAX_TRY} characters.` };
    const r = run(h.email, b.id, h.card, 'hook', text.trim());
    return r.status === 200
      ? { status: 202, ok: true, ...(r.skipped ? { skipped: true } : {}) }
      : {
          status: r.status === 429 ? 429 : 409,
          error: r.status === 429 ? 'Too many runs just now. Try again later.' : 'Its card isn’t set up yet.',
        };
  }

  const limit = (email) => usedUp(allowed24(who(email)), asksRuns(email), email);
  /** Keep a chain as it stands, so it goes on after a restart. A card it was in the middle of then runs again, once. */
  /** The cards of chains under way that a computer of theirs will get, but that Hetu hasn't sent there: [{ card, engine, model, off }]. off: that
   *  computer isn't connected. Those it has already are in its own line (clients.js). */
  function pending(email) {
    const e = who(email),
      mine = chains.filter((c) => c.email === e && !c.ended && (c.waiting.size || c.away.size));
    if (!mine.length) return [];
    const boards = boardsOf(e); // as they run: a card may follow its board to a computer
    return mine.flatMap((c) => {
      const panes = boards.find((b) => b.id === c.board)?.layout.panes || [];
      return [...c.away.keys(), ...c.waiting.keys()]
        .map((id) => [panes.find((p) => p.id === id), c.away.has(id)])
        .filter(([p]) => p && ['ai', 'paint'].includes(p.app) && p.who === 'client' && p.model)
        .map(([p, off]) => ({
          card: p.id,
          engine: p.app === 'paint' ? 'picture' : 'model',
          model: p.model,
          ...(off ? { off } : {}),
        }));
    });
  }
  /** The cards that wait for a yes, for pings.js. One with a job waits for a computer's program, not for a person. */
  const held = (email) =>
    chains
      .filter((c) => c.email === who(email) && !c.ended)
      .flatMap((c) =>
        [...c.held]
          .filter(([, h]) => !h.job)
          .map(([card, h]) => ({ id: `${c.id} ${card} ${h.at ?? ''}`, card, board: c.board })),
      );
  const toLook = new Set(),
    looked = new Map(); // whose are looked at next, and what was found last
  /** Say when those change, once for several steps of a chain. */
  function lookIn(email) {
    if (toLook.has(email)) return;
    toLook.add(email);
    setImmediate(() => {
      toLook.delete(email);
      try {
        const is = JSON.stringify(pending(email));
        if (is !== (looked.get(email) || '[]')) {
          looked.set(email, is);
          moved(email);
        }
      } catch (err) {
        console.error('pending cards:', String(err.message || err));
      }
    });
  }
  const keep = (c) => {
    lookIn(c.email);
    q.keepChain.run(
      JSON.stringify({
        from: c.from,
        ticket: c.ticket,
        pressed: c.pressed,
        at: c.at,
        planned: c.planned,
        meter: c.meter,
        up: c.up,
        agreed: c.agreed,
        spent: c.spent,
        beside: c.beside,
        anew: c.anew,
        say: c.say,
        pass: c.pass,
        given: c.given,
        out: c.out,
        over: c.over,
        parent: c.parent,
        trouble: c.trouble,
        held: [...c.held],
        away: [...c.away],
        loops: [...c.loops],
        again: c.again,
        waiting: [...c.waiting],
        running: [...c.running].map(([id, r]) => [id, r.why]),
      }),
      c.id,
    );
    changed(c);
  };
  const drop = (c) => {
    lookIn(c.email);
    const i = chains.indexOf(c);
    if (i >= 0) chains.splice(i, 1);
    q.dropChain.run(c.id);
    changed(c);
    if (c.ticket && !c.parent && !c.spent) tickets?.wasFree(c.ticket);
  };
  /** Note on a ticket's chains that an AI was asked (1), or that it turned out to cost nothing (-1). */
  const spend = ({ ticket }, n) => {
    if (ticket) for (const c of chains) if (c.ticket === ticket) c.spent = (c.spent || 0) + n;
  };
  /** End a chain where it is. */
  function end(c) {
    for (const [id, st] of c.loops) stopped(c, id, st, 'Stopped');
    jobsLeft(c);
    c.waiting.clear();
    c.held.clear();
    c.away.clear();
    c.loops.clear();
    c.ended = true;
    for (const r of [...c.running.values()]) r.stop();
    drop(c);
    if (c.parent) giveBack(c, 'Stopped.');
    c.tell?.('It didn’t answer in time.');
  }
  /** Whether a chain has yet to do this card, or may come back to it in a loop. */
  const stillAt = (c, id) => c.loops.size > 0 || [c.running, c.waiting, c.held, c.away].some((m) => m.has(id));
  /** Whether a chain has to wait for an earlier one from the same card. One that was started anew doesn't: each card still does one at a time (go). */
  const queued = (c) =>
    !c.beside &&
    !c.anew &&
    chains.some((o) => o.id < c.id && o.email === c.email && o.board === c.board && o.from === c.from);

  /** Whether as many of a person's cards run as may. A chain card only waits for those inside it, so it doesn't count. */
  const full = (email) =>
    chains.reduce((n, c) => n + (c.email === email ? [...c.running.values()].filter((r) => !r.inside).length : 0), 0) >=
    PER_PERSON;
  const behind = new Map(); // email → its boards with cards that wait because of that
  const waits = (email, board) => behind.set(email, (behind.get(email) || new Set()).add(board));
  /** A card made room: go on with its board, then with the others that wait for room. */
  function goOn(email, board) {
    const others = behind.get(email);
    behind.delete(email);
    go(email, board);
    for (const b of others || []) if (b !== board) go(email, b);
  }
  /** Start what can start on a board. */
  function go(email, board) {
    const layout = layoutOf(email, board),
      here = chains.filter((c) => c.email === email && c.board === board);
    for (const c of here) {
      for (const id of c.waiting.keys())
        if (!layout?.panes.some((p) => p.id === id && STEPS.has(p.app))) c.waiting.delete(id); // taken off the board
      for (const id of c.held.keys()) if (!layout?.panes.some((p) => p.id === id)) c.held.delete(id);
      for (const id of c.away.keys()) if (!layout?.panes.some((p) => p.id === id)) c.away.delete(id);
      // A round is over once none of its cards has anything left to do.
      for (const id of c.loops.keys()) {
        if (!layout?.panes.some((p) => p.id === id)) {
          c.loops.delete(id);
          continue;
        }
        if (c.loops.get(id).held) {
          goesOn(c, id);
          continue;
        }
        if (
          !c.waiting.has(id) &&
          !c.running.has(id) &&
          ![...roundOf(layout, id)].some((x) => c.waiting.has(x) || c.running.has(x) || c.held.has(x) || c.away.has(x))
        )
          c.waiting.set(id, 'back');
      }
      if (
        !c.running.size &&
        !c.waiting.size &&
        !c.held.size &&
        !c.away.size &&
        ![...c.loops.values()].some((st) => st.held)
      ) {
        drop(c);
        if (c.parent && !c.ended) giveBack(c);
        if (!c.parent && !c.ended && !c.tell) onEnd(c);
        c.tell?.();
        continue;
      }
      if (queued(c) || update.coming) continue;
      // Those whose computer is back, or whose card has another AI now, go on with what they had.
      for (const [id, had] of c.away) {
        const pane = layout.panes.find((p) => p.id === id),
          late = now() - had.at > DAY;
        if (!late && offFor(email, pane)) continue;
        if (here.reduce((n, o) => n + o.running.size, 0) >= AT_ONCE) return;
        if (full(email)) return void waits(email, board);
        if (!c.beside && here.some((o) => o.running.has(id))) continue;
        c.away.delete(id);
        one(c, id, had.why, layout, { ...had, late });
      }
      for (const id of ready(
        layout,
        new Set(c.waiting.keys()),
        new Set([...c.running.keys(), ...c.held.keys(), ...c.away.keys()]),
      )) {
        if (here.reduce((n, o) => n + o.running.size, 0) >= AT_ONCE) return;
        if (!c.tell && full(email)) return void waits(email, board); // someone waits for a consult() right now
        // A card does one chain's work at a time, unless its chain was told to run beside the others.
        if (!c.beside && here.some((o) => o.running.has(id))) continue;
        if (here.some((o) => o !== c && o.loops.has(id))) continue; // a loop goes round for one chain at a time
        const why = c.waiting.get(id);
        c.waiting.delete(id);
        one(c, id, why, layout);
      }
    }
  }
  const { cutOff, one, onPlan } = makeAiOne({
    DAY,
    KEPT,
    RETRY,
    RETRY_LOOP,
    Trouble,
    now,
    q,
    chains,
    changed,
    wrote,
    left,
    layoutOf,
    failed,
    friendsWords,
    pictureFor,
    styleFor,
    styled,
    keep,
    spend,
    park,
    done,
    draw: (...a) => draw(...a),
    inside: (...a) => inside(...a),
    choose: (...a) => choose(...a),
    patiently: (...a) => patiently(...a),
    sendOut: (...a) => sendOut(...a),
    callOut: (...a) => callOut(...a),
    toWork: (...a) => toWork(...a),
    lookAgain: (...a) => lookAgain(...a),
    hold: (...a) => hold(...a),
    comingIn: (...a) => comingIn(...a),
    payer: (...a) => payer(...a),
    afford: (...a) => afford(...a),
    pay: (...a) => pay(...a),
    goRound: (...a) => goRound(...a),
    mindOf: (...a) => mindOf(...a),
    tooLate: (...a) => tooLate(...a),
    offFor: (...a) => offFor(...a),
    free: (...a) => free(...a),
    searches,
    get uses() {
      return uses;
    },
    get NO_TOOLS() {
      return NO_TOOLS;
    },
  });
  const tooLate = ({ on }, email, pane) => {
    const app = lacksFor(email, pane)?.app;
    return free(
      app
        ? `${app} wasn’t ready for a day, so it stopped waiting.`
        : `${on === 'one of your computers' ? 'None of your computers was' : `${on} wasn’t`} connected for a day, so it stopped waiting.`,
    );
  };
  /** What a card's computer lacks just now (clients.js), or null. */
  const lacksFor = (email, pane) =>
    clients?.lacks?.(email, pane.model, pane.app === 'paint' ? 'picture' : 'model') || null;
  /** Why a card that doesn't wait can't be asked: cant is what it can't do, when the computer isn't connected. */
  const notReady = (email, pane, cant) => {
    const l = lacksFor(email, pane);
    return new Trouble(
      l?.app
        ? `${l.app} isn’t ready on ${l.on}. Open it there, then run this again.`
        : `Your computer isn’t connected, so ${cant}.`,
    );
  };
  /** Whose computer a card has to wait for, or '' when it needn't: it's on, the card has another AI, or it's set to say so at once. */
  const offFor = (email, pane) =>
    (['ai', 'paint'].includes(pane?.app) &&
      pane.who === 'client' &&
      !pane.hurry &&
      clients?.waitsFor?.(email, pane.model, pane.app === 'paint' ? 'picture' : 'model')) ||
    '';
  /** A card's computer is off. It waits, for a day at most, and go() has it carry on. Nothing was asked, so nothing is counted. */
  function park(chain, id, had) {
    if (chain.ended || !chain.running.has(id)) return;
    chain.running.delete(id);
    if (chain.halted?.has(id)) {
      keep(chain);
      return goOn(chain.email, chain.board);
    } // its loop was stopped
    chain.away.set(id, had);
    failed(chain.email, id, '');
    keep(chain);
    goOn(chain.email, chain.board);
  }
  clients?.onBack?.((email) => {
    for (const board of new Set(chains.filter((c) => c.email === email && c.away.size).map((c) => c.board)))
      go(email, board);
  });

  /** A card is over, one way or another: note it, and start what comes next. same: it has the result it had. stays: nothing comes next.
   *  hands: what goes on, by outlet, for a card with a text of its own for each, and outlets: those that set something off. */
  function done(
    chain,
    id,
    {
      row = null,
      answer,
      problem = '',
      used = { in: 0, out: 0 },
      counts = 0,
      said,
      outlet = 'text',
      told = false,
      same = false,
      stays = false,
      hands = null,
      outlets = outlet,
    },
  ) {
    const { email } = chain;
    if (row !== null) {
      q.end.run(now(), same ? '' : answer, problem, used.in, used.out, counts, row);
      q.trim.run(email, id, now() - DAY, email, id, KEPT);
    }
    // What went wrong goes out by its own outlet, unless it was stopped by hand.
    const failing = problem && problem !== 'Stopped.' && !said;
    note(chain, id, { uses: used.uses, runs: row !== null ? counts : 0, failed: failing && !told ? 1 : 0 });
    if (chain.halted?.has(id)) {
      chain.running.delete(id);
      keep(chain);
      return goOn(email, chain.board);
    } // its loop was stopped
    chain.running.delete(id);
    if (problem) cutOff(chain, id, said);
    if (problem && !said)
      chain.trouble ||= problem === 'Stopped.' ? problem : `${nameIn(email, chain.board, id)}: ${problem}`;
    if (failing) {
      outlet = outlets = 'failed';
      hands = null;
      answer = `**${nameIn(email, chain.board, id)}** didn’t finish: ${problem}`;
    }
    if ((!problem || failing) && !chain.ended && !stays) {
      chain.given[id] = hands || answer;
      chain.out[id] = outlet;
      const after = layoutOf(email, chain.board);
      if (after) for (const next of nextInLine(after, id, outlets)) chain.waiting.set(next, 'chain');
    }
    if (!chain.ended) keep(chain);
    goOn(email, chain.board);
  }
  /** Note what a card's run used: on its own board, and on the board of each chain card it ran inside. */
  function note(chain, card, { uses = [], runs, failed }) {
    if (!uses.length && !runs && !failed) return;
    const { email, meter } = chain;
    usage.add(email, { board: chain.board, card, uses, runs, failed, meter });
    for (const up of chain.up || []) usage.add(email, { ...up, uses, runs, failed, meter, inside: true });
    soon(email);
  }
  const nameIn = (email, board, id) => calledIn(layoutOf(email, board)?.panes.find((p) => p.id === id)) || 'A card';
  /** The pictures that cards show or that are on their way along a chain: those are never let go to make room. */
  const shown = (e) =>
    new Set(
      [
        ...boardsOf(e).flatMap((b) =>
          b.layout.panes.filter((p) => p.app === 'paint').map((p) => q.get.get(e, p.id)?.answer),
        ),
        ...chains.filter((c) => c.email === e).flatMap((c) => Object.values(c.given)),
      ].filter(Boolean),
    );
  /** Why this maker can't start from that many pictures, in words for the card. */
  const cantJoin = (maker, n) =>
    maker.joins > 1
      ? `${maker.name} joins ${maker.joins} pictures at most, and ${n} are plugged in.`
      : `${maker.name} can start from one picture only, and ${n} are plugged in. Choose another maker, or unplug some.`;
  const { draw, inside, consult, stopInner, giveBack } = makeAiDraw({
    halted,
    QUEUE,
    RETRY,
    RETRY_LOOP,
    Trouble,
    album,
    now,
    q,
    chains,
    who,
    boardsOf,
    layoutOf,
    failed,
    picturesFor,
    styleFor,
    styled,
    keep,
    spend,
    end,
    go,
    tooLate,
    offFor,
    park,
    done,
    shown,
    cantJoin,
    patiently: (...a) => patiently(...a),
    comingIn: (...a) => comingIn(...a),
    afford: (...a) => afford(...a),
    pay: (...a) => pay(...a),
    makerOf: (...a) => makerOf(...a),
    make: (...a) => make(...a),
  });
  const { choose, patiently, ask, aside } = makeAiChoose({
    halted,
    matches,
    RETRY,
    RETRY_LOOP,
    Trouble,
    counted,
    now,
    usage,
    pause,
    q,
    who,
    left,
    failed,
    limit,
    spend,
    onPlan,
    done,
    comingIn: (...a) => comingIn(...a),
    afford: (...a) => afford(...a),
    pay: (...a) => pay(...a),
    mindOf: (...a) => mindOf(...a),
    notFor: (...a) => notFor(...a),
    pick: (...a) => pick(...a),
    write: (...a) => write(...a),
    free: (...a) => free(...a),
  });
  const { callOut, letCall, apiState, waiting } = makeAiApi({
    ...{ Trouble, calls, trail, allowed, isOwner, now, away, q, chains, layoutOf, failed, keep, goOn, done },
    comingIn: (...a) => comingIn(...a),
  });
  const { sendOut, owed, lookAgain, hold, decide } = makeAiSends({
    letCall,
    MAX_TRY,
    Trouble,
    tickets,
    sends,
    feeds,
    trail,
    allowed,
    isOwner,
    now,
    away,
    q,
    chains,
    who,
    layoutOf,
    failed,
    keep,
    goOn,
    done,
    comingIn: (...a) => comingIn(...a),
    planOf: (...a) => planOf(...a),
    allowing: (...a) => allowing(...a),
    begin: (...a) => begin(...a),
    short: (...a) => short(...a),
  });
  const { toWork, jobsLeft, jobCards, withJobs, job } = makeAiJob({
    db,
    desk,
    trail,
    halted,
    allowed,
    isOwner,
    now,
    q,
    chains,
    who,
    failed,
    keep,
    goOn,
    done,
  });
  const { comingIn } = makeAiComing({
    GIVES,
    Trouble,
    styles,
    readNote,
    feeds,
    calls,
    outsOf,
    rowsOf,
    itemsOf,
    fileText,
    linksOf,
    statsOf,
    pageOf,
    pageText,
    isOwner,
    q,
    roundText: (...a) => roundText(...a),
  });
  // ---------- loops ----------
  // A Loop card runs the cards between its Round outlet and its Result inlet, again and again. What comes back at the end of
  // a round goes into the next. It starts only once it's allowed the most AI runs it could make, and it's paid from that
  // and not from the day's limit.
  // Such a card asks its AI again after each card it uses, so nobody could say beforehand how many runs a round makes.
  const NO_TOOLS = 'A card that can use other cards can’t go round in a Loop. Unplug its tools.';
  const { planOf, allowing, short, roundText, loopState, payer, afford, pay, goRound, begin, goesOn } = makeAiRounds({
    joinedInto,
    DAY,
    KEPT_ROUNDS,
    Trouble,
    album,
    trail,
    now,
    q,
    chains,
    left,
    boardsOf,
    layoutOf,
    failed,
    styleFor,
    limit,
    keep,
    goOn,
    done,
    comingIn,
    NO_TOOLS,
    stopped: (...a) => stopped(...a),
    free: (...a) => free(...a),
    get uses() {
      return uses;
    },
  });
  /** Text a loop may be waiting on has changed. */
  const stirred = (email) => {
    for (const c of [...chains])
      if (c.email === who(email) && [...c.loops.values()].some((st) => st.held)) go(c.email, c.board);
  };
  const { stopped, stopAll, stop } = makeAiStop({
    q,
    chains,
    who,
    layoutOf,
    failed,
    keep,
    end,
    queued,
    go,
    cutOff,
    jobsLeft,
  });

  const { mindOf, makerOf, painters, notFor, cannot, usual, minds, loopsOn, models, lent, toClient } = makeAiWho({
    Trouble,
    keyFor,
    whyNot,
    hasKey,
    routers,
    outFetch,
    clients,
    loans: clients?.loans,
    google,
    album,
    isOwner,
    model,
    fetchImpl,
    now,
    away,
    chains,
    who,
    boardsOf,
    notReady,
    free: (...a) => free(...a),
    turn: (...a) => turn(...a),
    get lends() {
      return lends;
    },
  });
  const { setBoard, setEverywhere, touched } = makeAiBoards({
    desk,
    who,
    album,
    isOwner,
    painters,
    minds,
    usual,
    loopsOn,
    trail,
    lookIn: (e) => lookIn(e),
  });
  const free = (text, again = true) => Object.assign(new Trouble(text), { free: true, again });
  // One kept picture goes out at a time, and one that was made comes in, whoever they're for (lending.js).
  const lends = makeLine(),
    reads = makeLine();
  /** Wait for a turn to send. Nothing is spent yet when it doesn't come. */
  const turn = (line, limited, signal, name) =>
    line(limited).catch((err) => {
      if (signal.aborted) throw err;
      throw free(`Too many pictures were waiting to go to ${name}. Try again.`, false);
    });
  const { pick, make, write, reading } = makeAiAsking({
    MAX_MS,
    DECIDE_MS,
    Trouble,
    usage,
    chains,
    who,
    queued,
    lent,
    loans: clients?.loans,
    toClient,
    free,
    lends,
    reads,
    turn,
  });

  const { look, soon, spent, tick, sorted, letGo } = makeAiClock({
    due,
    reached,
    describe,
    desk,
    keysNow,
    whatsNew,
    tickets,
    feeds,
    allowed,
    isOwner,
    halted,
    now,
    usage,
    q,
    chains,
    who,
    left,
    boardsOf,
    layoutOf,
    failed,
    run,
    end,
    go,
    owed,
    painters,
    notFor,
    cannot,
    minds,
    reading,
  });

  return {
    runsGiven: more,
    tidyAll,
    atWork: () => chains.some((c) => [...c.running.values()].some((r) => !r.inside)),
    pending,
    held,
    stopAll,
    setBoard,
    setEverywhere,
    touched,
    looping: (email, board) => loopsOn(who(email), board),
    usual,
    stirred,
    withTools: (u) => {
      uses = u;
    },
    withJobs,
    job,
    consult,
    model,
    ask,
    aside,
    minds: (email) => minds(who(email)),
    canAsk: (email) => !!hasKey(who(email), 'anthropic'),
    state,
    watch,
    models,
    save,
    asks,
    check,
    history,
    putBack,
    run,
    decide,
    waiting,
    stop,
    tick: () => (jobCards()?.look(), tick()),
    left,
    asksRuns,
    allowRuns,
    hook,
    hooked,
    called,
    picture,
    drawn: (email, id) => album?.file(email, id) || null,
    lastDrawn,
    answerOf: (email, card) => q.get.get(who(email), card)?.answer || '',
    holding,
    give,
    sorted,
    letGo,
    spent,
  };
}

/** What was sent to a webhook, as text for a card: JSON laid out (or only its text, when that's all it has), a form line by line, or as it is. */
export function sentText(type, body) {
  const kind = String(type || '').toLowerCase();
  if (kind.includes('application/x-www-form-urlencoded')) {
    const all = [...new URLSearchParams(body)];
    // curl -d sends plain text and JSON under this name too: a form's names look like names.
    if (all.some(([, v]) => v) && all.every(([k]) => /^[\w.[\]-]{1,60}$/.test(k)))
      return all.length === 1 && all[0][0] === 'text' ? all[0][1] : all.map(([k, v]) => `${k}: ${v}`).join('\n');
    if (!/^\s*[[{]/.test(body)) return body;
  } else if (!kind.includes('json')) return body;
  try {
    const v = JSON.parse(body);
    if (typeof v === 'string') return v;
    return v && typeof v.text === 'string' && Object.keys(v).length === 1
      ? v.text
      : `\`\`\`json\n${JSON.stringify(v, null, 2)}\n\`\`\``;
  } catch {
    return body;
  }
}
