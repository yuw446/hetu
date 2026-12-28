// A few more AI runs, once a day's are used up. The desk then asks its owner, from the count in the top bar (desk/agents/usage.js): MORE_RUNS more,
// with what they would cost by the AIs that would do them. ai.js counts the runs and refuses them; here is what was allowed, and the price.
//
// - The question isn't kept anywhere: it's there while the runs are used up, once for all boards, so however many cards stop, it's one question.
// - A yes allows MORE_RUNS more for 24 hours, and runs nothing by itself. It's taken only while the runs are used up, so a second press adds nothing.
// - It may cost money, so the server wants a fresh check each time (check.js, 'runs'). No agent has a tool for it.
// - The price is what such runs cost lately, or for a picture its service's list price. Without either there is none: it isn't made up.
import { wayOf } from './usage.js';
import { isSpace } from '../people/profiles.js';

export const MORE_RUNS = 25;
const DAY = 24 * 3600_000,
  SAYS = 'runs in 24 hours';
/** What a card says that stopped for it. asks: whether its owner can allow more. email: whose card it is, as one in Work, whose runs are counted with Personal's and allowed there. */
export const usedUp = (n, asks, email = '') =>
  `That’s ${n} ${SAYS}, ${isSpace(email) ? 'as many as may run without asking you, counted with Personal. Allow more there, or try again later.' : asks ? 'as many as may run without asking you. Press the gold button in the bar to allow more.' : 'the most Hetu will do. Try again later.'}`;
export const AGAIN = 'It stopped when the AI runs were used up. There are more now, so run it again.';
/** A model's name, however the service that answered wrote it: anthropic/claude-opus-5.6 and claude-opus-5-6-20261101 are one. */
const plain = (m) =>
  String(m || '')
    .replace(/^.*\//, '')
    .replace(/^claude-/, '')
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')
    .replaceAll('.', '-')
    .toLowerCase();

/** usage: usage.js. who(email): as it's kept. */
export function makeMoreRuns({ db, usage, now = Date.now }) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_ai_more (email TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL)');
  const q = {
    given: db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM desk_ai_more WHERE email = ? AND at > ?'),
    give: db.prepare('INSERT INTO desk_ai_more (email, n, at) VALUES (?, ?, ?)'),
    old: db.prepare('DELETE FROM desk_ai_more WHERE at <= ?'),
    gave: db.prepare('SELECT SUM(n) AS n, at FROM desk_ai_more WHERE email = ? AND at > ? GROUP BY at ORDER BY at'),
    back: db.prepare('DELETE FROM desk_ai_more WHERE email = ? AND at = ?'),
    stopped: db.prepare(
      `SELECT card FROM desk_ai WHERE email = ? AND updated_at > ? AND problem LIKE 'That’s % ${SAYS}%'`,
    ),
    ran: db.prepare('SELECT DISTINCT card FROM desk_ai_runs WHERE email = ? AND at > ? AND counts > 0 AND by_loop = 0'),
    again: db.prepare(`UPDATE desk_ai SET problem = ? WHERE email = ? AND problem LIKE 'That’s % ${SAYS}%'`),
  };
  /** How many more than usual there are now. */
  const extra = (e) => q.given.get(e, now() - DAY).n;
  /** The yeses that make up extra(), each with when it ends, for the list of what's allowed (allowed.js), and taking one back. */
  const gave = (e) => q.gave.all(e, now() - DAY).map((r) => ({ ...r, until: r.at + DAY })),
    takeBack = (e, at) => void q.back.run(e, at);
  /** The cards that would use them: those that stopped for it, and those that ran in the last day. */
  const cards = (e) => new Set([...q.stopped.all(e, now() - DAY), ...q.ran.all(e, now() - DAY)].map((r) => r.card));
  /**
   * What MORE_RUNS would cost, for each AI by itself, as if it did them all. ais: [{ card, id, name, model, mind, about }]: mind is what wayOf()
   * needs to know of it, about what one costs by its service's own list, for pictures. Answers [{ name, model, way, each, all }]: way is
   * 'metered', 'plan', 'local' or '' for not known, each and all are dollars, or null without a price.
   */
  function quote(e, ais) {
    const rows = usage.metered(e).filter((r) => r.runs && !r.unpriced),
      kinds = Map.groupBy(ais, (a) => JSON.stringify([a.id, a.name, a.model]));
    return [...kinds.values()]
      .map((same) => {
        const { name, model, mind, about } = same[0],
          its = new Set(same.map((a) => a.card)),
          alike = rows.filter((r) => plain(r.model) === plain(model)),
          own = alike.filter((r) => its.has(r.card)),
          from = own.length ? own : alike;
        const runs = from.reduce((n, r) => n + r.runs, 0),
          each = mind.client ? null : runs ? from.reduce((n, r) => n + r.cost, 0) / runs : (about ?? null);
        const way = wayOf(mind, { cost: each });
        return {
          name,
          model,
          way,
          each: way === 'metered' ? each : null,
          all: way === 'metered' && each !== null ? each * MORE_RUNS : null,
        };
      })
      .sort((a, b) => (b.way === 'metered') - (a.way === 'metered') || (b.all ?? Infinity) - (a.all ?? Infinity));
  }
  /** Their yes. all: every profile of theirs, which it counts for. */
  function give(e, all = [e]) {
    q.old.run(now() - DAY);
    q.give.run(e, MORE_RUNS, now());
    for (const x of all) q.again.run(AGAIN, x);
  }
  return { extra, gave, takeBack, cards, quote, give };
}
