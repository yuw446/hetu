// Who vouches for whom. A vouch says "I know this person and would let them in here". It's one way, it opens nothing for anyone, and no agent's
// tool reaches it (routes/api/vouches.js, for the pages of Settings and the Invite tree card alone).
//
// - It's asked first, by address. Whoever asks gets the same answer whether or not that address is here, may sign in or said no before.
// - A question waits 14 days. A no isn't told: the question looks unanswered until then. For 90 days the same person's questions don't arrive.
// - Either of the two ends a vouch at once, and nothing of it stays. So names are never put in the trail, which can't forget them.
// - Being cut off ends all vouches from and for someone (sharing.js). A question for them stays with whoever asked, so it doesn't tell.
// - An owner sees those that stand, and nothing of questions and noes. An owner doesn't vouch.
import { EMAIL } from './email-shape.js';

const DAY = 24 * 3600_000;
export const MOST = 5, // for each person, questions that wait included
  WAITS = 14 * DAY,
  QUIET = 90 * DAY,
  A_DAY = 10; // questions one person may ask in a day
const PLAIN = /^[\x21-\x7e]+$/; // so that no letter only looks like another

/** isOwner(email). now: the clock. */
export function makeVouches({ db, isOwner, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS vouches (who TEXT NOT NULL, whom TEXT NOT NULL, asked INTEGER NOT NULL, since INTEGER, PRIMARY KEY (who, whom));
    CREATE INDEX IF NOT EXISTS vouches_whom ON vouches(whom);
    CREATE TABLE IF NOT EXISTS vouch_noes (who TEXT NOT NULL, whom TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, whom));`);
  const q = {
    old: db.prepare('DELETE FROM vouches WHERE since IS NULL AND asked <= ?'),
    oldNo: db.prepare('DELETE FROM vouch_noes WHERE at <= ?'),
    one: db.prepare('SELECT * FROM vouches WHERE who = ? AND whom = ?'),
    from: db.prepare('SELECT whom AS email, asked, since FROM vouches WHERE who = ? ORDER BY asked, whom'),
    stand: db.prepare(
      'SELECT who AS email, since FROM vouches WHERE whom = ? AND since IS NOT NULL ORDER BY since, who',
    ),
    asks: db.prepare(
      `SELECT v.who AS email FROM vouches v WHERE v.whom = ? AND v.since IS NULL
        AND NOT EXISTS (SELECT 1 FROM vouch_noes n WHERE n.who = v.who AND n.whom = v.whom) ORDER BY v.asked, v.who`,
    ),
    all: db.prepare('SELECT who AS "from", whom AS "to" FROM vouches WHERE since IS NOT NULL ORDER BY since, who'),
    add: db.prepare('INSERT INTO vouches (who, whom, asked) VALUES (?, ?, ?)'),
    yes: db.prepare('UPDATE vouches SET since = ? WHERE who = ? AND whom = ?'),
    no: db.prepare('INSERT OR REPLACE INTO vouch_noes (who, whom, at) VALUES (?, ?, ?)'),
    drop: db.prepare('DELETE FROM vouches WHERE who = ? AND whom = ?'),
    dropFrom: db.prepare('DELETE FROM vouches WHERE who = ?'),
    dropFor: db.prepare('DELETE FROM vouches WHERE whom = ? AND since IS NOT NULL'),
  };
  const asked = new Map(); // email → when they asked in the last day. In memory: a restart forgets it
  const low = (email) =>
    String(email ?? '')
      .trim()
      .toLowerCase();
  const tidy = () => {
    q.old.run(now() - WAITS);
    q.oldNo.run(now() - QUIET);
  };

  /** Who asks this person now. here(email): whether someone may still sign in. */
  function asks(email, here = () => true) {
    tidy();
    return q.asks.all(low(email)).filter((r) => here(r.email));
  }
  /** What one person sees: whom they vouch for, who'd like to vouch for them, and who does. */
  const mine = (email, here) => ({
    most: MOST,
    asks: asks(email, here).map((r) => ({ email: r.email })),
    from: q.from
      .all(low(email))
      .map((r) => (r.since ? { email: r.email, since: r.since } : { email: r.email, waits: true })),
    for: q.stand.all(low(email)).map((r) => ({ email: r.email, since: r.since })),
  });
  const no = (status, error) => ({ status, error });

  function ask(me, typed) {
    tidy();
    const who = low(me),
      whom = low(typed);
    if (!EMAIL.test(whom) || !PLAIN.test(whom)) return no(400, 'That doesn’t look like an email address.');
    if (whom === who) return no(400, 'That’s your own address.');
    const had = q.one.get(who, whom);
    if (had) return no(409, had.since ? 'You vouch for them already.' : 'You asked them already.');
    if (q.from.all(who).length >= MOST) return no(409, `You can vouch for ${MOST} people. End one first.`);
    const day = (asked.get(who) || []).filter((at) => at > now() - DAY);
    if (day.length >= A_DAY) return no(429, 'That’s enough questions for today. Try again tomorrow.');
    asked.set(who, [...day, now()]);
    q.add.run(who, whom, now());
    return { status: 200 };
  }
  /** Yes or no to someone who asks. */
  function answer(me, from, yes, here) {
    const whom = low(me),
      who = low(from);
    if (!asks(whom, here).some((r) => r.email === who)) return no(404, 'That question isn’t there any more.');
    if (yes) q.yes.run(now(), who, whom);
    else q.no.run(who, whom, now());
    return { status: 200 };
  }
  /** Ends one's own vouch for someone, or takes the question back. One that's gone already is ended too. */
  function end(me, whom) {
    q.drop.run(low(me), low(whom));
    return { status: 200 };
  }
  /** Ends someone's vouch for oneself. Never a question: its answer is a no. */
  function endFor(me, who) {
    if (q.one.get(low(who), low(me))?.since) q.drop.run(low(who), low(me));
    return { status: 200 };
  }
  /** For an owner: those that stand, between people who may still sign in. */
  const standing = (here = () => true) =>
    q.all
      .all()
      .filter((v) => [v.from, v.to].every((e) => EMAIL.test(e) && !isOwner(e)) && here(v.from) && here(v.to))
      .map(({ from, to }) => ({ from, to }));
  /** They were cut off. The noes they gave and got stay their 90 days, for when they're let back in. */
  function forget(email) {
    q.dropFrom.run(low(email));
    q.dropFor.run(low(email));
  }
  return { asks, mine, ask, answer, end, endFor, standing, forget };
}
