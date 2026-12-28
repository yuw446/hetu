// New versions of custom cards that go in at once, where they'd otherwise wait for "Use the new version": the owner's setting (desk/custom/newer.js), what
// still waits with it on, what the open pages say of it, and Revert.
//
// - It's off until the owner turns it on, by a fresh check (routes/api/made.js). No tool of an agent's reads or sets it. Stopping everything turns it off.
// - A version goes in by the very function of the press (takeOffer, ../custom/made-drafts.js), so all that refuses a press refuses this too: code that's open in
//   the editor or has unsaved changes there, a sensitive card, real lamps, a stranger's code. It stays the agent's version, so opening it in a browser
//   that can't seal it, keys and sites ask by themselves as ever.
// - What a press looks at and this can't, waits all the same (whyNot).
// - Revert goes back by a new version, as undoing does (undoing.js), so nothing is lost by it either.
import { NO_TRAIL } from '../system/trail.js';
import { isEmpty } from './new-card.js';

const SHOWN = 10 * 60_000, // how long a page that comes back later is told
  MOST = 50,
  DAY = 86_400_000;
const PAGE = /^c-[0-9a-f]{16}$/; // a connection to the MCP, and not a Work chat of ours

/**
 * undoing: undoing.js, whose list and undo go along with these. made, jobs, story, trail: as in server.js. undone, knows(email, card): agent.js's undone and used.
 * held(email, conn): whether that AI read from a connected app lately. read(email, artifact): the cards that were read for its code.
 * offers: board-offers.js, or null: it hears when code is used that suggested changes to a board were waiting for.
 * boardAsks(email, conn, artifact): whether a board it's on is set so that this agent's changes wait (board-users.js).
 * copies(email, card): the copies of a Records card's rows (../cards/records.js). tests(): the tests that stay with cards (../custom/kept-tests.js), or null.
 */
export function makeNewVersions({
  db,
  undoing,
  made,
  jobs = null,
  story = null,
  undone = () => () => {},
  knows = () => {},
  offers = null,
  held = () => false,
  boardAsks = () => false,
  read = () => ({}),
  copies = () => ({ copies: [] }),
  tests = () => null,
  trail = NO_TRAIL,
  told = () => {},
  now = Date.now,
}) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_new_at_once (email TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const q = {
    get: db.prepare('SELECT at FROM desk_new_at_once WHERE email = ?'),
    on: db.prepare('INSERT OR IGNORE INTO desk_new_at_once (email, at) VALUES (?, ?)'),
    off: db.prepare('DELETE FROM desk_new_at_once WHERE email = ?'),
  };
  let went = () => {};
  const lower = (email) => String(email).toLowerCase(),
    lately = new Map(); // email → [{ id, version, from, at }]: for the notice only, so a restart may forget it

  /** Since when it's on, or 0. */
  const since = (email) => q.get.get(lower(email))?.at || 0;
  /** checked: the fresh check, for the trail. */
  function set(email, on, checked = {}) {
    const e = lower(email);
    if (on) trail.act({ do: 'new-versions', phase: 'on', who: e, ...checked }, 'grant');
    else if (since(e)) trail.tell({ do: 'new-versions', phase: 'off', who: e }, 'grant');
    if (on) q.on.run(e, now());
    else q.off.run(e);
    told(e);
    return { status: 200, on: !!since(e) };
  }

  /** A change was used, or saved in the editor: its Story has it, and the chat it was asked for in. */
  function used(email, id, from, version) {
    jobs?.used(email, id, from, version);
    const card = story?.used(email, id, from, version);
    if (card) knows(email, card);
    offers?.used(email, id); // what was suggested to go with it
  }

  /** Whether a copy of rows it can change was made for a new version within a day. Only the last few copies stay, so more versions, unseen, would push out the one from before the first. */
  const copied = (e, id) =>
    made
      .rowsFrom(e, id)
      .some(({ card }) =>
        copies(e, card).copies.some((c) => c.at > now() - DAY && c.why.startsWith('Before version ')),
      );
  /** Why a change waits for a press although the setting is on, for its agent, or ''. o: as in made.offered. */
  function whyNot(e, id, o, conn, wary) {
    const a = made.get(e, id),
      w = made.waitsOn(e, id);
    if (!a || !w) return 'it isn’t there any more';
    if (!o.whole) return 'Fran has to look at it in the editor';
    if (boardAsks(e, conn, id)) return 'changes to this board wait for Fran, as set behind its shield';
    if (a.version === 1 && isEmpty(a.code)) return 'it’s the first code of a new card';
    if (a.given || a.held) return 'this card’s code came from someone else';
    if (w.hosts.some((h) => !a.hosts.includes(h))) return 'it asks a new site';
    if (copied(e, id)) return 'it can change rows, and another new version could too in the last day';
    // What it could see, or what was read for it, could go out with what it asks.
    if (w.hosts.length && (o.reach || read(e, id).read?.length)) return 'it asks a site, and knows things of Fran’s';
    if (wary || (PAGE.test(conn) && held(e, conn))) return 'you read text from outside Hetu, or another board';
    return tests()?.keeps(e, id) || '';
  }
  /** What to look at before a change is used along with others by one press, for whoever has the card, or ''. Said also when it waits for another reason first (asks). o: as in made.offered. */
  function care(email, o) {
    const e = lower(email),
      a = made.get(e, o.id),
      w = made.waitsOn(e, o.id);
    if (!a || !w) return '';
    if (a.given || a.held) return 'This card’s code came from someone else.';
    if (offers?.asks?.wary(e, o.id) || (PAGE.test(w.conn) && held(e, w.conn)))
      return 'The AI read text from outside Hetu, or another board.';
    const began = offers?.asks?.began(o.offer);
    if (began) return `${began[0].toUpperCase()}${began.slice(1)}.`;
    return w.hosts.length && (o.reach || read(e, o.id).read?.length)
      ? 'It asks a site, and knows things of yours.'
      : '';
  }
  /** Why a change waits, for its owner: { off } while turning the setting on would have let it in, else { because }. o: as in made.offered. */
  function asks(email, o) {
    const e = lower(email);
    const began = offers?.asks?.began(o.offer);
    if (began) return { because: began };
    const why = whyNot(e, o.id, o, made.waitsOn(e, o.id)?.conn ?? '', !!offers?.asks?.wary(e, o.id));
    if (why)
      return {
        because: why
          .replace(/^you read/, 'the AI read')
          .replace('Fran has to', 'you have to')
          .replace('wait for Fran', 'wait for you')
          .replace('things of Fran’s', 'things of yours')
          .replace('always passes Fran', 'always waits for you'),
      };
    return since(e) ? null : { off: true };
  }
  /** Whether a change that waits would go in at once: one of several that go in as one (change-sets.js). */
  function letsIn(email, id, conn) {
    const e = lower(email),
      o = since(e) && made.offered(e).find((x) => x.id === id);
    return !!o && !whyNot(e, id, o, conn, false);
  }
  /** An agent's change waits: put it in at once, if it may. wary: whether its chat read text from outside. Answers { version }, { why } when it waits all the same, or null when the setting is off. */
  async function take(email, id, conn = '', wary = false) {
    const e = lower(email);
    if (!since(e)) return null;
    const o = made.offered(e).find((x) => x.id === id);
    if (!o) return null;
    const why = whyNot(e, id, o, conn, wary);
    if (why) return { why };
    const from = made.get(e, id).version,
      rows = made.rowsFrom(e, id).map((x) => x.title); // a copy of each is made first (takeOffer)
    let r;
    try {
      r = await trail.around(
        { do: 'code-allowed', who: e, conn, artifact: id, version: String(o.offer).slice(0, 16), auto: true },
        () => made.takeOffer(e, id, { offer: o.offer, reach: o.reach }),
        { kind: 'grant' },
      );
    } catch (err) {
      if (err.unwritten) return { why: 'Hetu couldn’t write it down' };
      throw err;
    }
    if (r.status !== 200) return { why: 'this card doesn’t take it without Fran' };
    used(e, id, [o.offer], r.version);
    lately.set(e, [...(lately.get(e) || []), { id, version: r.version, from, rows, at: now() }].slice(-MOST));
    went(e, id, r.version, conn);
    told(e);
    return { version: r.version };
  }
  /** The same for an agent on the MCP. r: what its artifact_update answered. a: its call. */
  async function taken(email, r, a, conn) {
    const got = await take(email, r.artifact, conn);
    if (!got) return r;
    if (!got.version)
      return { ...r, next: `${r.next} Fran lets new versions in at once, but not this one: ${got.why}.` };
    const { suggested: _, ...rest } = r;
    return {
      ...rest,
      version: got.version,
      next: `Fran lets new versions in at once, so it’s in use as version ${got.version}, and Fran can go back.${a.howto === undefined ? '' : ' The how-to wasn’t saved with it: send it by itself.'}`,
    };
  }

  /** For an open page: { on, done }, done being those that went in lately and are still in use: { id, version, from, rows: the names of the Records cards it can change }. */
  function state(email) {
    const e = lower(email),
      done = (lately.get(e) || []).filter((x) => x.at > now() - SHOWN);
    if (done.length) lately.set(e, done);
    else lately.delete(e);
    return {
      on: !!since(e),
      done: done
        .filter((x) => made.get(e, x.id)?.version === x.version)
        .map(({ id, version, from, rows }) => ({ id, version, from, ...(rows.length ? { rows } : {}) })),
    };
  }
  /** Their press on Revert: back to the version before (to), as long as the one they saw (version) is still in use. What the new one converted goes back too. */
  async function revert(email, id, { to, version } = {}) {
    const e = lower(email);
    if (!Number.isSafeInteger(to) || !Number.isSafeInteger(version) || to < 1 || to >= version)
      return { status: 400, error: 'Say which version.' };
    const after = made.cardsOf(e, id).map((x) => undone(e, x.card)),
      r = await made.backTo(e, id, to, version, { data: true });
    if (r.status !== 200) return r;
    story?.wentBack(e, id, to, r.version);
    for (const f of after) f();
    told(e);
    return r;
  }
  return {
    ...undoing,
    since,
    set,
    used,
    take,
    taken,
    letsIn,
    state,
    asks,
    care,
    revert,
    /** hears(email, artifact, version, conn): one went in without a press (security-check.js). */
    onWent(hears) {
      went = hears;
    },
    /** Everything was stopped (halt.js), so new versions wait again. */
    allOver: (email) => void set(email, false),
    stopFor: () => {},
  };
}
