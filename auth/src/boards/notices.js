// What cards on a board said was wrong or not as before, and what became of it: a few figures for each, kept beside the board so that putting many away at once
// loses nothing. The open page says what it shows (desk/boards/notice-log.js); the list behind "things to fix" has it under History (desk/boards/wrong.js).
//
// - Ids, figures and words from fixed lists, and nothing else: no name, no content, no error's words. Those can quote what someone typed (desk/custom/broken.js).
// - The same notice again (same card, kind, version and figures) is the same line, so a page that opens again, or another device, adds none.
// - It's a table of its own: no change of the board, so no version, no undo, and nothing in a board file, a copy or a public page. No agent's tool reads it.
import { FIXES } from '../../desk/agents/why.js';
import { WHATS } from '../../desk/custom/broken.js';

const DAY = 24 * 3600_000;
export const LIMITS = { board: 200, person: 2000, once: 100, kept: 90 * DAY };
const CARD = /^[\w-]{1,64}$/,
  DONE = { code: 'away', run: 'away', data: 'fine' }; // how they settle each kind
const num = (v, most) => (Number.isFinite(v) ? Math.min(most, Math.max(0, Math.round(v))) : 0);

/** What a page says of one notice, cleaned: { key, card, doc, done }, or null when it's none. on: the ids of the cards on the board. */
export function noticeOf(x, on) {
  if (!x || typeof x !== 'object' || typeof x.card !== 'string' || !CARD.test(x.card) || !on.has(x.card)) return null;
  if (typeof x.kind !== 'string' || !Object.hasOwn(DONE, x.kind)) return null;
  const its = {
    code: () => ({
      what: WHATS.includes(x.what) ? x.what : 'error',
      line: num(x.line, 999_999),
      version: num(x.version, 1e6),
    }),
    run: () => ({
      fix: typeof x.fix === 'string' && Object.hasOwn(FIXES, x.fix) ? x.fix : '',
      since: num(x.since, 1e14),
    }),
    data: () => ({
      from: typeof x.from === 'string' && CARD.test(x.from) ? x.from : '',
      version: num(x.version, 1e6),
      gone: num(x.gone, 1000),
      more: num(x.more, 1000),
      kinds: num(x.kinds, 1000),
    }),
  }[x.kind]();
  const doc = { kind: x.kind, ...its };
  return { key: `${x.card} ${Object.values(doc).join(' ')}`, card: x.card, doc, done: x.done === DONE[x.kind] };
}

export function makeNotices({ db, desk, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_notices (email TEXT NOT NULL, board TEXT NOT NULL, key TEXT NOT NULL, card TEXT NOT NULL, first INTEGER NOT NULL,
    last INTEGER NOT NULL, done INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (email, board, key)) WITHOUT ROWID`);
  const q = {
    put: db.prepare(`INSERT INTO desk_notices (email, board, key, card, first, last, done, doc) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7)
      ON CONFLICT DO UPDATE SET last = excluded.last, done = CASE WHEN done > 0 THEN done ELSE excluded.done END`),
    of: db.prepare('SELECT * FROM desk_notices WHERE email = ? AND board = ? AND last > ? ORDER BY last DESC, key'),
    boards: db.prepare('SELECT DISTINCT email, board FROM desk_notices'),
    fewer: db.prepare(
      'DELETE FROM desk_notices WHERE email = ?1 AND board = ?2 AND key NOT IN (SELECT key FROM desk_notices WHERE email = ?1 AND board = ?2 ORDER BY last DESC, key LIMIT ?3)',
    ),
    least: db.prepare(
      'DELETE FROM desk_notices WHERE email = ?1 AND (board, key) NOT IN (SELECT board, key FROM desk_notices WHERE email = ?1 ORDER BY last DESC, board, key LIMIT ?2)',
    ),
    old: db.prepare('DELETE FROM desk_notices WHERE last <= ?'),
    settled: db.prepare('SELECT MAX(done) AS at FROM desk_notices WHERE email = ?'),
    drop: db.prepare('DELETE FROM desk_notices WHERE email = ? AND board = ?'),
  };
  const lately = new Map(); // email → when they last settled one
  const who = (email) => String(email).toLowerCase(),
    boardOf = (e, id) => desk.look(e).find((b) => b.id === id),
    none = { status: 404, error: 'There’s no board by that id.' };

  /** The page shows these, or they settled them: [{ card, kind, …, done }]. done: 'fine' or 'away'. */
  function say(email, id, all) {
    const e = who(email),
      b = boardOf(e, id);
    if (!b) return none;
    const on = new Set(b.layout.panes.map((p) => p.id)),
      lines = (Array.isArray(all) ? all.slice(0, LIMITS.once) : []).map((x) => noticeOf(x, on)).filter(Boolean),
      at = now();
    for (const l of lines) q.put.run(e, id, l.key, l.card, at, l.done ? at : 0, JSON.stringify(l.doc));
    if (lines.some((l) => l.done)) lately.set(e, at);
    if (lines.length) {
      q.old.run(at - LIMITS.kept);
      q.fewer.run(e, id, LIMITS.board);
      q.least.run(e, LIMITS.person);
    }
    return { status: 200, kept: lines.length };
  }
  /** The lines of a board, newest first, for its owner's page, or null when it isn't theirs. done: when they settled it, or 0. */
  const list = (email, id) =>
    boardOf(who(email), id)
      ? q.of
          .all(who(email), id, now() - LIMITS.kept)
          .map((r) => ({ card: r.card, first: r.first, last: r.last, done: r.done, ...JSON.parse(r.doc) }))
      : null;
  /** When this person last settled one, on any device, or 0. An open page asks every few seconds, so it's kept at hand. */
  function settled(email) {
    const e = who(email);
    if (!lately.has(e)) lately.set(e, q.settled.get(e).at || 0);
    return lately.get(e);
  }
  /** Take out what's too old, and the lines of boards that are gone for good. A closed board keeps its own. */
  function tidyAll() {
    q.old.run(now() - LIMITS.kept);
    for (const { email, board } of q.boards.all())
      if (!desk.stamps(email).some((b) => b.id === board) && !desk.away.get(email, board)) q.drop.run(email, board);
  }
  return { say, list, settled, tidyAll };
}
