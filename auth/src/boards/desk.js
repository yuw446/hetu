// The desk at hetu.home.test: boards of app panes, saved per person so the layout follows them between devices.
// A board holds only where things sit (which app, where, how big), never the apps' data.
// A board's shape, and how older ones are brought to it, is in desk/boards/layout.js.

import crypto from 'node:crypto';
import { keepTheirs } from '../../desk/cards/dial-rules.js';
import { ID, MAX_BOARDS, MAX_DESK_BYTES, keepLook, migrate, num } from '../../desk/boards/layout.js';
import { USUAL, bytesOf, mostOf } from '../../desk/boards/grow-rules.js';
import { SYSTEM, inPlace, systemCards, trustCard, homeOnly, withoutHome } from '../../desk/cards/system-rules.js';
import { makePrivate } from '../cards/private.js';
import { MOST } from '../../desk/boards/ring.js';
import { makeWhoRuns } from './who-runs.js';
import { running, safeAi, sameWay } from '../../desk/agents/board-ai.js';
import { awake } from '../../desk/cards/frozen-rules.js';
import { SCHEMES } from '../../desk/settings/scheme.js';
import { cleanLook, MAX_LOOK } from '../../desk/custom/looks.js';
import { makeHistory } from './history.js';
import { makeStrangers } from './strangers.js';
import { makeAway } from './away.js';
import { makeClosed } from './closed.js';
import { makeFolded } from './folded.js';
import { makeNoteLinks } from './note-links.js';
import { keptTabs } from './tabs-kept.js';
import { makePinsKept } from './pins-kept.js';
import { makeMakers } from './makers.js';
import { makeOpeners } from './openers.js';
import { makeLocks } from './locks.js';
import { makeEars } from './ears.js';
import { makeOnce } from './once.js';
import { makeGuarded } from './guarded.js';
import { makeSpread } from './spread.js';
import { makeFilmed } from './filmed.js';
import { makeSameAs } from './same-as.js';
import { keysKept } from '../cards/keycards.js';
import { askAgain } from '../../desk/cards/happen-rules.js';
import { aisKept } from '../agents/ai-outs.js';
import { leadsTo, lightsKept } from '../cards/lights.js';
export { LAYOUT_VERSION, MADE_ID, WATCHED, migrate } from '../../desk/boards/layout.js';

const DAY = 24 * 3600_000;
/** How many boards agents may make in 24 hours, all together, and how many places they leave free. */
export const AGENT_BOARDS = { perDay: 10, left: 5 };

/** All that a board's row holds that its board is made from (out). */
const COLUMNS = ['id', 'name', 'position', 'version', 'updated_at', 'layout', 'ai'];
const frozen = (x) => {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) frozen(v);
  }
  return x;
};

/** seals: signs the versions of boards (seal.js), or null. */
export function makeDesk({ db, now = Date.now, seals = null }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_boards (
      email TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
      layout TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL,
      PRIMARY KEY (email, id));`);
  // Who runs the AI on it (desk/agents/board-ai.js), or '' when that's up to each card.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_boards') WHERE name = 'ai'").get())
    db.exec("ALTER TABLE desk_boards ADD COLUMN ai TEXT NOT NULL DEFAULT ''");
  const hidden = makePrivate({ db });
  let rowsOf = null;
  /** count(email, card): how many rows a Records card has (records.js). Without it, each counts as having some. */
  const countRows = (count) => {
    rowsOf = count;
  };
  let sentTo = null; // whether anything was sent to a Webhook card yet (ai.js)
  const countSent = (has) => {
    sentTo = has;
  };
  let takenIn = null; // whether something was taken from the page in a Browser card (browser-taken.js)
  const countTaken = (has) => {
    takenIn = has;
  };
  const real = (e) => (p) =>
    p.app === 'records'
      ? !rowsOf || rowsOf(e, p.id) > 0
      : p.app === 'hook'
        ? !sentTo || sentTo(e, p.id)
        : p.app === 'browser'
          ? !takenIn || takenIn(e, p.id)
          : true;
  /** Remember which cards feedback, rows and items have reached. After a board changes, and when a Records card gets its first rows. */
  const mark = (email, more) => {
    const e = String(email).toLowerCase();
    hidden.note(e, look(e), real(e), more);
    filmed.now(e, more);
    closing(e);
  };
  let closing = () => {}; // hears of all that can close a card to AIs, or open it again (opened-again.js)
  const q = {
    list: db.prepare('SELECT * FROM desk_boards WHERE email = ? ORDER BY position, updated_at'),
    get: db.prepare('SELECT * FROM desk_boards WHERE email = ? AND id = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM desk_boards WHERE email = ?'),
    size: db.prepare('SELECT COALESCE(SUM(octet_length(layout)), 0) AS n FROM desk_boards WHERE email = ? AND id != ?'),
    add: db.prepare(
      'INSERT INTO desk_boards (email, id, name, position, layout, ai, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
    ),
    update: db.prepare(
      'UPDATE desk_boards SET name = ?, position = ?, layout = ?, ai = ?, version = version + 1, updated_at = ? WHERE email = ? AND id = ?',
    ),
    drop: db.prepare('DELETE FROM desk_boards WHERE email = ? AND id = ?'),
    again: db.prepare(
      'INSERT INTO desk_boards (email, id, name, position, layout, ai, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
  };
  // Per-person desk settings. dev: developer mode, which lets cards change Hetu itself (mods.js, happen.js); for owners it also lists staging copies of apps (the server checks).
  // marks: whether sockets show what they carry. quick: the cards in the double-click menu, a list of keys (kinds() in
  // desk/desk.js), or null for the usual ones.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_settings (email TEXT PRIMARY KEY, dev INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);',
  );
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'marks'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN marks INTEGER NOT NULL DEFAULT 1');
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'quick'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN quick TEXT');
  q.setQuick = db.prepare(
    'INSERT INTO desk_settings (email, quick, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET quick = excluded.quick, updated_at = excluded.updated_at',
  );
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'tabs'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN tabs TEXT');
  q.setTabs = db.prepare(
    'INSERT INTO desk_settings (email, tabs, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET tabs = excluded.tabs, updated_at = excluded.updated_at',
  );
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'strong_borders'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN strong_borders INTEGER NOT NULL DEFAULT 0');
  q.setStrong = db.prepare(
    'INSERT INTO desk_settings (email, strong_borders, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET strong_borders = excluded.strong_borders, updated_at = excluded.updated_at',
  );
  // stable_layout: whether things on the desk keep their places, where they'd otherwise move to look tidier. It's on until this person turns it off.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'stable_layout'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN stable_layout INTEGER NOT NULL DEFAULT 1');
  q.setStable = db.prepare(
    'INSERT INTO desk_settings (email, stable_layout, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET stable_layout = excluded.stable_layout, updated_at = excluded.updated_at',
  );
  // board_edge: whether a line goes round the board while someone else is on it (desk/boards/rim.js). It's on until this person turns it off.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'board_edge'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN board_edge INTEGER NOT NULL DEFAULT 1');
  q.setEdge = db.prepare(
    'INSERT INTO desk_settings (email, board_edge, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET board_edge = excluded.board_edge, updated_at = excluded.updated_at',
  );
  // see_view: whether an agent may ask what's in view on the open desk (view.js). It's on until this person turns it off.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'see_view'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN see_view INTEGER NOT NULL DEFAULT 1');
  q.setSee = db.prepare(
    'INSERT INTO desk_settings (email, see_view, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET see_view = excluded.see_view, updated_at = excluded.updated_at',
  );
  // double_menu: whether a double-click on the empty board opens the quick menu. It's off until this person turns it on. (quick_menu, before it, was on
  // for everyone, so it can't tell who chose that, and isn't read any more.)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'double_menu'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN double_menu INTEGER NOT NULL DEFAULT 0');
  q.setQuickMenu = db.prepare(
    'INSERT INTO desk_settings (email, double_menu, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET double_menu = excluded.double_menu, updated_at = excluded.updated_at',
  );
  // locked: the ids of the boards this person locked against slips, a list (desk/boards/fixed.js).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'locked'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN locked TEXT');
  q.setLocked = db.prepare(
    'INSERT INTO desk_settings (email, locked, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET locked = excluded.locked, updated_at = excluded.updated_at',
  );
  // clamped: the same for the boards whose controls are locked (desk/boards/clamping.js).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'clamped'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN clamped TEXT');
  q.setClamped = db.prepare(
    'INSERT INTO desk_settings (email, clamped, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET clamped = excluded.clamped, updated_at = excluded.updated_at',
  );
  // less_motion: cards fade in place of growing and shrinking ("Animations" in Settings).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'less_motion'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN less_motion INTEGER NOT NULL DEFAULT 0');
  q.setCalm = db.prepare(
    'INSERT INTO desk_settings (email, less_motion, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET less_motion = excluded.less_motion, updated_at = excluded.updated_at',
  );
  // board_load: whether how much a board asks of the device stands on it (desk/boards/boardload.js). It's off until this person turns it on.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'board_load'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN board_load INTEGER NOT NULL DEFAULT 0');
  q.setLoad = db.prepare(
    'INSERT INTO desk_settings (email, board_load, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET board_load = excluded.board_load, updated_at = excluded.updated_at',
  );
  const folded = makeFolded(db, now),
    noteLinks = makeNoteLinks(db, now),
    everywhere = makeWhoRuns(db, now), // who runs the AI on every board that follows it
    openers = makeOpeners(db, now),
    pins = makePinsKept(db, now, (email) => stamps(email).map((b) => b.id));
  // scheme: 'light' or 'dark' ("Theme" in Settings), or nothing for what the device is set to.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'scheme'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN scheme TEXT');
  q.setScheme = db.prepare(
    'INSERT INTO desk_settings (email, scheme, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET scheme = excluded.scheme, updated_at = excluded.updated_at',
  );
  // look: Hetu's colours, sizes and parts as this person set them (desk/custom/looks.js), or nothing for Hetu's own.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'look'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN look TEXT');
  q.setLook = db.prepare(
    'INSERT INTO desk_settings (email, look, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET look = excluded.look, updated_at = excluded.updated_at',
  );
  // Whether the System board was given the card it didn't start with (system()).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_settings') WHERE name = 'trust_card'").get())
    db.exec('ALTER TABLE desk_settings ADD COLUMN trust_card INTEGER NOT NULL DEFAULT 0');
  q.trustCard = db.prepare('SELECT trust_card FROM desk_settings WHERE email = ?');
  q.trustCarded = db.prepare(
    'INSERT INTO desk_settings (email, trust_card, updated_at) VALUES (?, 1, ?) ON CONFLICT(email) DO UPDATE SET trust_card = 1',
  );
  q.settings = db.prepare(
    'SELECT look, scheme, dev, marks, quick, tabs, strong_borders, stable_layout, board_edge, less_motion, board_load, see_view, double_menu, locked, clamped FROM desk_settings WHERE email = ?',
  );
  q.setDev = db.prepare(
    'INSERT INTO desk_settings (email, dev, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET dev = excluded.dev, updated_at = excluded.updated_at',
  );
  q.setMarks = db.prepare(
    'INSERT INTO desk_settings (email, marks, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET marks = excluded.marks, updated_at = excluded.updated_at',
  );
  const out = (r) => ({
    id: r.id,
    name: r.name,
    position: r.position,
    version: r.version,
    updatedAt: r.updated_at,
    layout: migrate(JSON.parse(r.layout)),
    ...(r.ai ? { ai: safeAi(JSON.parse(r.ai)) } : {}),
  });

  const away = makeAway({ db, now }); // boards that were closed, to bring back

  /** Which cards are marked as sensitive, and whether one may be changed now (locks.js). */
  const locks = makeLocks({ db, now, boards: (email) => all(email), told: (e) => closing(e) });

  // Every board's versions (history.js). A board that has none yet, from before they were kept, starts with one of how it is.
  const closed = makeClosed({
    db,
    now,
    artifact: (email, id) => locks.artifact(email, id),
    sensitive: (email) => locks.list(email),
  }); // what was closed on each board, to bring back
  /** How far the cards marked as private close (spread.js). */
  const once = makeOnce({ db });
  const spread = makeSpread({ db, boards: (email) => all(email), panes: closed.panes, marks: locks.privates, once });
  const filmed = makeFilmed({ db, boards: (email) => all(email) });
  const { hear, onChange, trying, asOne } = makeEars({
    db,
    rules: (e) => [spread.now(e), filmed.now(e), closing(e)],
    forget: (e) => looked.delete(e),
  });
  const history = makeHistory({
    db,
    now,
    seals,
    closedOn: (email, id) => closed.list(email, id).map((x) => x.pane),
    boardOf: (email, id) => {
      const r = q.get.get(email, String(id));
      return r ? out(r) : null;
    },
    boardsOf: (email) => list(email),
  });
  // One with a Pd card joins in too: versions didn't hold patches at first.
  for (const b of db
    .prepare(
      'SELECT email, id FROM desk_boards b WHERE NOT EXISTS (SELECT 1 FROM desk_history h WHERE h.email = b.email AND h.board = b.id) OR layout LIKE \'%"app":"pd"%\'',
    )
    .all())
    history.record(b.email, b.id, '');
  /** What a Semantic card is asked was changed (ai.js). by: 'you' or 'claude'. */
  function asked(email, card, by = 'you') {
    const b = list(email).find((x) => x.layout.panes.some((p) => p.id === card));
    if (b) history.record(email, b.id, by);
    hear(email);
  }

  // When a card left the boards, so that what's kept beside it (its prompt, patch, address) is still there when they take that back (desk/boards/undo.js).
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_left (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))',
  );
  const gone = {
    add: db.prepare('INSERT OR REPLACE INTO desk_left (email, card, at) VALUES (?, ?, ?)'),
    back: db.prepare('DELETE FROM desk_left WHERE email = ? AND card = ?'),
    all: db.prepare('SELECT card FROM desk_left WHERE email = ? AND at > ?'),
    trim: db.prepare('DELETE FROM desk_left WHERE at <= ?'),
  };
  /** This person's boards and the closed ones that can be brought back: for whatever keeps, guards or clears away what belongs to a card. Never for an agent to read.
   *  Only to look at, like look()'s: the open ones are the very same, and frozen. */
  const all = (email) => [...look(email), ...away.all(email)];
  /** The ids of the cards on this person's boards. */
  const cardsOn = (email) => new Set(look(email).flatMap((b) => b.layout.panes.map((p) => p.id)));
  /** …and of those taken off in the last day, kept among a board's closed cards, or on a closed board. What's kept for any other card can be forgotten. */
  const near = (email) => {
    const e = String(email).toLowerCase();
    return new Set([
      ...cardsOn(e),
      ...gone.all.all(e, now() - DAY).map((r) => r.card),
      ...closed.ids(e),
      ...away.cards(e),
    ]);
  };
  /** …and of those in a version of a board that can still be gone back to: every card that is there or can come back. The boards are looked at last, as they are once the versions are read. */
  const canCome = async (email) => {
    const ids = await history.cardsIn(email);
    return near(email).union(ids);
  };
  /** A board changed: note which of the cards it had are on no board now, and which it has again. was, is: its layout before and now, or null when there's none. */
  function left(e, id, was, is, by = 'you') {
    const [had, has] = [was, is].map((l) => (l ? l.panes.map((p) => p.id) : [])),
      off = had.filter((id) => !has.includes(id)),
      on = has.filter((id) => !had.includes(id));
    let lost = [];
    if (off.length) {
      const all = cardsOn(e);
      gone.trim.run(now() - DAY);
      lost = off.filter((x) => !all.has(x));
      for (const x of lost) gone.add.run(e, x, now());
    }
    for (const x of on) gone.back.run(e, x);
    // A board has to save, also when this can't.
    try {
      if (on.length) closed.back(e, id, is, on);
      if (!is) closed.gone(e, id);
      else if (lost.length) closed.took(e, id, was, lost, by);
    } catch (err) {
      console.error('closed cards:', String(err?.message || err));
    }
  }

  /** Every board of this person, oldest position first. A person with none gets one, called Desk. */
  function list(email) {
    return look(email).map((b) => structuredClone(b));
  } // a copy of what look() keeps takes a quarter of the time of reading them all again
  /**
   * The same boards, only to look at: frozen, and the very same ones until a board changes. Reading every board from its text again is most of
   * what a question about cards costs the server, and opening one board asks many, so whatever only looks uses this.
   */
  const looked = new Map(),
    LOOKED = 20,
    LOOKED_CHARS = 2 * MAX_DESK_BYTES; // email → { rows, boards, size }, for so many people, and so much text in all: the one who looked last is always kept
  function look(email) {
    const e = String(email).toLowerCase(),
      had = looked.get(e);
    let rows = q.list.all(e);
    if (!rows.length) {
      q.add.run(e, 'desk', 'Desk', 0, JSON.stringify(migrate({})), '', now());
      history.record(e, 'desk', 'you');
      rows = q.list.all(e);
    }
    const as = (r, x) => !!x && COLUMNS.every((k) => r[k] === x[k]);
    looked.delete(e); // the one used last goes last
    if (had?.rows.length === rows.length && rows.every((r, i) => as(r, had.rows[i]))) {
      looked.set(e, had);
      return had.boards;
    }
    const before = new Map(had?.rows.map((r) => [r.id, r])),
      was = new Map(had?.boards.map((b) => [b.id, b]));
    const boards = Object.freeze(
      rows.map((r) => (as(r, before.get(r.id)) ? was.get(r.id) : frozen(out(r)))).sort(inPlace),
    );
    looked.set(e, { rows, boards, size: rows.reduce((n, r) => n + r.layout.length, 0) });
    let size = 0;
    for (const x of looked.values()) size += x.size;
    for (const [who, x] of looked) {
      if (who === e || (looked.size <= LOOKED && size <= LOOKED_CHARS)) break;
      looked.delete(who);
      size -= x.size;
    }
    return boards;
  }
  /** The board with Hetu itself on it (desk/cards/system.js), which its owner always has: made here once, and then theirs to arrange. Hetu adds nothing to it
   *  later, but for one card, once, on boards from before it was there: Trusted agents, which can be on no other board. It moves nothing. */
  function system(email) {
    const e = String(email).toLowerCase(),
      all = list(e),
      had = all.find((b) => b.id === SYSTEM);
    if (had && !q.trustCard.get(e)?.trust_card) {
      const { layout } = had;
      if (!layout.panes.some(homeOnly) && layout.panes.length < mostOf(layout)) {
        const p = trustCard(layout.panes, `p-${crypto.randomBytes(8).toString('hex')}`);
        if (
          put(e, SYSTEM, { ...had, layout: { ...layout, panes: [...layout.panes, p], deck: [...layout.deck, p.id] } })
            .status !== 200
        )
          return;
      }
      q.trustCarded.run(e, now());
    }
    if (had || all.length >= MAX_BOARDS) return;
    q.trustCarded.run(e, now());
    const panes = systemCards(() => `p-${crypto.randomBytes(8).toString('hex')}`);
    q.add.run(
      e,
      SYSTEM,
      'System',
      0,
      JSON.stringify(
        migrate({
          icon: 'vitals',
          colour: 'grey',
          camera: { x: 48, y: 96, scale: 0.8 },
          panes,
          deck: panes.map((p) => p.id),
          cables: [],
        }),
      ),
      '',
      now(),
    );
    history.record(e, SYSTEM, 'you');
  }
  /** The board an agent means that names none: the one changed last. Never the System board, which agents can't use. */
  const latest = (email) =>
    list(email)
      .filter((b) => b.id !== SYSTEM)
      .reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
  const guarded = makeGuarded();
  /** Why agents get nothing of a board and can't change it, or ''. */
  const shutTo = (email, id) =>
    String(id) === SYSTEM
      ? 'That’s Fran’s System board, so what’s on it stays on the desk, and only Fran changes it.'
      : guarded.says(email, id);

  /**
   * Why a board can't have this layout (its text), since all of a person's boards together would hold too much, or null. One that gets no
   * bigger can always be saved. have: its row as it is now, which may be from before a newer format. freed: how much another board gets smaller by right after (moves.js).
   */
  function tooMuch(e, id, layout, have = null, freed = 0) {
    const size = Buffer.byteLength(layout);
    return q.size.get(e, id).n + size - freed <= MAX_DESK_BYTES ||
      (have && size <= Buffer.byteLength(JSON.stringify(out(have).layout)))
      ? null
      : {
          status: 413,
          error:
            'All the boards together hold as much as they can, so that wasn’t saved. Delete a board or some cards first.',
        };
  }

  /** fn(e, was, is, by, back) hears of each save of a board, as part of it: linked.js, which carries it over to copies of a stack. */
  let follows = () => {};
  const follow = (fn) => {
    follows = fn;
  };
  /**
   * Save a board. body: { name, position, layout, version }. version is the one the device last saw: a mismatch
   * answers 409 with the stored board, and the device decides (it resends on top of it, so the newer change wins).
   * by: who changes it, for its versions: 'you' on the desk, 'claude' through the MCP. back: the version it goes back to.
   * body.ai, who runs the AI on it, counts for a new board (a copy, or a chain folded out of another), for going back, and with
   * choose (setAi). A board that's there keeps what it has: an older page doesn't know of it. freed: as for tooMuch.
   */
  function put(email, id, body, by = 'you', back = null, choose = '', freed = 0) {
    const e = String(email).toLowerCase();
    if (!ID.test(String(id))) return { status: 400, error: 'A board id is lowercase letters, digits and dashes.' };
    const b = body && typeof body === 'object' ? body : {};
    const name =
      String(b.name ?? '')
        .trim()
        .slice(0, 60) || 'Board';
    const position = Math.trunc(num(b.position, 0, 0, 1000));
    const have = q.get.get(e, id),
      read = migrate(keepLook(b.layout, have && JSON.parse(have.layout))),
      next = keepTheirs(String(id) === SYSTEM ? read : withoutHome(read), have && JSON.parse(have.layout)),
      room = have ? mostOf(JSON.parse(have.layout)) : USUAL;
    if (by === 'claude' && mostOf(next) > room) return { status: 400, error: `A board like this holds ${room} cards.` }; // only they make room (grow)
    if (room > mostOf(next)) next.most = room; // room that was made stays, also on going back to a version from before
    const layout = JSON.stringify(next);
    if (layout.length > bytesOf(next)) return { status: 413, error: 'That board is too big to save.' };
    const said = !have || back !== null || choose ? safeAi(b.ai) : out(have).ai || null,
      ai = choose ? said : everywhere.settle(e, said, have ? out(have).layout.panes : []),
      kept = ai ? JSON.stringify(ai) : '';
    const asSaid = (x) => sameWay(running(x).layout, choose);
    const held =
      have && Number(b.version) !== have.version
        ? null
        : locks.layout(e, String(id), have ? asSaid(out(have)) : null, asSaid({ layout: next, ai }));
    if (held) return held;
    const into = locks.entering(e, have ? out(have).layout : null, next);
    if (into.error) return into;
    /** What goes into a marked stack is marked before it's saved there, so it's never there without. */
    const enter = () => {
      for (const [id, kind] of into.marks) locks.set(e, [id], kind);
      locks.setLive(e, into.lives, true);
    };
    if (!have) {
      if (id === SYSTEM) return { status: 400, error: 'Hetu makes that board itself.' };
      if (q.count.get(e).n >= MAX_BOARDS) return { status: 400, error: `${MAX_BOARDS} boards is the most.` };
      const full = tooMuch(e, id, layout, null, freed);
      if (full) return full;
      enter();
      q.add.run(e, id, name, position, layout, kept, now());
      away.drop(e, String(id)); // a device that hadn't heard it was closed saved it
    } else {
      if (Number(b.version) !== have.version) return { status: 409, board: out(have) };
      const full = tooMuch(e, id, layout, have, freed);
      if (full) return full;
      mark(e); // as it was, before a cord goes
      enter();
      q.update.run(name, position, layout, kept, now(), e, id);
    }
    left(e, String(id), have ? out(have).layout : null, next, by);
    mark(e);
    history.record(e, String(id), by, back);
    // A page hears of what linked copies on this board took over as of any other change: it gets the board as it sent it.
    const board = out(q.get.get(e, id));
    follows(e, have ? out(have).layout : null, next, by, back);
    hear(e);
    return { status: 200, board };
  }

  /** Room for this many cards on a board, which they allowed an agent that asked for it (access.js). */
  function grow(email, id, most) {
    const had = q.get.get(String(email).toLowerCase(), String(id)),
      b = had && out(had);
    return b
      ? put(email, b.id, { ...b, layout: { ...b.layout, most } })
      : { status: 404, error: 'That board is gone.' };
  }

  /** Choose who runs the AI on a board. ai.js has looked at the choice and at what it does to the cards. */
  const setAi = (email, id, b, usual) => put(email, id, b, 'you', null, usual);

  /** These boards with one or some ({ id, layout }) as they would be: in place of the saved ones, or beside them when they're new. */
  const withBoard = (all, some) =>
    [some || []]
      .flat()
      .reduce(
        (all, one) => (all.some((b) => b.id === one.id) ? all.map((b) => (b.id === one.id ? one : b)) : [...all, one]),
        all,
      );
  /** The ids of this person's cards that may hold other people's feedback, so no agent gets what's in them (private.js).
   *  changed: a board ({ id, layout }) as it would be. */
  function privateCards(email, changed = null) {
    const e = String(email).toLowerCase();
    return new Set(changed ? privateNow(e, changed) : once('private', e, () => privateNow(e)));
  }
  function privateNow(e, changed = null) {
    const all = withBoard(look(e), changed);
    return new Set([
      ...hidden.cards(e, all),
      ...guarded.hidden(e),
      ...all.filter((b) => b.id === SYSTEM).flatMap((b) => b.layout.panes.map((p) => p.id)),
    ]);
  }

  /** The ids of the cards that rows of a Records card, items from Invento, a file's words or a private card's (spread.js) have reached, so no agent reads those there (private.js). */
  const rowCards = (email) => {
    const e = String(email).toLowerCase();
    return new Set(once('rows', e, () => [...hidden.rows(e, look(e)), ...spread.now(e).cards]));
  };
  /** A card was given an item by hand (packages.js), or a value of it was pinned to the bar (pinned.js): it and the cards after it count as reached from now on, for good. */
  const reached = (email, card) => {
    const e = String(email).toLowerCase();
    hidden.hold(e, String(card));
    mark(e);
  };
  /** What cords there were in a copy without internet would have closed here is closed. held: cards that rows got to there. */
  const flowed = (e, ways, held) => (held.forEach((id) => hidden.hold(e, id)), mark(e, ways), spread.now(e, ways));
  /** Fran allowed an agent's cord into this card (access.js), and it's saved: what the card got by it has to stay on the desk. */
  const cameByYes = (email, card) => {
    const e = String(email).toLowerCase();
    hidden.allowed(e, String(card));
    mark(e);
  };
  /** The ids of the cards that hold such things or are reached by them, with a board ({ id, layout }) changed. */
  const byYes = (email, changed) => {
    const e = String(email).toLowerCase();
    return hidden.byYes(e, withBoard(look(e), changed));
  };
  const { alike, marksOf, markAs } = makeSameAs({ hidden, spread, filmed, list }); // copies are as closed as what they're copies of
  /** The ids of the cards that rows or items would newly reach with a board ({ id, layout }) changed. holds(pane): one that counts as if it had some. */
  function rowsBrought(email, changed, holds) {
    const e = String(email).toLowerCase(),
      now = look(e);
    return hidden.brings(e, now, withBoard(now, changed), real(e), holds, spread.now(e).cards);
  }

  const { markGiven, given } = makeStrangers({ db, look }); // what came in a file from someone else

  // Cards with real lamps behind them (lights.js): what leads to one is Fran's to change, on any board.
  let lit = () => new Set();
  const lamps = (fn) => {
    lit = fn;
  };
  function lampsKept(e, one) {
    const ids = lit(e);
    if (!ids.size) return '';
    const all = list(e);
    return lightsKept(all, withBoard(all, one), ids);
  }
  /** An agent's change to what leads to a Live card waits for a yes (live-asks.js). */
  let fed = (email, was, next, save) => save();
  const lives = (fn) => {
    fed = fn;
  };
  /** The cards that lead to one with real lamps, near or far. */
  const lampsFrom = (email) => {
    const e = String(email).toLowerCase(),
      ids = lit(e);
    return ids.size ? leadsTo([...look(e), ...away.all(e)], ids).cards : new Set();
  };

  /** Change a board here on the server, for an agent: fn(layout) changes it, and may answer { error } to leave it as it was.
   *  What may use a key isn't an agent's to change (keysKept). keys: { drops }, for a card whose new code asks another service;
   *  { code }, for a custom card's new code, which goes to its cards on every board, the System board too; { asked }, when it's theirs, or a use they said yes to (live-asks.js). */
  /** The cards that this save of a board, from its page, lets run: those that waited for Start and don't any more. */
  function starts(email, id, body) {
    const have = q.get.get(String(email).toLowerCase(), String(id));
    if (!have || Number(body?.version) !== have.version) return []; // it won't be saved
    const was = JSON.parse(have.layout),
      waits = new Set((was.panes || []).filter((p) => p.wait).map((p) => p.id));
    return waits.size
      ? migrate(keepLook(body.layout, was))
          .panes.filter((p) => waits.has(p.id) && !p.wait)
          .map((p) => p.id)
      : [];
  }
  let last = () => '';
  /** fn(email, board, was, next): why the agent whose call it is may not change that board so, or '' (agents/board-users.js, custom/board-sites.js). was, next: its layouts. */
  const lastLook = (fn) => {
    last = fn;
  };
  function change(email, id, fn, keys = {}) {
    const r = q.get.get(String(email).toLowerCase(), String(id));
    if (!r) return { status: 404, error: 'There’s no board by that id.' };
    const shut = shutTo(r.email, r.id);
    if (shut && !(keys.code && r.id === SYSTEM)) return { status: 400, error: shut };
    const b = out(r),
      was = structuredClone(b.layout),
      no = fn(b.layout),
      held =
        no?.error ||
        keysKept(was, b.layout, keys) ||
        aisKept(was, b.layout) ||
        lampsKept(r.email, { id: r.id, layout: b.layout });
    const save = () =>
        ((no) => (no ? { status: 400, error: no } : put(email, b.id, b, 'claude')))(last(r.email, b.id, was, b.layout)),
      all = list(r.email);
    return held
      ? { status: 400, error: held }
      : fed(r.email, all, withBoard(all, { id: r.id, layout: b.layout }), save, !!keys.asked);
  }

  /** Two boards changed as one for an agent, by cards that go from the one to the other (moves.js). was, next: both, as they are and as they'd be. */
  function changeBoth(email, was, next, save) {
    const e = String(email).toLowerCase(),
      all = list(e),
      no = ({ id, layout: l }, i, _, to = next[i].layout) =>
        shutTo(e, id) || last(e, id, l, to) || keysKept(l, to) || aisKept(l, to);
    const held = was.map(no).find(Boolean) || lampsKept(e, next);
    return held ? { status: 400, error: held } : fed(e, all, withBoard(all, next), save);
  }

  const { makers, unopened } = makeMakers(db, now); // boards an agent made
  const m = {
    add: db.prepare('INSERT OR REPLACE INTO desk_makers (email, board, name, at) VALUES (?, ?, ?, ?)'),
    since: db.prepare('SELECT COUNT(*) AS n FROM desk_makers WHERE email = ? AND at > ?'),
    prune:
      db.prepare(`DELETE FROM desk_makers AS m WHERE email = ? AND at < ? AND NOT EXISTS (SELECT 1 FROM desk_boards b WHERE b.email = m.email AND b.id = m.board)
      AND NOT EXISTS (SELECT 1 FROM desk_history h WHERE h.email = m.email AND h.board = m.board)`),
  };
  let extra = () => 0;
  /** extra(email): how many more boards than usual agents may make now (more.js). */
  const allowMore = (fn) => {
    extra = fn;
  };
  /** What agents made in 24 hours: { n, most, full }. full: only that stands in the way of the next one, and not that there's no place. */
  function madeToday(email) {
    const e = String(email).toLowerCase(),
      { n } = m.since.get(e, now() - DAY);
    return {
      n,
      most: AGENT_BOARDS.perDay,
      full: n >= AGENT_BOARDS.perDay + extra(e) && q.count.get(e).n < MAX_BOARDS - AGENT_BOARDS.left,
    };
  }
  /** A new board from an agent, after the others. by: what the agent's program calls itself. All agents share the limits, since one
   *  can connect twice, and the last places stay free for the person. */
  function make(email, name, layout, by = '') {
    const e = String(email).toLowerCase(),
      all = list(e),
      day = now() - 24 * 3600_000;
    if (all.some((b) => b.name.trim().toLowerCase() === name.toLowerCase()))
      return { status: 400, error: `There’s already a board called "${name}". Use it, or choose another name.` };
    m.prune.run(e, day);
    if (all.length >= MAX_BOARDS - AGENT_BOARDS.left)
      return {
        status: 400,
        error: `There are ${all.length} boards of at most ${MAX_BOARDS}, and the last ${AGENT_BOARDS.left} are for Fran to make. Use one that’s there, or ask Fran to delete some.`,
      };
    if (madeToday(e).full)
      return {
        status: 400,
        full: 'boards',
        error: `Agents can make ${AGENT_BOARDS.perDay + extra(e)} boards a day, and that’s used up. Use one that’s there, or ask Fran to make one.`,
      };
    const id = `b-${crypto.randomBytes(8).toString('hex')}`,
      made = typeof layout === 'function' ? layout(id) : layout,
      held = lampsKept(e, { id, layout: made });
    if (held) return { status: 400, error: held };
    const r = put(
      e,
      id,
      { name, position: Math.min(1000, Math.max(0, ...all.map((b) => b.position)) + 1), layout: made },
      'claude',
    );
    if (r.status === 200) m.add.run(e, id, String(by).slice(0, 60), now());
    return r;
  }

  /** Go back to one of a board's versions (history.js), as a new version. */
  const goBack = (email, id, n) =>
    locks.whole(email, id) ||
    history.goBack(email, id, n, (next) => {
      const b = out(q.get.get(String(email).toLowerCase(), id));
      return put(email, id, { ...b, ai: null, ...next, layout: askAgain(next.layout) }, 'you', n);
    });

  /** Why a board can't leave the desk, or null. The last one stays, so the desk is never empty. */
  function stays(email, id) {
    const e = String(email).toLowerCase();
    if (!q.get.get(e, String(id))) return { status: 404, error: 'There’s no board by that id.' };
    if (id === SYSTEM) return { status: 400, error: 'Hetu keeps the System board. Its cards can go.' };
    if (list(e).filter((b) => b.id !== SYSTEM).length <= 1) return { status: 400, error: 'Keep at least one board.' };
    const held = locks.gone(
      e,
      String(id),
      closed.list(e, String(id)).map((x) => x.pane.id),
    );
    return held || null;
  }
  /** Close a board: it's off the desk, and everything of it is kept as it is, its versions and closed cards too, until openAgain or forget. */
  function close(email, id) {
    const e = String(email).toLowerCase(),
      no = stays(e, id);
    if (no) return no;
    mark(e);
    db.exec('SAVEPOINT away');
    try {
      away.put(e, out(q.get.get(e, String(id))));
      q.drop.run(e, String(id));
      db.exec('RELEASE away');
    } catch (err) {
      db.exec('ROLLBACK TO away; RELEASE away');
      throw err;
    }
    hear(e);
    return { status: 200 };
  }
  /** Put a closed board back as it was, its custom cards with the ports their code has by now. What waited for a yes to run on the desk asks again. */
  function openAgain(email, id) {
    const e = String(email).toLowerCase(),
      b = away.get(e, id);
    if (!b) return { status: 404, error: 'That board isn’t among the closed ones any more.' };
    if (q.count.get(e).n >= MAX_BOARDS)
      return { status: 400, error: `${MAX_BOARDS} boards is the most. Delete one first.` };
    const layout = JSON.stringify(askAgain(portsNow(e, b.layout))),
      full = tooMuch(e, b.id, layout);
    if (full) return full;
    db.exec('SAVEPOINT away');
    try {
      const ai = everywhere.settle(e, b.ai, b.layout.panes);
      q.again.run(e, b.id, b.name, b.position, layout, ai ? JSON.stringify(ai) : '', b.version + 1, now());
      away.drop(e, b.id);
      db.exec('RELEASE away');
    } catch (err) {
      db.exec('ROLLBACK TO away; RELEASE away');
      throw err;
    }
    mark(e);
    history.record(e, b.id, 'you');
    hear(e);
    return { status: 200, board: out(q.get.get(e, b.id)) };
  }
  /** A closed board's layout with the ports that its custom cards' code has now, without the cords whose socket went or carries something else since. */
  function portsNow(e, layout) {
    const had = new Map(),
      panes = layout.panes.map((p) => {
        const a = p.app === 'made' && locks.artifact(e, p.made);
        if (!a) return p;
        had.set(p.id, [p.ports, a.ports]);
        return { ...p, ports: a.ports };
      });
    const same = (id, side, name) => {
      const x = had.get(id),
        of = (ports) => ports?.[side]?.find((q) => q.name === name)?.type;
      return !x || of(x[0]) === of(x[1]);
    };
    return migrate({
      ...layout,
      panes,
      cables: layout.cables.filter((c) => same(c.from, 'out', c.out) && same(c.to, 'in', c.in)),
    });
  }
  const mayForget = (email, id) =>
    locks.gone(
      email,
      id,
      closed.list(email, id).map((x) => x.pane.id),
    ); // sensitive cards hold it, as on the desk
  /** Delete a closed board for good, as remove does with one on the desk. Answers why it can't go, or null. */
  function forget(email, id) {
    const e = String(email).toLowerCase(),
      b = away.get(e, id);
    if (!b) return { status: 404, error: 'That board isn’t among the closed ones any more.' };
    const held = mayForget(e, b.id);
    if (held) return held;
    away.drop(e, b.id);
    history.gone(e, b.id);
    left(e, b.id, b.layout, null);
    hear(e);
    return null;
  }
  /** Remove a board. */
  function remove(email, id) {
    const e = String(email).toLowerCase(),
      no = stays(e, id);
    if (no) return no;
    mark(e);
    const had = out(q.get.get(e, String(id))).layout;
    q.drop.run(e, String(id));
    history.gone(e, String(id));
    left(e, String(id), had, null);
    hear(e);
    return { status: 200 };
  }

  /** A saved look, cleaned again, since what may change can be other than when it was saved. */
  function worn(text) {
    let look = null;
    try {
      look = cleanLook(JSON.parse(text || 'null'));
    } catch {
      /* none */
    }
    return look ? { look } : {};
  }
  /** Use a look on this person's whole desk, or with null Hetu's own. Answers null when nothing in it may be used, or it's too long. */
  function setLook(email, raw) {
    const look = raw === null ? null : cleanLook(raw),
      text = look && JSON.stringify(look);
    if (raw !== null && (!look || text.length > MAX_LOOK)) return null;
    q.setLook.run(String(email).toLowerCase(), text, now());
    return settings(email);
  }
  /** This person's desk settings. */
  function settings(email) {
    const s = q.settings.get(String(email).toLowerCase());
    return {
      dev: !!s?.dev,
      marks: !!(s?.marks ?? 1),
      quick: s?.quick ? JSON.parse(s.quick) : null,
      ...(s?.tabs ? { tabs: JSON.parse(s.tabs) } : {}),
      ...(s?.strong_borders ? { strongBorders: true } : {}),
      ...(s?.stable_layout === 0 ? { stableLayout: false } : {}),
      ...(s?.board_edge === 0 ? { edge: false } : {}),
      ...(s?.see_view === 0 ? { seeView: false } : {}),
      ...(s?.double_menu ? { quickMenu: true } : {}),
      ...(s?.less_motion ? { lessMotion: true } : {}),
      ...(s?.board_load ? { boardLoad: true } : {}),
      ...(s?.scheme ? { scheme: s.scheme } : {}),
      ...worn(s?.look),
      ...folded.of(email),
      ...noteLinks.of(email),
      ...{ ...pins.of(email), ...openers.of(email) },
      ...(s?.locked ? { locked: JSON.parse(s.locked) } : {}),
      ...(s?.clamped ? { clamped: JSON.parse(s.clamped) } : {}),
    };
  }
  const onOff = (set) => (email, on) => {
    set.run(String(email).toLowerCase(), on ? 1 : 0, now());
    return settings(email);
  };
  /** Turn someone's own developer mode on or off. */
  const setDev = onOff(q.setDev);
  /** Show the marks in sockets, or hide them. */
  const setMarks = onOff(q.setMarks);
  const setStableLayout = onOff(q.setStable);
  const setLessMotion = onOff(q.setCalm);
  /** Show how much a board asks of the device, or don't. */
  function setBoardLoad(email, on) {
    q.setLoad.run(String(email).toLowerCase(), on ? 1 : 0, now());
    return settings(email);
  }
  /** Light, dark, or null for what each device is set to. Answers null when it's none of these. */
  function setScheme(email, scheme) {
    if (scheme !== null && !SCHEMES.includes(scheme)) return null;
    q.setScheme.run(String(email).toLowerCase(), scheme, now());
    return settings(email);
  }
  const setStrongBorders = onOff(q.setStrong);
  /** Draw a line round the board while someone else is on it, or don't. */
  const setSeeView = onOff(q.setSee);
  const setEdge = onOff(q.setEdge);
  /** Lock a board against slips, for this person, or unlock it: how it's made ('locked'), or its controls too ('clamped'). Boards that are gone leave the list. Answers null when that's no board's id. */
  function setLocked(email, id, on, what = 'locked') {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
    const there = new Set(stamps(email).map((b) => b.id)),
      ids = (settings(email)[what] || []).filter((x) => x !== id && there.has(x));
    if (on) ids.push(id); // it may be new, and not saved yet
    (what === 'clamped' ? q.setClamped : q.setLocked).run(
      String(email).toLowerCase(),
      ids.length ? JSON.stringify(ids) : null,
      now(),
    );
    return settings(email);
  }

  /** Open the quick menu with a double-click, or don't. */
  function setQuickMenu(email, on) {
    q.setQuickMenu.run(String(email).toLowerCase(), on ? 1 : 0, now());
    return settings(email);
  }
  /** Choose the cards in the double-click menu, or null for the usual ones. Answers null when that isn't a list of cards. */
  function setQuick(email, keys) {
    if (
      keys !== null &&
      !(
        Array.isArray(keys) &&
        keys.length > 0 &&
        keys.length <= MOST &&
        new Set(keys).size === keys.length &&
        keys.every((k) => typeof k === 'string' && /^[\w:-]{1,80}$/.test(k))
      )
    )
      return null;
    q.setQuick.run(String(email).toLowerCase(), keys && JSON.stringify(keys), now());
    return settings(email);
  }

  /** Where the boards' tabs are, and their groups and folders (tabs-kept.js). Answers null when it isn't that. */
  function setTabs(email, tabs) {
    const kept = keptTabs(tabs);
    if (!kept) return null;
    q.setTabs.run(String(email).toLowerCase(), JSON.stringify(kept), now());
    return settings(email);
  }

  const setNoteLinks = (email, choice) => (noteLinks.set(email, choice) ? settings(email) : null);
  const setFolded = (email, change) => (folded.set(email, change) ? settings(email) : null);
  /** Every board with a card that starts chains by itself, whoever's it is: { email, id, layout }, its cards as they run. */
  const timed = db.prepare('SELECT email, id, layout, ai FROM desk_boards WHERE layout LIKE \'%"on":true%\'');
  const withStarters = () =>
    timed.all().map((b) =>
      running({
        email: b.email,
        id: b.id,
        layout: awake(migrate(JSON.parse(b.layout))),
        ai: b.ai ? safeAi(JSON.parse(b.ai)) : null,
      }),
    );

  const sizes = db.prepare(
    'SELECT (SELECT COALESCE(SUM(LENGTH(layout)), 0) FROM desk_boards WHERE email = ?1) + (SELECT COALESCE(SUM(LENGTH(doc) + LENGTH(said)), 0) FROM desk_history WHERE email = ?1) + (SELECT COALESCE(SUM(LENGTH(doc)), 0) FROM desk_history_files WHERE email = ?1) + (SELECT COALESCE(SUM(LENGTH(doc)), 0) FROM desk_closed WHERE email = ?1) + (SELECT COALESCE(SUM(LENGTH(doc)), 0) FROM desk_away WHERE email = ?1) AS n',
  );
  /** What someone's boards take up, with every version and closed card kept. */
  const bytes = (email) => sizes.get(String(email).toLowerCase()).n;
  const versions = db.prepare('SELECT id, version FROM desk_boards WHERE email = ?');
  /** Each board's version, for a page to see whether one was changed elsewhere. */
  const stamps = (email) => versions.all(String(email).toLowerCase()).map((r) => ({ id: r.id, version: r.version }));

  return {
    list,
    look,
    all,
    system,
    latest,
    shutTo,
    bytes,
    near,
    canCome,
    cardsOn,
    put,
    setAi,
    everywhere,
    grow,
    change,
    changeBoth,
    starts,
    make,
    makers,
    madeToday,
    allowMore,
    lastLook,
    onChange,
    onClosing: (fn) => {
      closing = fn;
    },
    follow,
    guard: guarded.guard,
    onShut: guarded.onShut,
    isLocked: (email, id) => !!shutTo(email, id),
    privateCards,
    rowCards,
    reached,
    cameByYes,
    byYes,
    alike,
    marksOf,
    markAs,
    heard: hear, // what a card stands for has changed, which isn't in the layout: whoever keeps a yes for it looks again
    trying,
    asOne,
    rowsBrought,
    lamps,
    fedBy: lives,
    lampsFrom,
    countRows,
    countSent,
    countTaken,
    mark,
    markGiven,
    given,
    stamps,
    remove,
    close,
    openAgain,
    mayForget,
    forget,
    away,
    settings,
    setDev,
    setMarks,
    setStrongBorders,
    setLessMotion,
    setNoteLinks,
    setBoardLoad,
    setScheme,
    setLook,
    setStableLayout,
    setEdge,
    setSeeView,
    setLocked,
    ...{ pins, openers },
    ...unopened,
    setFolded,
    setQuick,
    setQuickMenu,
    setTabs,
    withStarters,
    asked,
    history,
    goBack,
    locks,
    spread,
    once,
    filmed,
    flowed, // from a copy (back.js)
    closed,
  };
}
