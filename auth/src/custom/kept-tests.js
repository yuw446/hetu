// Tests that stay with a card: examples of what comes out when something goes in, run on each new version before it goes in (README, "Tests that stay with a card").
//
// - A test is data (kept-judge.js) and belongs to the artifact, so all its cards share it. It runs in an open desk that seals cards, out of sight, by the way of
//   artifact_test (tryout.js). The page says what came out, and what that means is decided here.
// - An agent's new code for a card with tests waits as a suggestion (made-drafts.js). Once it passed them it goes in by the very function of Fran's press, if the tests were all
//   it waited for. A pass is good for nothing else: held code stays held, and sites, keys and rows ask as before.
// - What it's measured by are the tests from before it came. An agent may add one that passes on the version in use. Changing one or taking it away is Fran's.
// - A result counts for that very code, those sockets and sites and those tests (keyOf). Anything else means it hasn't been tested.
// - A test of a card that's closed to agents is private, for good, also when the card is closed later. No agent hears its name, its values, how it went or that it's there: new code then
//   just waits for Fran, which is said before anything runs, so that the time it takes tells nothing either.
// - Tests go into no pack, board file, link or website.
import crypto from 'node:crypto';
import { heavy } from '../../desk/custom/heavy.js';
import { wentWrong } from '../../desk/custom/kept-words.js';
import { NO_TRAIL } from '../system/trail.js';
import { withoutKeys } from '../agents/xray.js';
import { keptForAgents } from './kept-agents.js';
import { keptOnDesk } from './kept-desk.js';
import { NOT_KEPT, brokeIn, docOf, judge, record } from './kept-judge.js';
import { PINS } from './kept-pin.js';
import { No } from './tryout-steps.js';

export const LIMITS = {
  tests: 12,
  tries: 2, // for each version, when the desk went away in the middle
  runs: 60, // a day, that agents can cause
  hold: 30_000, // ms an agent waits for how it went
  look: 2500, // ms between two looks for something to run
};
const DAY = 86_400_000;

/**
 * made, tryouts, trail: as in server.js. undoing: new-versions.js, which hears of new code in use and takes on a suggestion that passed.
 * still(email, conn): whether that agent may still work here. locked(email, artifact): why nobody may change it now, as { error }, or null.
 */
export function makeKeptTests({
  db,
  made,
  tryouts,
  undoing = null,
  trail = NO_TRAIL,
  still = () => true,
  locked = () => null,
  told = () => {},
  now = Date.now,
  limits = {},
}) {
  const L = { ...LIMITS, ...limits };
  // since: the version it was first right about. was: what it was before each change. ask: what an agent wants it to be, until Fran answers.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_made_tests (email TEXT NOT NULL, id TEXT NOT NULL, test TEXT NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL, by TEXT NOT NULL, since INTEGER NOT NULL,
      private INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, was TEXT NOT NULL DEFAULT '[]', ask TEXT, PRIMARY KEY (email, id, test));
    CREATE TABLE IF NOT EXISTS desk_made_tested (email TEXT NOT NULL, id TEXT NOT NULL, what TEXT NOT NULL, key TEXT NOT NULL, state TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
      doc TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL, PRIMARY KEY (email, id, what))`);
  const q = {
    all: db.prepare('SELECT * FROM desk_made_tests WHERE email = ? AND id = ? ORDER BY at, rowid'),
    ids: db.prepare('SELECT id, COUNT(*) AS n FROM desk_made_tests WHERE email = ? GROUP BY id'),
    any: db.prepare('SELECT 1 FROM desk_made_tests WHERE email = ? AND id = ? LIMIT 1'),
    add: db.prepare(
      'INSERT INTO desk_made_tests (email, id, test, name, doc, by, since, private, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    set: db.prepare(
      'UPDATE desk_made_tests SET name = ?, doc = ?, by = ?, since = ?, was = ?, ask = NULL WHERE email = ? AND id = ? AND test = ?',
    ),
    ask: db.prepare('UPDATE desk_made_tests SET ask = ? WHERE email = ? AND id = ? AND test = ?'),
    close: db.prepare('UPDATE desk_made_tests SET private = 1, ask = NULL WHERE email = ? AND id = ? AND private = 0'),
    drop: db.prepare('DELETE FROM desk_made_tests WHERE email = ? AND id = ? AND test = ?'),
    dropAll: db.prepare('DELETE FROM desk_made_tests WHERE email = ? AND id = ?'),
    went: db.prepare('SELECT * FROM desk_made_tested WHERE email = ? AND id = ? AND what = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_made_tested (email, id, what, key, state, tries, doc, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    move: db.prepare(
      "UPDATE OR REPLACE desk_made_tested SET what = 'now' WHERE email = ? AND id = ? AND what = 'offer'",
    ),
    forget: db.prepare('DELETE FROM desk_made_tested WHERE email = ? AND id = ? AND what = ?'),
    forgetAll: db.prepare('DELETE FROM desk_made_tested WHERE email = ? AND id = ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    running = new Map(), // "email id what" → { key, does: the promise }
    looked = new Map(), // email → when
    caused = new Map(); // email → when each run was that an agent caused

  const shut = (e, id) => made.cardsOf(e, id).some((c) => made.isShut(e, c.card));
  /** The tests of an artifact. Once one of its cards is closed to agents they're private, whatever is opened later. */
  function testsOf(e, id) {
    if (!q.any.get(e, id)) return [];
    if (shut(e, id)) q.close.run(e, id);
    return q.all
      .all(e, id)
      .map((r) => ({ ...r, doc: JSON.parse(r.doc), was: JSON.parse(r.was), ask: r.ask && JSON.parse(r.ask) }));
  }
  const keyOf = (v, tests) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([v.code, v.ports, v.hosts, tests.map((t) => [t.test, t.name, t.doc])]))
      .digest('hex')
      .slice(0, 32);
  /** What's to be tested: the version in use, or the change that waits. */
  const versionOf = (e, id, what) => (what === 'now' ? made.get(e, id) : made.waitsOn(e, id));
  /** How it went, if that was with these very tests and this very code: { state, … }. state: passed, failed, away (try again), cant. */
  function wentOf(e, id, what, tests = testsOf(e, id)) {
    const v = versionOf(e, id, what),
      key = v && keyOf(v, tests),
      is = (r) => (r?.key === key ? r : null);
    let r = v && is(q.went.get(e, id, what));
    if (v && !r && what === 'now' && is(q.went.get(e, id, 'offer')) && !made.waitsOn(e, id)) {
      q.move.run(e, id); // it was used, by whoever
      r = q.went.get(e, id, what);
    }
    return r ? { state: r.state, tries: r.tries, ...JSON.parse(r.doc) } : null;
  }
  const clean = (s) => withoutKeys(s).slice(0, 300);

  // ---------- running them ----------
  /** Run these tests on this code: { state, failed, unsteady }, or { state } when they didn't all run. */
  async function trial(e, id, v, tests, yes) {
    const what = { artifact: id, code: v.code, inlets: v.ports.in, outlets: v.ports.out, hosts: v.hosts },
      failed = new Map(),
      unsteady = [];
    // A socket that's gone is a test that failed, and there's nothing to run.
    let left = tests.filter((t) => {
      const no = judge(t.doc, null, v.ports);
      if (no.error.startsWith('The socket')) failed.set(t.test, no);
      return !failed.has(t.test);
    });
    // One that fails gets a second go: a computer that's busy can be late with something.
    for (const second of [false, true]) {
      if (!left.length) break;
      const r = await tryouts.series(
        e,
        what,
        left.map((t) => ({ pin: PINS[0], ...t.doc })),
        yes,
      );
      if (r.state !== 'done' && r.state !== 'silent') return { state: r.state };
      const off = left.filter((t, i) => {
        const no = judge(t.doc, r.results[i] ?? null, v.ports);
        if (no) failed.set(t.test, no);
        else if (second) {
          failed.delete(t.test);
          unsteady.push(t.name);
        }
        return no;
      });
      if (r.state === 'silent') break; // its code may have stopped the page, so it isn't run once more
      left = off;
    }
    return {
      state: failed.size ? 'failed' : 'passed',
      failed: tests
        .filter((t) => failed.has(t.test))
        .map((t) => {
          const f = { name: t.name, ...failed.get(t.test) };
          return { test: t.test, name: t.name, say: clean(wentWrong(f)), private: !!t.private };
        }),
      unsteady,
    };
  }
  /** Test what's there now or the change that waits, once at a time. yes: Fran pressed for this very code. Answers how it went, as wentOf. */
  function run(e, id, what, yes = false) {
    const key = `${e} ${id} ${what}`,
      tests = testsOf(e, id),
      v = versionOf(e, id, what);
    if (!v || !tests.length) return Promise.resolve(null);
    const is = keyOf(v, tests),
      had = running.get(key);
    if (had) return had.is === is ? had.does : had.does.then(() => run(e, id, what, yes));
    const tries = (wentOf(e, id, what, tests)?.tries || 0) + 1;
    const does = (async () => {
      let r;
      try {
        r = await trial(e, id, v, tests, yes);
      } catch (err) {
        if (!(err instanceof No)) throw err;
        r = { state: 'cant', why: clean(err.message) };
      }
      const { state, ...doc } = r,
        // Nobody was there, or something else was being tested: that's no try of this code.
        idle = ['away', 'busy', 'not-taken'].includes(state);
      const still_ = versionOf(e, id, what),
        fresh = testsOf(e, id);
      if (!still_ || keyOf(still_, fresh) !== is) return null; // it changed meanwhile, so this says nothing any more
      if (idle) return { state: 'away' };
      const ends = ['passed', 'failed', 'cant'].includes(state) ? state : 'away';
      q.put.run(e, id, what, is, ends, tries, JSON.stringify({ ...doc, of: tests.length }), now());
      if (what === 'offer' && ends === 'passed') await goesIn(e, id, v, is);
      return { state: ends, tries, ...doc, of: tests.length };
    })().finally(() => {
      running.delete(key);
      told(e);
    });
    running.set(key, { is, does });
    does.catch((err) => console.error('kept tests', String(err?.message || err)));
    told(e);
    return does;
  }
  /** It passed. If the tests were all it waited for, it's in use from now on. Everything a press asks is asked again. */
  async function goesIn(e, id, v, is) {
    const w = made.waitsOn(e, id),
      o = made.offered(e).find((x) => x.id === id),
      tests = testsOf(e, id);
    if (!w || w.id !== v.id || w.only !== 'tests' || !o?.whole || o.reach || !made.plain(e, id)) return;
    if (tests.some((t) => t.private) || keyOf(w, tests) !== is || !still(e, w.conn)) return;
    let r;
    try {
      r = await trail.around(
        { do: 'code-allowed', who: e, conn: w.conn, artifact: id, version: w.id.slice(0, 16), auto: true },
        () => made.takeOffer(e, id, { offer: w.id, reach: '' }),
        { kind: 'grant' },
      );
    } catch (err) {
      if (err.unwritten) return; // it waits for a press, then
      throw err;
    }
    if (r.status !== 200) return;
    q.move.run(e, id);
    undoing?.used(e, id, [w.id], r.version);
  }
  /** Whether an agent may cause one more run today. */
  function mayCause(e) {
    const all = (caused.get(e) || []).filter((t) => t > now() - DAY);
    caused.set(e, all);
    if (all.length >= L.runs) return false;
    all.push(now());
    return true;
  }
  /** A page that seals cards looked for changes: run what hasn't been, one artifact at a time. */
  function look(email) {
    const e = lower(email);
    if (now() - (looked.get(e) ?? -Infinity) < L.look || [...running.keys()].some((k) => k.startsWith(`${e} `))) return;
    looked.set(e, now());
    for (const { id } of q.ids.all(e))
      for (const what of ['offer', 'now']) {
        const v = versionOf(e, id, what);
        if (!v) {
          wentOf(e, id, 'now');
          if (what === 'offer') q.forget.run(e, id, what); // it was used or left, and what its values were goes too
          continue;
        }
        if (heavy(v.code) || made.get(e, id).held) continue; // the first only by a press, the second never
        const went = wentOf(e, id, what);
        if (went && (went.state !== 'away' || went.tries >= L.tries)) continue;
        if (what === 'offer' && !mayCause(e)) continue;
        return void run(e, id, what);
      }
  }

  // ---------- keeping one ----------
  function roomFor(e, id, had) {
    if (!had && testsOf(e, id).length >= L.tests) throw new No(`A card keeps ${L.tests} tests at most.`);
  }
  /** Do these steps twice on the card as it is, and see what stays the same: { state: 'done', doc } or { state }. A No when the card had a problem. */
  async function tried(e, id, v, { steps = [], saved, replies }, { shows, each = true, yes = false } = {}) {
    const doc = docOf({ steps, saved, replies, expect: shows === undefined ? [] : [{ shows }] }, v.ports);
    if (withoutKeys(JSON.stringify(doc)) !== JSON.stringify(doc))
      throw new No(`${NOT_KEPT}It holds what looks like a key or a secret address, and those aren’t kept in a test.`);
    const r = await tryouts.series(
      e,
      { artifact: id },
      PINS.map((pin) => ({ pin, ...doc })),
      yes,
    );
    if (r.state !== 'done') return { state: r.state };
    const [x, y] = r.results,
      broke = brokeIn(x) || brokeIn(y);
    if (broke) throw new No(`${NOT_KEPT}The card had a problem: ${clean(broke)}`);
    const off = judge(doc, x, v.ports) || judge(doc, y, v.ports);
    if (off) throw new No(`${NOT_KEPT}The card doesn’t show ${off.want}.`);
    const full = docOf({ ...doc, expect: [...record(v.ports, x, y, { each }), ...doc.expect] }, v.ports);
    if (withoutKeys(JSON.stringify(full)) !== JSON.stringify(full))
      throw new No(`${NOT_KEPT}The card gave out what looks like a key or a secret address.`);
    return { state: 'done', doc: full, text: String(x.text ?? '').slice(0, 300), results: [x, y] };
  }
  /** passes: it was just seen to pass on the version in use. */
  function add(e, id, name, doc, by, since, private_, passes = true) {
    const before = testsOf(e, id),
      all = passes && (!before.length || wentOf(e, id, 'now', before)?.state === 'passed');
    const test = `t-${crypto.randomBytes(5).toString('hex')}`;
    q.add.run(e, id, test, name, JSON.stringify(doc), by, since, private_ ? 1 : 0, now());
    const tests = testsOf(e, id);
    if (all)
      q.put.run(
        e,
        id,
        'now',
        keyOf(made.get(e, id), tests),
        'passed',
        1,
        JSON.stringify({ failed: [], unsteady: [], of: tests.length }),
        now(),
      );
    told(e);
    return tests.find((t) => t.test === test);
  }
  function change(e, t, name, doc, by, since) {
    const was = [...t.was, { name: t.name, doc: t.doc, by: t.by, at: now() }].slice(-5);
    q.set.run(name, JSON.stringify(doc), by, since, JSON.stringify(was), e, t.id, t.test);
    told(e);
  }

  const within = (does, ms) =>
    Promise.race([does, new Promise((go) => setTimeout(go, ms, { state: 'running' }).unref?.())]);

  const core = {
      ...{ made, tryouts, undoing, locked, told, now, L, q, lower, shut, running },
      ...{ testsOf, versionOf, wentOf, clean, run, mayCause, within, roomFor, tried, add, change },
    },
    agents = keptForAgents(core),
    page = keptOnDesk(core);

  return {
    ...agents,
    ...page,
    look,
    /** An artifact was deleted. */
    gone(e, id) {
      q.dropAll.run(e, id);
      q.forgetAll.run(e, id);
    },
  };
}
