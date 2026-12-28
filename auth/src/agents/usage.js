// What the cards on a board spend: an AI's tokens, by the hour, card and model. ai.js notes each run of a Semantic card here,
// and keys.js each answer from the Claude API that a custom card asked for itself. The desk shows it on the cards and for the
// board, and a Usage card can set off other cards when it reaches a limit (ai.js).
//
// Only numbers are kept, never what was asked or answered, and only for a month or so.

import { ifMetered, tally, usesOf } from '../../desk/agents/prices.js';
export { priceOf, priced, tally, usesOf } from '../../desk/agents/prices.js';

const HOUR = 3600_000;
const KEEP = 35 * 24; // hours

/** What an answer sent on to a custom card used, whether it came whole or as a stream; none when it isn't Claude's. */
export function usesIn(type, body) {
  const text = String(body);
  if (/event-stream/i.test(type)) {
    const sum = tally();
    for (const line of text.split('\n'))
      if (line.startsWith('data:'))
        try {
          sum.note(JSON.parse(line.slice(5)));
        } catch {
          /* cut off */
        }
    return sum.uses();
  }
  if (!text.includes('"usage"')) return [];
  try {
    const m = JSON.parse(text);
    return usesOf(m?.model, m?.usage);
  } catch {
    return [];
  }
}

/** How an answer was paid for: 'metered' (an API key, by the token), 'plan' (a subscription's flat price), 'local' (a model on the person's own
 *  computer) or '' when Hetu can't tell. mind: who was asked, as in ai.js. use: one of usesOf()'s. */
export function wayOf(mind, use) {
  if (mind.client) return mind.plan ? 'plan' : mind.away ? '' : 'local'; // away: a model that some service runs, who knows on what terms
  return !mind.asks?.want.id || use.cost !== null || /^https:\/\/openrouter\.ai\//.test(mind.base) ? 'metered' : '';
}
/** What an AI used, each with how it was paid for, and for a plan about what it would have cost metered. */
export const paidBy = (mind, uses) =>
  uses.map((u) => {
    const way = wayOf(mind, u);
    return { ...u, way, ...(way === 'plan' ? { cost: 0, worth: ifMetered(mind.name, u) } : {}) };
  });

// in and out are all tokens. plan, local and unknown say how many of them weren't metered, so cost, which is money, has nothing of those.
// worth: about what the plan's would have cost. It's never added to cost.
const NONE = { in: 0, out: 0, cost: 0, runs: 0, failed: 0, unpriced: 0, plan: 0, local: 0, unknown: 0, worth: 0 };
const SPANS = { day: 24, week: 7 * 24, month: 30 * 24 }; // hours, this one included

export function makeUsage({ db, now = Date.now }) {
  // inside: spent by a chain card's own board, noted once more for the chain card, so the board it's on shows it too.
  // meter: spent by a chain that a Usage card set off, which no Usage card counts, or it could set itself off for ever.
  // way: how it was paid for, as in wayOf().
  const table = (name) => `CREATE TABLE IF NOT EXISTS ${name} (
      email TEXT NOT NULL, hour INTEGER NOT NULL, board TEXT NOT NULL, card TEXT NOT NULL, model TEXT NOT NULL, inside INTEGER NOT NULL, meter INTEGER NOT NULL,
      tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL, cost REAL NOT NULL, unpriced INTEGER NOT NULL, runs INTEGER NOT NULL, failed INTEGER NOT NULL,
      way TEXT NOT NULL DEFAULT '', worth REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (email, hour, board, card, model, inside, meter, way)) WITHOUT ROWID`;
  db.exec(table('desk_usage'));
  // From before it was kept: what had a cost was asked with a key. The rest could have been anything.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_usage') WHERE name = 'way'").get()) {
    const same = 'email, hour, board, card, model, inside, meter, tokens_in, tokens_out, cost, unpriced, runs, failed';
    db.exec(`BEGIN; DROP TABLE IF EXISTS desk_usage_new; ${table('desk_usage_new')};
      INSERT INTO desk_usage_new (${same}, way) SELECT ${same}, CASE WHEN cost > 0 THEN 'metered' ELSE '' END FROM desk_usage;
      DROP TABLE desk_usage; ALTER TABLE desk_usage_new RENAME TO desk_usage; COMMIT`);
  }
  const SUMS = [
    'SUM(tokens_in) AS tin, SUM(tokens_out) AS tout, SUM(cost) AS cost, SUM(runs) AS runs, SUM(failed) AS failed, SUM(worth) AS worth',
    "SUM(CASE WHEN way = 'metered' THEN unpriced ELSE 0 END) AS unpriced",
    ...[
      ['plan', 'plan'],
      ['local', 'local'],
      ['', 'unknown'],
    ].map(([way, name]) => `SUM(CASE WHEN way = '${way}' THEN tokens_in + tokens_out ELSE 0 END) AS "${name}"`),
  ].join(', ');
  const q = {
    add: db.prepare(`INSERT INTO desk_usage (email, hour, board, card, model, inside, meter, tokens_in, tokens_out, cost, unpriced, runs, failed, way, worth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET tokens_in = tokens_in + excluded.tokens_in, tokens_out = tokens_out + excluded.tokens_out, cost = cost + excluded.cost,
        unpriced = unpriced + excluded.unpriced, runs = runs + excluded.runs, failed = failed + excluded.failed, worth = worth + excluded.worth`),
    trim: db.prepare('DELETE FROM desk_usage WHERE email = ? AND hour < ?'),
    cards: db.prepare(`SELECT card, ${SUMS} FROM desk_usage WHERE email = ? AND hour > ? AND board = ? GROUP BY card`),
    metered: db.prepare(
      "SELECT card, model, SUM(cost) AS cost, SUM(runs) AS runs, SUM(unpriced) AS unpriced FROM desk_usage WHERE email = ? AND hour > ? AND inside = 0 AND way = 'metered' GROUP BY card, model",
    ),
    all: db.prepare(`SELECT ${SUMS} FROM desk_usage WHERE email = ? AND hour > ? AND inside = 0`),
    onBoard: db.prepare(`SELECT ${SUMS} FROM desk_usage WHERE email = ? AND hour > ? AND board = ? AND meter = 0`),
    anywhere: db.prepare(`SELECT ${SUMS} FROM desk_usage WHERE email = ? AND hour > ? AND inside = 0 AND meter = 0`),
  };
  const who = (email) => String(email).toLowerCase(),
    hour = () => Math.floor(now() / HOUR);
  const row = (r) => ({
    ...Object.fromEntries(Object.keys(NONE).map((k) => [k, r[k] || 0])),
    in: r.tin || 0,
    out: r.tout || 0,
  });
  const plus = (a, b) => Object.fromEntries(Object.keys(NONE).map((k) => [k, a[k] + b[k]]));

  /** Note what a card did. uses: from paidBy(). A run that asked more than one model is still one run. */
  function add(email, { board, card, uses = [], runs = 0, failed = 0, inside = false, meter = false }) {
    const e = who(email),
      at = hour();
    for (const [i, u] of (uses.length ? uses : [{ model: '', in: 0, out: 0, cost: 0 }]).entries()) {
      q.add.run(
        e,
        at,
        board,
        card,
        u.model,
        inside ? 1 : 0,
        meter ? 1 : 0,
        u.in,
        u.out,
        u.cost ?? 0,
        u.cost === null ? u.in + u.out : 0,
        i ? 0 : runs,
        i ? 0 : failed,
        u.way || '',
        u.worth || 0,
      );
    }
    q.trim.run(e, at - KEEP);
  }
  /** What a board spent, over a day, a week and a month: { total, cards: { id: { day, week, month } } }, and everything on every board (all). */
  function of(email, board) {
    const e = who(email),
      cards = {},
      total = {},
      all = {};
    for (const [span, hours] of Object.entries(SPANS)) {
      const since = hour() - hours;
      total[span] = NONE;
      all[span] = row(q.all.get(e, since));
      for (const r of q.cards.all(e, since, board)) {
        (cards[r.card] ||= { day: NONE, week: NONE, month: NONE })[span] = row(r);
        total[span] = plus(total[span], row(r));
      }
    }
    return { total, cards, all };
  }
  /** The last 24 hours for a Usage card: of one board, or of them all (null). */
  const lately = (email, board = null) =>
    row(board === null ? q.anywhere.get(who(email), hour() - 24) : q.onBoard.get(who(email), hour() - 24, board));

  /** What metered runs cost over 30 days, by card and model, once each: [{ card, model, cost, runs, unpriced }]. */
  const metered = (email) => q.metered.all(who(email), hour() - SPANS.month);

  return { add, of, lately, metered };
}
