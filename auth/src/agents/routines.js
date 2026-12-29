// Routines: work that Claude Code on the owner's own computer does again on certain days, at a time the owner chose. The first kind there is keeps the
// boards' tabs in order. What comes of one is a list of changes, and nothing changes before the owner presses Apply.
//
// - What one is for is typed on the desk by its owner and kept only here. No tool of an agent's reads, writes, starts or applies one, and no board file,
//   link, mod or card brings one in.
// - Turning one on takes a fresh check of who it is (routes/api/routines.js), and so does changing what it does, when, or where while it's on.
// - One start for each time that's due, and one run at a time. While its computer is away it waits, and then makes one run for all it missed. Next to a
//   list that waits for an answer none begins. After Stop everything what was missed isn't made up for.
// - It never pays: only Claude Code on that one computer does it, on its owner's plan. A run counts there among the day's answers in chats, and here
//   before it begins. One that the computer was away for, or that a restart cut off, isn't held against the routine. Three others that fail turn it off.
// - What's suggested, applied and undone: routine-tabs.js. What it's told and may read there: routine-run.js. When it's due: routine-times.js.
import crypto from 'node:crypto';
import { ownName } from '../../desk/cards/dress.js';
import { NO_TRAIL } from '../system/trail.js';
import { makeRoutineRuns } from './routine-run.js';
import { NEVER, OFTEN, PRESS, isTime, isZone, nextAt } from './routine-times.js';
import { No, applied, listed, shownSet, stampOf, tabsNow, told as toldTabs, undone } from './routine-tabs.js';

export const MOST = 12, // routines
  A_DAY = 6, // runs, of all together
  TRIES = 3,
  MAX_WORDS = 2000,
  KEPT = 20; // runs, of each
const DAY = 86_400_000,
  LISTS = 30 * DAY; // how long what was suggested is kept, answered or not
/** Why one is off that its owner didn't turn off. */
export const ENDS = {
  tries: 'Three runs in a row didn’t work, so it was turned off.',
  computer: 'Its computer isn’t paired with Hetu any more. Choose another and turn it on.',
};
/** For the list of what's allowed (allowed.js). */
export const ALLOWED = {
  rows: ({ routines }, e) =>
    (routines?.given(e) ?? []).map((r) => ({
      id: r.id,
      is: r.at,
      at: r.at,
      what: `The routine “${r.name.replace(/["“”„‟«»]/g, ' ')}” runs ${r.often === PRESS ? 'when you press Start' : 'by itself'}`,
      says: `Claude Code${r.computer ? ` on ${r.computer}` : ''} does it, on your plan. What it suggests waits for you.`,
    })),
  end: ({ routines }, e, r) => routines.act(e, { do: 'off', id: r.id }),
};
class Bad extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** made: for what's on a board (board_get). may(email): whether they may have this. mayOn(email, board): what chats may do there (board-users.js). seenBy(email): the ids of boards others see. forgets: agent.js. */
export function makeRoutines({
  db,
  desk,
  made,
  clients,
  may,
  mayOn = () => 'as',
  seenBy = () => new Set(),
  forgets = () => {},
  halted = () => 0,
  trail = NO_TRAIL,
  told = () => {},
  now = Date.now,
  limits = {},
}) {
  // next: when it's due. due: it was, or Run now was pressed, and it hasn't begun. A run's state: on, done, failed, away, stopped. list: waits, applied, left, undone.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_routines (email TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, words TEXT NOT NULL, often TEXT NOT NULL, time TEXT NOT NULL, tz TEXT NOT NULL,
      computer TEXT NOT NULL DEFAULT '', live INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL DEFAULT 0, next INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0,
      ended TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (email, id));
    CREATE TABLE IF NOT EXISTS desk_routine_runs (id TEXT PRIMARY KEY, email TEXT NOT NULL, routine TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, why TEXT NOT NULL DEFAULT '',
      list TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL DEFAULT 0, did INTEGER NOT NULL DEFAULT 0, what TEXT, back TEXT);
    CREATE INDEX IF NOT EXISTS desk_routine_runs_of ON desk_routine_runs (email, routine, at);`);
  const q = {
    all: db.prepare('SELECT * FROM desk_routines WHERE email = ? ORDER BY at, id'),
    one: db.prepare('SELECT * FROM desk_routines WHERE email = ? AND id = ?'),
    live: db.prepare('SELECT * FROM desk_routines WHERE live = 1 ORDER BY next'),
    add: db.prepare(
      'INSERT INTO desk_routines (email, id, name, words, often, time, tz, computer, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    save: db.prepare(
      'UPDATE desk_routines SET name = ?, words = ?, often = ?, time = ?, tz = ?, computer = ? WHERE email = ? AND id = ?',
    ),
    on: db.prepare(
      "UPDATE desk_routines SET live = 1, since = ?, next = ?, due = 0, fails = 0, ended = '' WHERE email = ? AND id = ?",
    ),
    off: db.prepare('UPDATE desk_routines SET live = 0, due = 0, next = 0, ended = ? WHERE email = ? AND id = ?'),
    next: db.prepare('UPDATE desk_routines SET next = ?, due = ? WHERE email = ? AND id = ?'),
    fails: db.prepare('UPDATE desk_routines SET fails = ? WHERE email = ? AND id = ?'),
    drop: db.prepare('DELETE FROM desk_routines WHERE email = ? AND id = ?'),
    begin: db.prepare("INSERT INTO desk_routine_runs (id, email, routine, at, state) VALUES (?, ?, ?, ?, 'on')"),
    suggest: db.prepare('UPDATE desk_routine_runs SET what = ?, n = ? WHERE id = ?'),
    end: db.prepare('UPDATE desk_routine_runs SET state = ?, why = ?, list = ?, what = ?, n = ? WHERE id = ?'),
    run: db.prepare('SELECT * FROM desk_routine_runs WHERE email = ? AND id = ?'),
    runs: db.prepare('SELECT * FROM desk_routine_runs WHERE email = ? AND routine = ? ORDER BY at DESC, rowid DESC'),
    waits: db.prepare("SELECT * FROM desk_routine_runs WHERE email = ? AND list = 'waits' ORDER BY at"),
    answer: db.prepare('UPDATE desk_routine_runs SET list = ?, did = ?, back = ? WHERE id = ?'),
    since: db.prepare('SELECT COUNT(*) AS n FROM desk_routine_runs WHERE email = ? AND at > ?'),
    cut: db.prepare("UPDATE desk_routine_runs SET state = 'failed', why = ?, what = NULL, n = 0 WHERE state = 'on'"),
    dropRun: db.prepare('DELETE FROM desk_routine_runs WHERE id = ?'),
    dropRuns: db.prepare('DELETE FROM desk_routine_runs WHERE email = ? AND routine = ?'),
    dropAll: db.prepare('DELETE FROM desk_routines WHERE email = ?'),
    dropAllRuns: db.prepare('DELETE FROM desk_routine_runs WHERE email = ?'),
    old: db.prepare(
      "UPDATE desk_routine_runs SET what = NULL, back = NULL, list = CASE list WHEN 'waits' THEN 'left' ELSE list END WHERE at < ? AND state <> 'on' AND (what IS NOT NULL OR back IS NOT NULL)",
    ),
  };
  q.cut.run('Hetu started anew in the middle of it.');
  const lower = (email) => String(email).toLowerCase(),
    kit = { desk, may: mayOn, seenBy },
    on = new Map(); // email → the run that's on: { id, routine, ctl }
  const agent = makeRoutineRuns({ clients, may, forgets, limits });

  // ---------- its runs ----------
  /** The Claude Codes that could do it: only those whose app says that its owner was told there of work that begins by itself (client-go/agent.go). */
  const there = (e, computer) => clients.agentFor(e, '', { computer, kind: 'card' });
  /** Why one that's due doesn't begin, as a word the desk has a sentence for, or ''. */
  function holds(e, r) {
    if (q.waits.all(e).some((x) => x.routine === r.id)) return 'list';
    if (on.has(e)) return 'other';
    if (q.since.get(e, now() - DAY).n >= A_DAY) return 'day';
    const at = there(e, r.computer);
    if (!at) return 'off';
    if (!at.alone) return 'old';
    return at.on ? '' : at.needs || 'away';
  }
  /** The cards on one board, as the chats' tools give them. A board that's closed to AIs gives none. */
  function cardsOn(e, board) {
    const b = tabsNow(kit, e).boards.find((x) => x.id === board && !x.ours);
    if (!b) throw new No('There’s no board by that id. card_read without arguments gives them all.');
    if (desk.isLocked(e, board) || mayOn(e, board) === 'no') return { board, cards: 'This board is closed to AIs.' };
    const got = made.tool(e, 'board_get', { board }).board;
    return { board, name: got.name, ...(got.from_file ? { from_file: got.from_file } : {}), cards: got.cards ?? [] };
  }
  async function begin(e, r) {
    const id = crypto.randomBytes(12).toString('hex'),
      ctl = new AbortController(),
      mine = { id, routine: r.id, ctl };
    on.set(e, mine);
    let set = null,
      a;
    try {
      a = await agent.go(e, there(e, r.computer).id, {
        words: r.words,
        signal: ctl.signal,
        still: () => on.get(e) === mine && !halted(e),
        read: (board) => (board === undefined ? toldTabs(tabsNow(kit, e)) : cardsOn(e, board)),
        suggest(changes) {
          set = listed(tabsNow(kit, e), changes);
          q.suggest.run(JSON.stringify(set), set.rows.length, id);
          return { ok: `Fran will see ${set.rows.length} to tick. End here, unless something in it is wrong.` };
        },
        begins() {
          trail.act({ do: 'routine-run', who: e, routine: r.id, run: id }); // throws when it can't be written down
          q.begin.run(id, e, r.id, now());
          q.next.run(nextAt(r, now()), 0, e, r.id);
          told(e);
        },
      });
    } catch (err) {
      console.error('routine:', err);
      a = { how: 'failed', why: 'Something went wrong in Hetu.' };
    }
    if (on.get(e) === mine) on.delete(e);
    const had = q.one.get(e, r.id);
    if (!had) return void told(e); // it was deleted meanwhile, with its runs
    const waits = a.how === 'done' && set;
    q.end.run(
      a.how,
      a.why || '',
      waits ? 'waits' : '',
      waits ? JSON.stringify(set) : null,
      waits ? set.rows.length : 0,
      id,
    );
    trail.tell({
      do: 'routine-over',
      who: e,
      routine: r.id,
      run: id,
      ended: a.how,
      count: waits ? set.rows.length : 0,
    });
    if (a.how === 'done') q.fails.run(0, e, r.id);
    else if (a.how === 'failed') {
      q.fails.run(had.fails + 1, e, r.id);
      if (had.live && had.fails + 1 >= TRIES) off(e, r.id, 'tries');
    } else if (a.how === 'away' && had.live) q.next.run(had.next, 1, e, r.id); // it goes on waiting for that computer
    for (const x of q.runs.all(e, r.id).slice(KEPT)) if (x.list !== 'waits') q.dropRun.run(x.id);
    told(e);
  }
  /** Begin what's due. Called every half minute, and after a press. */
  function tick() {
    const t = now();
    for (const r of q.live.all()) {
      try {
        const e = r.email;
        if (!may(e)) off(e, r.id, '');
        else if (halted(e)) {
          if (r.next <= t || r.due) q.next.run(r.next <= t ? nextAt(r, t) : r.next, 0, e, r.id);
        } else if (r.due || r.next <= t) {
          const no = holds(e, r);
          if (no === 'list') {
            // The next time is as good: what waits is about the same tabs.
            q.next.run(r.next <= t ? nextAt(r, t) : r.next, 0, e, r.id);
            told(e);
          } else if (no === 'off' && !clients.computers(e).some((c) => c.id === r.computer)) off(e, r.id, 'computer');
          else if (!no) void begin(e, r);
          else if (!r.due) {
            q.next.run(nextAt(r, t), 1, e, r.id); // one run for all it misses
            told(e);
          }
        }
      } catch (err) {
        console.error('routine:', err);
      }
    }
  }
  function stopRun(e, id = '') {
    const r = on.get(e);
    if (!r || (id && r.routine !== id)) return;
    on.delete(e); // at once, so that its tools give nothing more
    r.ctl.abort();
  }
  function off(e, id, ended = '') {
    stopRun(e, id);
    q.off.run(ended, e, id);
    trail.tell({ do: 'routine-off', who: e, routine: id, ended: ended || 'you' }, 'grant');
    told(e);
  }

  // ---------- for the desk ----------
  const got = (e, id) => {
    const r = q.one.get(e, String(id ?? ''));
    if (!r) throw new Bad('That routine is gone.', 404);
    return r;
  };
  /** What was sent of one, checked. */
  function read(a, had = null) {
    const words =
      typeof a.words === 'string'
        ? a.words
            .replace(/\r\n?/g, '\n')
            .replace(/\u0000/g, '')
            .trim()
        : '';
    if (!words) throw new Bad('Write what it should do.');
    if (words.length > MAX_WORDS) throw new Bad(`Keep it under ${MAX_WORDS.toLocaleString('en-US')} characters.`);
    if (a.often !== PRESS && !OFTEN.includes(a.often)) throw new Bad('Choose how often it runs.');
    if (!isTime(a.time)) throw new Bad('Choose a time.');
    if (!isZone(a.tz)) throw new Bad('Hetu doesn’t know that time zone.');
    const name = ownName(typeof a.name === 'string' ? a.name : ''),
      computer = typeof a.computer === 'string' ? a.computer.slice(0, 60) : had?.computer || '';
    return { name: name || 'Tidy the tabs', words, often: a.often, time: a.time, tz: a.tz, computer };
  }
  const WORK = ['words', 'often', 'time', 'tz', 'computer'];
  /** Whether a press lets it do more than was agreed to, and so needs the check. */
  function asks(email, a) {
    if (a?.do === 'on') return true;
    const had = a?.do === 'save' && q.one.get(lower(email), String(a.id ?? ''));
    if (!had?.live) return false;
    const next = read(a, had);
    return WORK.some((k) => next[k] !== had[k]);
  }
  function turnOn(e, r) {
    if (halted(e)) throw new Bad('You stopped everything. Press “Let it go on” at the top first.', 409);
    const at = there(e, r.computer);
    if (!at)
      throw new Bad(
        'Claude Code has to be switched on for Hetu on one of your computers first: Settings, Computers.',
        409,
      );
    if (!at.alone) throw new Bad(`Update the Hetu app on ${at.name} first. This one can’t run routines yet.`, 409);
    trail.act({ do: 'routine-on', who: e, routine: r.id, computer: at.computer }, 'grant'); // throws when it can't be written down
    q.save.run(r.name, r.words, r.often, r.time, r.tz, at.computer, e, r.id);
    q.on.run(now(), nextAt(r, now()), e, r.id);
  }
  const DOES = {
    save(e, a) {
      const had = a.id ? got(e, a.id) : null,
        r = read(a, had);
      if (!had) {
        if (q.all.all(e).length >= MOST) throw new Bad(`${MOST} routines is the most.`);
        const id = `r-${crypto.randomBytes(8).toString('hex')}`;
        q.add.run(e, id, r.name, r.words, r.often, r.time, r.tz, r.computer, now());
        return { id };
      }
      if (had.live && WORK.some((k) => r[k] !== had[k])) {
        stopRun(e, had.id); // it was begun with the words from before
        turnOn(e, { ...r, id: had.id });
      } else q.save.run(r.name, r.words, r.often, r.time, r.tz, r.computer, e, had.id);
      return { id: had.id };
    },
    on(e, a) {
      const r = got(e, a.id);
      if (WORK.some((k) => a.seen && a.seen[k] !== r[k]))
        throw new Bad('It was changed elsewhere just now. Look again.', 409);
      if (!r.live) turnOn(e, r);
    },
    off(e, a) {
      if (got(e, a.id).live) off(e, a.id);
    },
    delete(e, a) {
      const r = got(e, a.id);
      if (r.live) off(e, r.id);
      stopRun(e, r.id);
      q.dropRuns.run(e, r.id);
      q.drop.run(e, r.id);
    },
    run(e, a) {
      const r = got(e, a.id);
      if (!r.live) throw new Bad('Turn it on first.', 409);
      if (halted(e)) throw new Bad('You stopped everything. Press “Let it go on” at the top first.', 409);
      if (on.get(e)?.routine === r.id) throw new Bad('It’s running already.', 409);
      if (holds(e, r) === 'list') throw new Bad('Answer what it suggested last time first.', 409);
      q.next.run(r.next, 1, e, r.id);
      setImmediate(tick);
    },
    stop(e, a) {
      const r = got(e, a.id);
      stopRun(e, r.id);
      if (r.due) q.next.run(r.next, 0, e, r.id); // nor does it go on waiting for its computer
    },
    apply: (e, a) => apply(e, a),
    leave(e, a) {
      const r = waiting(e, a);
      q.answer.run('left', 0, null, r.id);
      trail.tell({ do: 'routine-left', who: e, routine: r.routine, run: r.id });
    },
    undo: (e, a) => undo(e, a),
  };
  /** The list a press is about, when it's the one that was shown. */
  function waiting(e, a) {
    const r = q.run.get(e, String(a.run ?? ''));
    if (r?.list !== 'waits') throw new Bad('That list doesn’t wait any more.', 409);
    if (stampOf(JSON.parse(r.what)) !== a.stamp) throw new Bad('That list changed. Look at it again.', 409);
    return r;
  }
  /** a: { run, stamp, ticked: the ids of the boards and groups in its list that were ticked }. Looking and changing are one step: nothing here waits for anything. */
  function apply(e, a) {
    const r = waiting(e, a),
      set = JSON.parse(r.what),
      ids = Array.isArray(a.ticked) ? a.ticked : [];
    if (!ids.length || !ids.every((id) => set.rows.some((x) => x.id === id))) throw new Bad('Tick what should change.');
    trail.act({ do: 'routine-applied', who: e, routine: r.routine, run: r.id, count: ids.length });
    const { done, missed, did } = applied(kit, e, set, ids);
    q.answer.run('applied', done, JSON.stringify(did), r.id);
    return { done, missed, tabs: desk.settings(e).tabs ?? null };
  }
  function undo(e, a) {
    const r = q.run.get(e, String(a.run ?? ''));
    if (r?.list !== 'applied' || !r.back) throw new Bad('That can’t be undone any more.', 409);
    trail.act({ do: 'routine-undone', who: e, routine: r.routine, run: r.id });
    const stay = undone(kit, e, JSON.parse(r.back));
    q.answer.run('undone', r.did, null, r.id);
    return { stay, tabs: desk.settings(e).tabs ?? null };
  }
  /** One press. a.do: save, on, off, delete, run, stop, apply, leave or undo. */
  function act(email, a) {
    const e = lower(email);
    try {
      if (!may(e)) throw new Bad('Routines are for whoever this Hetu belongs to.', 403);
      if (!Object.hasOwn(DOES, String(a?.do))) throw new Bad('There’s no such press.', 404);
      const more = DOES[a.do](e, a) || {};
      told(e);
      return { status: 200, ...more, ...state(e) };
    } catch (err) {
      if (err instanceof Bad) return { status: err.status, error: err.message };
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
  }
  const shownRun = (r) => ({
    id: r.id,
    at: r.at,
    state: r.state,
    ...(r.why ? { why: r.why } : {}),
    ...(r.list ? { list: r.list, n: r.n, did: r.did } : {}),
    ...(r.back ? { undo: true } : {}),
    ...(r.what && r.list ? { kept: true } : {}),
  });
  /** What the window shows: { routines, computers }. */
  function state(email) {
    const e = lower(email),
      places = new Map();
    if (!may(e)) return { routines: [], computers: [] };
    for (const a of clients.agents(e))
      if (!places.has(a.computer))
        places.set(a.computer, { id: a.computer, name: a.name, ...(a.alone ? {} : { old: true }) });
    return {
      computers: [...places.values()],
      routines: q.all.all(e).map((r) => {
        const no = r.live && r.due && on.get(e)?.routine !== r.id ? (halted(e) ? 'halted' : holds(e, r)) : '';
        return {
          ...{ id: r.id, name: r.name, words: r.words, often: r.often, time: r.time, tz: r.tz, computer: r.computer },
          live: !!r.live,
          ...(r.live && r.next < NEVER ? { next: r.next } : {}),
          ...(on.get(e)?.routine === r.id ? { on: true } : {}),
          ...(no ? { held: no } : {}),
          ...(ENDS[r.ended] ? { ended: ENDS[r.ended] } : {}),
          runs: q.runs.all(e, r.id).map(shownRun),
        };
      }),
    };
  }
  /** One list, to draw: { id, stamp, at, by, rows, fresh, gone, shut }, or null. shut: how it was answered, when it was. */
  function set(email, id) {
    const e = lower(email),
      r = may(e) && q.run.get(e, String(id));
    if (!r?.what || !r.list) return null;
    const what = JSON.parse(r.what);
    return {
      ...{ id: r.id, stamp: stampOf(what), at: r.at, routine: r.routine, name: q.one.get(e, r.routine)?.name || '' },
      ...shownSet(tabsNow(kit, e), what),
      ...(r.list === 'waits' ? {} : { shut: r.list, did: r.did, undo: !!r.back }),
    };
  }
  /** What waits for an answer, for the one place that has all of that: nothing of what's in it. */
  const list = (email) =>
    may(lower(email))
      ? q.waits.all(lower(email)).map((r) => ({
          id: r.id,
          by: q.one.get(r.email, r.routine)?.name || '',
          n: r.n,
          since: r.at,
          stamp: stampOf(JSON.parse(r.what)),
        }))
      : [];
  /** For open pages: { rev, waits }. rev changes with all that the window shows, waits are the lists that wait for an answer. */
  const brief = (email) => ({
    rev: crypto
      .createHash('sha256')
      .update(JSON.stringify(state(email)))
      .digest('base64url')
      .slice(0, 12),
    waits: list(email),
  });
  /** Those that are on, for the list of what's allowed (allowed.js). */
  const given = (email) =>
    q.all
      .all(lower(email))
      .filter((r) => r.live)
      .map((r) => ({
        id: r.id,
        name: r.name,
        often: r.often,
        at: r.since,
        computer: there(r.email, r.computer)?.name || '',
      }));
  /** They were cut off: nothing of it stays. */
  function forget(email) {
    const e = lower(email);
    stopRun(e);
    q.dropAll.run(e);
    q.dropAllRuns.run(e);
  }
  return {
    act,
    asks,
    state,
    set,
    list,
    brief,
    given,
    tick,
    forget,
    agent,
    tidy: () => void q.old.run(now() - LISTS),
    stopFor: () => 0, // for halt.js: no connection has one
    allOver: (email) => (on.has(lower(email)) ? (stopRun(lower(email)), 1) : 0),
  };
}
