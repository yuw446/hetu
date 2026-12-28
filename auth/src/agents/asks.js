// A question that waits for Fran's yes, and the yes itself: one life for every kind. What a kind is about, its words and its numbers are its own
// (access.js is the first).
//
// - A call is refused and does nothing. Hetu writes the question itself, from ids it looks up. No tool answers one; only the desk does.
// - A yes is for one kind, one connection, one thing (want), and that thing as it is (stamp). When any of it changed, the question or the yes is gone.
// - It counts once. It's used up in the same step as what it's for: in the savepoint of a save (use), or as something longer starts (act).
// - KINDS_NEED says what a kind has to state. One that leaves something out doesn't load. Without a check of its own a kind gets the fresh one.
// - Each kind has its own table, so that a fault in one can't give another's yes. Beside its own limits, MOST_ALL wait for Fran in all and
//   MOST_EACH for one AI. A full list refuses the next one, and pushes none out.
// - What would be sent (input) is shown whole. It's in memory only, until the answer or until it was done, and never in the trail. After a restart
//   such a question is gone.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { shown } from './app-net.js';

/** The most characters any kind may let an input have. It's shown whole, so more than this nobody would read. */
export const LONGEST = 24_000;
export const MOST_ALL = 10,
  MOST_EACH = 3;
const DAY = 24 * 3600_000,
  RAN = 10 * 60_000, // how long what came of it waits for the AI that asked
  TAKES = 60_000,
  CONN = /^c-[0-9a-f]{16}$/;
const whole = (n) => Number.isInteger(n) && n > 0,
  fn = (x) => typeof x === 'function';
/** What a kind states, each with what's right for it. */
const KINDS_NEED = {
  name: (x) => typeof x === 'string' && /^[a-z]{2,20}$/.test(x), // in the trail: access-asked, access-allowed, …
  table: (x) => typeof x === 'string' && /^desk_[a-z_]{2,30}$/.test(x),
  words: fn, // (email, want, input) → { stamp, asks, does, to, was, yes, upTo } as it is now (was: what a field of the input has today, yes: what the button says, upTo: the time it's about, which the page puts in words), or null when it can't be asked (any more)
  waits: whole, // how long a question waits, in ms
  lasts: whole, // how long a yes counts
  noFor: whole, // how long a no holds, whichever AI asks
  most: whole, // that wait at once
  each: whole, // for one AI
  anHour: whole,
  signOut: (x) => ['ends', 'stays'].includes(x), // what signing out does to its questions and yeses
};
/** What it may leave out. */
const KINDS_MAY = {
  check: (x) => ['press', 'fresh'].includes(x),
  input: (x) => x === true, // something is sent or set: { field: value }. The page shows every field whole.
  longest: (x) => whole(x) && x <= LONGEST, // characters of input, names of fields and all. A longer one is refused, never cut. A kind with input has to have it.
  same: fn, // (want) → what a no is for. A kind with input has to have it, or one more letter would get around a no.
  // (want, { email, conn, id, input, signal }) → what came of it. Without it, the same call is made again and calls use().
  // It has to stop at its signal, and look at signal.aborted once more just before it sends or changes anything: a pause aborts it.
  act: fn,
  atOnce: fn, // (want, email) → null, or what a yes does by itself, at once: { status, said } or { status, error }. After an error the question still waits.
  takes: whole, // the most time act has
};
const text = (v) => (typeof v === 'string' ? v : (JSON.stringify(v) ?? ''));
const sizeOf = (input) => Object.entries(input).reduce((n, [f, v]) => n + f.length + text(v).length, 0);
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');

/** isOwner, there, paused, told: as in more.js. */
export function makeAsks({
  db,
  isOwner = () => true,
  there = () => true,
  paused = () => false,
  told = () => {},
  trail = NO_TRAIL,
  now = Date.now,
}) {
  const kinds = new Map(),
    low = (email) => String(email).toLowerCase(),
    here = (who, conn) => CONN.test(conn) && isOwner(who) && there(who, conn) && !paused(who, conn);

  let trial = null;
  /** What fn answers, with no yes used up by it, and whether there was one it would have used: { r, yes }. For what's only tried out (board-gate.js). */
  function without(fn) {
    const before = trial,
      mine = (trial = { yes: false });
    try {
      return { r: fn(), yes: mine.yes };
    } finally {
      trial = before;
      if (before) before.yes ||= mine.yes;
    }
  }

  /** A kind of question. Answers what its own file uses. */
  function kind(spec) {
    for (const [k, ok] of Object.entries(KINDS_NEED))
      if (!ok(spec[k])) throw new Error(`a kind of question has to say its ${k}`);
    for (const [k, x] of Object.entries(spec))
      if (!KINDS_NEED[k] && !(Object.hasOwn(KINDS_MAY, k) && (x === undefined || KINDS_MAY[k](x))))
        throw new Error(`a kind of question can’t have this ${k}`);
    for (const k of ['same', 'longest'])
      if (spec.input && !spec[k]) throw new Error(`a kind of question with input has to say its ${k}`);
    if (kinds.has(spec.name) || [...kinds.values()].some((k) => k.spec.table === spec.table))
      throw new Error(`there are two kinds of question called ${spec.name}`);
    const { name, table, words, waits, lasts, noFor, most, each, anHour, act, atOnce, takes = TAKES } = spec,
      check = spec.check || 'fresh',
      same = spec.same || ((want) => want);
    // state: 'waits', 'yes', 'no', 'runs' (act has begun), 'used' or 'gone'. want: what it's for, by its ids. ended: when it was answered.
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, email TEXT NOT NULL, conn TEXT NOT NULL, want TEXT NOT NULL, stamp TEXT NOT NULL,
    why TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER NOT NULL)`);
    const q = {
      add: db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?, ?, ?, ?, 'waits', ?, 0)`),
      waits: db.prepare(`SELECT * FROM ${table} WHERE email = ? AND state = 'waits' ORDER BY at`),
      one: db.prepare(`SELECT * FROM ${table} WHERE id = ? AND email = ?`),
      yes: db.prepare(
        `SELECT * FROM ${table} WHERE email = ? AND conn = ? AND want = ? AND state = 'yes' AND ended > ?`,
      ),
      given: db.prepare(`SELECT * FROM ${table} WHERE email = ? AND state = 'yes' AND ended > ? ORDER BY ended`),
      nos: db.prepare(`SELECT want FROM ${table} WHERE email = ? AND state = 'no' AND ended > ?`),
      lately: db.prepare(`SELECT count(*) n FROM ${table} WHERE email = ? AND at > ?`),
      end: db.prepare(`UPDATE ${table} SET state = ?, ended = ? WHERE id = ?`),
      live: db.prepare(`SELECT id, conn FROM ${table} WHERE email = ? AND state IN ('waits', 'yes')`),
      old: db.prepare(`DELETE FROM ${table} WHERE at <= ?`),
    };
    const spent = [], // yeses used in the save that's under way
      inputs = new Map(), // question → what would be sent
      runs = new Map(); // question → { who, conn, stop, at, out }: what was started by a yes
    /** What it's for, as it's kept: with its input only as a hash. */
    const wantOf = (want, input) => JSON.stringify(spec.input ? { want, input: sha(input) } : want),
      idsOf = (json) => (spec.input ? JSON.parse(json).want : JSON.parse(json)),
      sameAs = (json) => JSON.stringify(same(idsOf(json)));
    const close = (state, r) => {
      q.end.run(state, now(), r.id);
      if (state !== 'yes') inputs.delete(r.id);
    };
    /** As it is now, or null when it's not what was asked about. */
    const still = (who, r) => {
      if (!here(who, r.conn) || (spec.input && !inputs.has(r.id))) return null;
      const is = words(who, idsOf(r.want), inputs.get(r.id)?.input);
      return is && is.stamp === r.stamp ? is : null;
    };
    /** Those that still wait, oldest first, with their words. One whose thing changed since is gone. */
    function open(who) {
      q.old.run(now() - 7 * DAY);
      for (const [id, x] of inputs) if (x.at <= now() - waits - lasts) inputs.delete(id);
      return q.waits.all(who).flatMap((r) => {
        const is = r.at > now() - waits && still(who, r);
        if (is) return [{ ...r, ...is, input: inputs.get(r.id)?.input }];
        close('gone', r);
        return [];
      });
    }

    /** Ask. Answers { id, asks }, or { no }: 'changed', 'said no', 'busy' (its own other question waits), 'full', 'hour' or 'long'. */
    function ask(email, conn, want, { why = '', input: given = {} } = {}) {
      if (spec.input && sizeOf(given) > spec.longest) return { no: 'long' };
      const who = low(email),
        input = spec.input ? structuredClone(given) : undefined,
        is = here(who, conn) ? words(who, want, input) : null,
        kept = wantOf(want, input);
      if (!is) return { no: 'changed' };
      if (q.nos.all(who, now() - noFor).some((r) => sameAs(r.want) === sameAs(kept))) return { no: 'said no' };
      const all = open(who),
        own = all.filter((r) => r.conn === conn),
        had = own.find((r) => r.want === kept);
      if (had) return { id: had.id, asks: is.asks };
      if (own.length >= each) return { no: 'busy' };
      const every = [...kinds.values()].flatMap((k) => k.open(who));
      if (all.length >= most || every.length >= MOST_ALL || every.filter((r) => r.conn === conn).length >= MOST_EACH)
        return { no: 'full' };
      if (q.lately.get(who, now() - 3600_000).n >= anHour) return { no: 'hour' };
      const id = crypto.randomBytes(16).toString('hex');
      trail.act({ ...want, do: `${name}-asked`, who, conn, id }, 'grant');
      if (spec.input) inputs.set(id, { input, at: now() });
      q.add.run(id, who, conn, kept, is.stamp, why, now());
      told(who);
      return { id, asks: is.asks };
    }
    /** How a question of that connection stands: { state, want }, 'gone' too for a yes that's too old, or null when there's none by that id. */
    function stands(email, conn, id) {
      const who = low(email);
      open(who);
      const r = q.one.get(String(id), who);
      if (!r || r.conn !== conn) return null;
      const old = r.state === 'yes' && r.ended <= now() - lasts;
      return { state: old ? 'gone' : r.state, want: idsOf(r.want) };
    }

    /** What a yes started. It was used up before this. */
    function start(who, r, input) {
      const run = { who, conn: r.conn, stop: new AbortController(), at: now(), out: null },
        end = (out) => {
          if (run.out) return;
          clearTimeout(timer);
          close('used', r);
          Object.assign(run, { out, at: now() });
          trail.tell({ do: `${name}-done`, who, conn: r.conn, id: r.id, ok: !!out.ok }, 'grant');
          told(who);
        },
        timer = setTimeout(() => {
          run.stop.abort();
          end({ ok: false, why: 'It took too long, so Hetu stopped waiting. It may have been done.' });
        }, takes);
      timer.unref?.();
      run.end = end;
      runs.set(r.id, run);
      Promise.resolve()
        .then(() => act(idsOf(r.want), { email: who, conn: r.conn, id: r.id, input, signal: run.stop.signal }))
        .then(
          (value) => end({ ok: true, value }),
          (err) => {
            console.error(`${name}:`, String(err?.message || err));
            end({ ok: false, why: 'It didn’t work. It may have been done in part.' });
          },
        );
    }
    /** What came of it, once, for the connection that asked: { running } or { ok, value, why }. null when there's nothing (any more). */
    function result(email, conn, id) {
      for (const [k, x] of runs) if (x.out && x.at <= now() - RAN) runs.delete(k);
      const who = low(email),
        x = runs.get(String(id));
      if (!here(who, conn)) return null;
      if (!x) {
        // Hetu was restarted while it ran, so nobody knows how far it got.
        const r = q.one.get(String(id), who);
        if (r?.state !== 'runs' || r.conn !== conn) return null;
        close('used', r);
        return {
          ok: false,
          why: 'Hetu was restarted while this was being done. It may have been done, so look before you ask again.',
        };
      }
      if (x.who !== who || x.conn !== conn) return null;
      if (!x.out) return { running: true };
      runs.delete(String(id));
      return x.out;
    }

    /** Their answer to one that waits. */
    function answer(who, r, yes) {
      const e = { ...idsOf(r.want), who, conn: r.conn, id: r.id };
      if (yes !== true) {
        trail.tell({ ...e, do: `${name}-refused` }, 'grant');
        close('no', r);
        told(who);
        return { status: 200, said: '' };
      }
      try {
        trail.act({ ...e, do: `${name}-allowed` }, 'grant');
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
      const did = atOnce?.(idsOf(r.want), who);
      if (did && did.status !== 200) return did;
      const input = inputs.get(r.id)?.input;
      close(did ? 'used' : act ? 'runs' : 'yes', r);
      if (act && !did) start(who, r, input);
      told(who);
      if (did) return did;
      return {
        status: 200,
        said: act
          ? 'Allowed once. It’s being done now.'
          : `Allowed once, within ${lasts === 3600_000 ? 'the hour' : `${Math.round(lasts / 60_000)} minutes`}. Tell your AI to try again.`,
      };
    }
    /** Whether they allowed this very thing, as it is now. It's used up by that, so call it in the savepoint of the save. */
    function use(email, conn, want, input) {
      const who = low(email),
        all = here(who, conn) ? q.yes.all(who, conn, wantOf(want, input), now() - lasts) : [],
        stamp = all.length ? words(who, want, input)?.stamp : null;
      if (trial) {
        trial.yes ||= all.some((r) => r.stamp === stamp);
        return false;
      }
      let ok = false;
      for (const r of all) {
        const fits = !ok && r.stamp === stamp;
        ok ||= fits;
        close(fits ? 'used' : 'gone', r);
        if (fits) spent.push({ ...want, do: `${name}-used`, who, conn, id: r.id });
      }
      return ok;
    }
    /** The save that yeses were used for went through, or was taken back with them. */
    function saved(ok) {
      for (const x of spent.splice(0)) if (ok) trail.tell(x, 'grant');
    }
    /** The yeses that still count, as use() would find them: [{ id, conn, asks, stamp, at, until }]. */
    function allowed(email) {
      const who = low(email);
      return q.given.all(who, now() - lasts).flatMap((r) => {
        const is = still(who, r);
        return is
          ? [{ id: r.id, conn: r.conn, asks: is.asks, stamp: r.stamp, at: r.ended, until: r.ended + lasts }]
          : [];
      });
    }
    /** They take back a yes that wasn't used yet. */
    function takeBack(email, id) {
      const who = low(email),
        r = q.one.get(String(id), who);
      if (r?.state !== 'yes') return;
      close('gone', r);
      trail.tell({ do: `${name}-ended`, who, conn: r.conn, id: r.id, why: 'person' }, 'grant');
    }
    /** Ends what waits, what's allowed and what runs: of one connection, or with conn undefined of all. */
    function end(who, conn) {
      const its = (x) => conn === undefined || x.conn === conn;
      for (const r of q.live.all(who).filter(its)) close('gone', r);
      for (const [id, x] of runs)
        if (x.who === who && its(x)) {
          x.stop.abort();
          x.end({ ok: false });
          runs.delete(id);
        }
    }
    kinds.set(name, { spec, check, open, answer, end, allowed, takeBack, one: (who, id) => q.one.get(id, who) });
    return { ask, stands, result, use, saved, here };
  }

  const find = (who, id) => {
    for (const k of kinds.values()) {
      const r = k.open(who).find((x) => x.id === id);
      if (r) return { k, r };
    }
    return null;
  };
  const row = (r) => ({
    id: r.id,
    conn: r.conn,
    asks: r.asks,
    does: r.does,
    why: r.why,
    ...(r.yes ? { yes: r.yes } : {}),
    ...(r.to ? { to: r.to } : {}),
    ...(r.upTo ? { up_to: r.upTo } : {}),
    // Whole, with what can't be seen written out, and beside it what the field has today when the kind says so.
    ...(r.input
      ? {
          input: Object.entries(r.input).map(([f, v]) => [
            shown(f),
            shown(text(v)),
            ...(r.was && Object.hasOwn(r.was, f) ? [shown(text(r.was[f]))] : []),
          ]),
        }
      : {}),
  });
  return {
    kind,
    without,
    names: () => [...kinds.keys()],
    /** Every question that waits, oldest first. */
    list(email) {
      const who = low(email);
      return [...kinds.values()]
        .flatMap((k) => k.open(who))
        .sort((a, b) => a.at - b.at)
        .map(row);
    },
    /** Whether a yes to it wants a fresh check. */
    fresh: (email, id) => find(low(email), String(id ?? ''))?.k.check === 'fresh',
    /** Their answer, for whichever kind it is. checked: that a fresh check held. The first answer counts. */
    answer(email, { id, yes } = {}, checked = false) {
      const who = low(email),
        x = find(who, String(id ?? ''));
      if (!x) {
        const had = [...kinds.values()].map((k) => k.one(who, String(id ?? ''))).find(Boolean);
        return {
          status: 404,
          error: ['yes', 'no', 'runs', 'used'].includes(had?.state)
            ? 'You answered that already.'
            : 'That isn’t waiting any more. The cards may have changed.',
        };
      }
      if (yes === true && x.k.check === 'fresh' && !checked) return { status: 403, error: 'Confirm it’s you first.' };
      return x.k.answer(who, x.r, yes);
    },
    /** Every yes that still counts, for the list of what's allowed (allowed.js). */
    allowed: (email) => [...kinds.values()].flatMap((k) => k.allowed(email)),
    takeBack(email, id) {
      for (const k of kinds.values()) k.takeBack(email, id);
    },
    /** The AI was paused or disconnected. */
    stopFor(email, conn) {
      const who = low(email);
      for (const k of kinds.values()) k.end(who, String(conn));
      told(who);
    },
    /** They signed out. */
    signedOut(email) {
      for (const k of kinds.values()) if (k.spec.signOut === 'ends') k.end(low(email));
    },
  };
}
