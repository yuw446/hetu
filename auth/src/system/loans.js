// Lending: the owner lets a friend have pictures made on one of their own computers. A loan is for one person and one computer.
//
// - The friend agrees first, by their own press on the card. That yes is kept with the loan and the version of the words, and ends with it.
// - A loan is never edited: a change ends it and makes a new one, which asks for a new yes. It ends by itself after 30 days, when lending is switched
//   off at that computer, when the computer is removed, when the friend may not sign in any more, and when the owner stops everything.
// - The loan, the friend and their yes are looked at when a picture is asked for, as it's sent, and when it comes back.
// - What went wrong is a word from HOW, for the owner alone. The friend reads one of SAYS, and never a word that the computer sent.
// - No log here has a friend's words, name or pictures: a run is when, how long and how it ended (30 days). The trail has the loan's id.
import crypto from 'node:crypto';
import { NO_TRAIL, Unwritten } from './trail.js';
import { MOST_PICTURES } from './client-lent.js';

const DAY = 24 * 3600_000;
export const LASTS = 30 * DAY,
  MOST_WORDS = 4000,
  REFUSALS = 20, // presses in a day that brought no picture, and then that computer isn't asked any more
  MOST_A_DAY = 100;
const ROOM = 1024 ** 3, // bytes of pictures made for all friends in 30 days
  CALLED = 40;
/** The version of the words a friend agrees to (desk/cards/lent.js). It goes up when they change, and then everyone is asked again. */
export const WORDS = 1;
export const LOAN = /^ln-[0-9a-f]{16}$/;
const PC = /^pc-[0-9a-f]{8}$/,
  EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
/** How a run ended, as a computer may say it. Anything else it says is 'failed'. */
const HOW = ['busy', 'game', 'memory', 'needed', 'off', 'day', 'picture', 'stopped', 'failed'];
const name = (v) =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Z}\s]+/gu, ' ')
    .trim();

/** What a friend may read when there's no picture. by: "Fran’s computer". */
export const SAYS = {
  busy: (by) => `${by} isn’t free just now. Try again later.`,
  gone: (by) => `${by} isn’t lent to you any more. Choose another maker.`,
  agree: (by) => `Agree on the card first, then ${by} can make its pictures.`,
  used: (by) => `You’ve used today’s pictures from ${by}. Try again tomorrow.`,
  press: (by) => `${by} makes a picture only when you press Make on this card yourself.`,
  words: (by) => `${by} takes at most 4,000 characters. Plug in less.`,
  pictures: (by) => `${by} makes this from words only. Unplug the pictures.`,
};
/** Why a friend got no picture. Nothing about it cost them a run. */
export class NotLent extends Error {
  constructor(why, by) {
    super(SAYS[why](by));
    this.why = why;
    this.offline = true; // as for a computer that wasn't asked: it's free, and nothing tries again by itself
  }
}

/** What the owner's fresh check is for: this friend and this computer, and no other. */
export const checkFor = (to, computer) =>
  Buffer.from(`${computer} ${String(to).trim().toLowerCase()}`).toString('base64url');

/** isOwner, may(email): whether they may sign in now. by: the owner's name as friends know it. changed(email): their open pages hear of it. */
export function makeLoans({
  db,
  clients,
  isOwner,
  may,
  by = 'Fran',
  trail = NO_TRAIL,
  now = Date.now,
  changed = () => {},
  room = ROOM,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_loans (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, computer TEXT NOT NULL, email TEXT NOT NULL, called TEXT NOT NULL, model TEXT NOT NULL, term TEXT NOT NULL,
      most INTEGER NOT NULL, adds INTEGER NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL, ended INTEGER, why TEXT NOT NULL DEFAULT '', agreed INTEGER, words INTEGER);
    CREATE TABLE IF NOT EXISTS desk_loan_runs (id INTEGER PRIMARY KEY, loan TEXT NOT NULL, at INTEGER NOT NULL, ms INTEGER, how TEXT NOT NULL DEFAULT '', bytes INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS desk_loan_runs_by ON desk_loan_runs (loan, at)`);
  const q = {
    add: db.prepare(
      'INSERT INTO desk_loans (id, owner, computer, email, called, model, term, most, adds, at, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    get: db.prepare('SELECT * FROM desk_loans WHERE id = ?'),
    given: db.prepare('SELECT * FROM desk_loans WHERE owner = ? AND ended IS NULL ORDER BY at, id'),
    had: db.prepare('SELECT * FROM desk_loans WHERE email = ? AND ended IS NULL ORDER BY at, id'),
    end: db.prepare('UPDATE desk_loans SET ended = ?, why = ? WHERE id = ? AND ended IS NULL'),
    agree: db.prepare('UPDATE desk_loans SET agreed = ?, words = ? WHERE id = ? AND ended IS NULL'),
    begin: db.prepare('INSERT INTO desk_loan_runs (loan, at) VALUES (?, ?)'),
    over: db.prepare('UPDATE desk_loan_runs SET ms = ?, how = ?, bytes = ? WHERE id = ?'),
    runs: db.prepare('SELECT at, ms, how FROM desk_loan_runs WHERE loan = ? AND at > ? ORDER BY at DESC, id DESC'),
    bytes: db.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM desk_loan_runs WHERE at > ?'),
    // One that was going when Hetu stopped.
    cut: db.prepare("UPDATE desk_loan_runs SET how = 'stopped' WHERE how = ''"),
    sweep: db.prepare('DELETE FROM desk_loan_runs WHERE at < ?'),
    drop: db.prepare('DELETE FROM desk_loans WHERE ended < ?'),
  };
  q.cut.run();
  const who = (email) => String(email ?? '').toLowerCase(),
    going = new Map(), // loan → stop(), for the one picture of it that's being made
    mine = `${by}’s computer`;

  function end(l, why) {
    if (!q.end.run(now(), why, l.id).changes) return;
    going.get(l.id)?.();
    trail.tell({ do: 'loan-ended', who: l.owner, loan: l.id, computer: l.computer, why }, 'grant');
    changed(l.owner);
    changed(l.email);
  }
  /** Why a loan can't go on, or ''. A computer that's off keeps its last word on whether it lends. */
  function over(l) {
    if (l.until <= now()) return 'time';
    if (!isOwner(l.owner)) return 'owner';
    if (!may(l.email)) return 'person';
    const pc = clients.lending(l.owner).find((c) => c.computer === l.computer);
    if (!pc) return 'computer';
    return pc.offers.some((o) => o.id === l.model && o.term === l.term) ? '' : 'off';
  }
  const live = (all) =>
    all.filter((l) => {
      const why = over(l);
      if (why) end(l, why);
      return !why;
    });
  const one = (id) => live([LOAN.test(id) ? q.get.get(id) : null].filter((l) => l && !l.ended))[0] || null;
  const lately = (id) => q.runs.all(id, now() - DAY),
    made = (id) => lately(id).filter((r) => r.how === 'made').length,
    agreed = (l) => l.agreed !== null && l.words === WORDS;

  // ---------- for the owner ----------
  /** For Settings: { computers: those that could be lent, loans: [{ id, computer, on, called, email, model, most, adds, at, until, agreed, today, runs }] }. */
  function state(email) {
    const e = who(email),
      computers = clients.lending(e);
    return {
      computers,
      loans: live(q.given.all(e)).map((l) => ({
        id: l.id,
        computer: l.computer,
        on: computers.find((c) => c.computer === l.computer)?.name || '',
        called: l.called,
        email: l.email,
        model: l.model,
        most: l.most,
        adds: !!l.adds,
        at: l.at,
        until: l.until,
        agreed: agreed(l),
        today: made(l.id),
        runs: lately(l.id).slice(0, 20),
      })),
    };
  }
  /** Of these addresses, the ones it could be lent to. */
  const whom = (all) => [...new Set(all.map(who))].filter((e) => EMAIL.test(e) && !isOwner(e) && may(e)).sort();
  /** What a new loan would be, or why it can't: { to, computer, … } or { status, error }. Asked before the fresh check, so none is spent on nothing. */
  function wanted(email, b) {
    const e = who(email),
      to = who(b?.to).trim(),
      called = name(b?.called),
      no = (error, status = 400) => ({ status, error });
    if (!isOwner(e)) return no('Lending is for whoever this Hetu belongs to.', 403);
    if (!EMAIL.test(to) || to === e || isOwner(to)) return no('Choose who you lend it to.');
    if (!may(to)) return no('That person can’t sign in to Hetu. Invite them first.');
    if (!called || [...called].length > CALLED) return no(`What do you call them? At most ${CALLED} characters.`);
    if (!Number.isInteger(b.most) || b.most < 1 || b.most > MOST_A_DAY)
      return no(`Pictures a day is a whole number from 1 to ${MOST_A_DAY}.`);
    if (typeof b.adds !== 'boolean') return no('May they add pictures of their own, or not?');
    const pc = PC.test(b.computer) && clients.lending(e).find((c) => c.computer === b.computer),
      offer = pc && pc.offers.find((o) => o.id === b.model);
    if (!offer) return no('That computer doesn’t lend pictures now. Switch it on in the Hetu app there.', 409);
    return { to, called, most: b.most, adds: b.adds, computer: pc.computer, model: offer.id, term: offer.term };
  }
  /** Lend, after the fresh check. said: more for the trail's entry. One friend has one loan of a computer, so the one before ends. */
  function lend(email, b, said = {}) {
    const e = who(email),
      l = wanted(e, b);
    if (l.error) return l;
    const id = `ln-${crypto.randomBytes(8).toString('hex')}`,
      t = now();
    try {
      trail.act({ do: 'loan', who: e, loan: id, computer: l.computer, most: l.most, adds: l.adds, ...said }, 'grant');
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    for (const x of q.given.all(e)) if (x.email === l.to && x.computer === l.computer) end(x, 'changed');
    q.sweep.run(t - 30 * DAY);
    q.drop.run(t - 30 * DAY);
    q.add.run(id, e, l.computer, l.to, l.called, l.model, l.term, l.most, l.adds ? 1 : 0, t, t + LASTS);
    changed(e);
    changed(l.to);
    return { status: 200, id };
  }
  /** Take one back, or all of them. It never asks for anything. */
  function stop(email, id = '') {
    const all = q.given.all(who(email)).filter((l) => !id || l.id === id);
    if (id && !all.length) return { status: 404, error: 'That one has ended already.' };
    for (const l of all) end(l, 'taken-back');
    return { status: 200 };
  }
  /** End the picture that's being made for this loan, and keep the loan. */
  function stopPicture(email, id) {
    const l = q.get.get(String(id));
    if (!l || l.owner !== who(email) || !going.has(l.id)) return { status: 404, error: 'That one is already over.' };
    going.get(l.id)();
    return { status: 200 };
  }
  /** Everything stops, or this person is cut off: as whoever lends, and as whoever borrows. */
  const endAll = (email, why = 'stopped') => {
    for (const l of q.given.all(who(email))) end(l, why);
  };
  function forget(email) {
    endAll(email, 'person');
    for (const l of q.had.all(who(email))) end(l, 'person');
  }
  /** Something about a computer changed: loans that can't go on end now, not at their next use. */
  const look = (email) => void live(q.given.all(who(email)));

  // ---------- for the friend ----------
  /** What this person may borrow: [{ id, by, on, left, most, adds, agreed, joins }]. No name of a computer or a model. */
  const borrowed = (email) =>
    live(q.had.all(who(email))).map((l) => ({
      id: l.id,
      by: mine,
      left: Math.max(0, l.most - made(l.id)),
      most: l.most,
      adds: !!l.adds,
      agreed: agreed(l),
      joins: l.adds ? MOST_PICTURES : 1,
    }));
  /** The same for the live state (../agents/live.js), so that open pages hear when it changed. */
  const forLive = (email) => borrowed(email).map((l) => [l.id, l.agreed, l.left]);
  /** Their yes, from their own press on the desk. words: the version they read. */
  function agree(email, id, words) {
    const l = one(String(id));
    if (!l || l.email !== who(email)) return { status: 404, error: SAYS.gone(mine) };
    if (words !== WORDS) return { status: 409, error: 'The words changed. Reload the page and read them again.' };
    if (agreed(l)) return { status: 200 };
    try {
      trail.act({ do: 'loan-agreed', who: l.email, loan: l.id, words }, 'grant');
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    q.agree.run(now(), words, l.id);
    changed(l.owner);
    changed(l.email);
    return { status: 200 };
  }
  /** Whether this person may have a picture by this loan now: the loan, or it throws NotLent. */
  function open(email, id) {
    const l = one(String(id));
    if (!l || l.email !== who(email)) throw new NotLent('gone', mine);
    if (!agreed(l)) throw new NotLent('agree', mine);
    if (made(l.id) >= l.most) throw new NotLent('used', mine);
    return l;
  }
  /** Have a picture made for a friend. request: { words, frame, pictures }, all of it checked here. Answers { text: the picture in base64 }, or throws NotLent. */
  async function draw(email, id, { words, frame, pictures = [] }, { signal, onTook, big } = {}) {
    const l = open(email, id);
    if (typeof words !== 'string' || words.length > MOST_WORDS) throw new NotLent('words', mine);
    if (pictures.length > (l.adds ? MOST_PICTURES : 0)) throw new NotLent('pictures', mine);
    // Every press that brought none: else one friend could keep that computer busy, and use up what it makes for all of them.
    const refusals = lately(l.id).filter((r) => r.how !== 'made').length;
    if (going.has(l.id) || refusals >= REFUSALS || q.bytes.get(now() - 30 * DAY).n > room)
      throw new NotLent('busy', mine);
    const stopped = new AbortController(),
      start = now();
    try {
      trail.act({ do: 'lent-picture', who: l.email, loan: l.id, computer: l.computer, pictures: pictures.length });
    } catch (err) {
      if (err instanceof Unwritten) throw new NotLent('busy', mine);
      throw err;
    }
    const row = q.begin.run(l.id, start).lastInsertRowid;
    let how = 'failed',
      bytes = 0;
    going.set(l.id, () => stopped.abort());
    changed(l.owner);
    try {
      const r = await clients.lend(
        l.owner,
        l.computer,
        l.model,
        l.term,
        { loan: l.id, called: l.called, words, frame, pictures },
        { signal: signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal, onTook, big },
      );
      how = 'stopped';
      open(email, id); // it may have ended meanwhile
      if (stopped.signal.aborted) throw new NotLent('busy', mine);
      how = 'made';
      bytes = Buffer.byteLength(r.text, 'base64');
      return { text: r.text };
    } catch (err) {
      if (err instanceof NotLent) throw err;
      how =
        err.stopped || stopped.signal.aborted || signal?.aborted
          ? 'stopped'
          : err.message === 'away'
            ? 'off'
            : HOW.includes(err.message)
              ? err.message
              : 'failed';
      throw new NotLent(one(l.id) ? 'busy' : 'gone', mine);
    } finally {
      going.delete(l.id);
      q.over.run(now() - start, how, bytes, row);
      changed(l.owner);
    }
  }
  return {
    state,
    whom,
    wanted,
    lend,
    stop,
    stopPicture,
    endAll,
    stopFor: () => 0, // for halt.js: nothing here is one connection's
    allOver: (email) => endAll(email),
    forget,
    look,
    borrowed,
    forLive,
    agree,
    draw,
    by: mine,
  };
}
