// What a person's own computer tells them when they aren't looking at Hetu: that something waits for their yes, that a long run is over, or that a message got
// its answer. The Hetu app shows it (../../client/CONTRACT.md, "News"), and only the kinds switched on at that computer are ever sent there.
//
// - It carries a kind and a card, never a text: no question, prompt, answer or error. The name is one that was given, never a title that a card has from its
//   words. A card that no AI may read, and one from someone else, go without it: a stranger's words would stand in a notification of Hetu's.
// - It's for when nobody looks: what a page of Hetu in view shows by itself isn't said again.
// - Nobody can keep it ringing: while something waits that was told, what comes after it is told once in ten minutes at most, together.
// - A computer gets what is its own person's space: the Work profile's own things go nowhere.
import { plain } from './live.js';
import { unread } from '../boards/unread.js';

export const LOOK = 5000; // how often to look for what waits
const SEEN = 10_000, // a page in view asks every four seconds what changed
  SETTLED = 4000, // what waits is told once it has waited this long: many are answered at once
  KEPT = 60_000, // how long it's known which board was open
  APART = 10 * 60_000,
  LONG = 60_000; // a chain that took less is one they were waiting for
const UNDER = { failed: 'done', over: 'yes' }; // the switch a kind goes by
const lower = (email) => String(email).toLowerCase();

/** The name a card was given: theirs, a custom card's, a stack's or, for a file, the file's. '' for the rest, whose titles are made from what's in them. */
const given = (p, file) => {
  const title = file || p.app === 'made' || p.app === 'folder' ? p.title : '';
  return plain(p.name || (/^Chain: /.test(title || '') ? 'Chain' : title) || '', 60);
};

/** waiting(email): what waits for their yes: [{ id or conn, card }]. held(email): the cards in chains that do: [{ id, card, board }].
 *  foreign(email, { p, b }): whether a card came from someone else. halted(email): whether they stopped everything. */
export function makePings({
  db,
  desk,
  clients,
  waiting = () => [],
  held = () => [],
  foreign = () => false,
  halted = () => 0,
  now = Date.now,
}) {
  // What was told and still waits, so that a restart doesn't tell it again.
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_pinged (email TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (email, what))',
  );
  const q = {
    told: db.prepare('SELECT what FROM desk_pinged WHERE email = ?'),
    add: db.prepare('INSERT OR IGNORE INTO desk_pinged (email, what) VALUES (?, ?)'),
    drop: db.prepare('DELETE FROM desk_pinged WHERE email = ? AND what = ?'),
  };
  const views = new Map(), // email → { at, boards: Map(board → at) }: when a page was in view last
    rang = new Map(), // email → when it was told last that something waits
    since = new Map(); // email → Map(what waits and wasn't told → since when)

  /** A page in view asked what changed. board: the one it shows. */
  function seen(email, board = '') {
    const e = lower(email),
      at = now(),
      v = views.get(e) || { boards: new Map() };
    v.at = at;
    for (const [b, t] of v.boards) if (at - t > KEPT) v.boards.delete(b);
    if (board && desk.list(e).some((b) => b.id === board)) v.boards.set(board, at);
    views.set(e, v);
  }
  const looks = (e) => now() - (views.get(e)?.at ?? -Infinity) <= SEEN,
    shows = (e, board) => now() - (views.get(e)?.boards.get(board) ?? -Infinity) <= SEEN;

  /** The card something is about: { board, says: { card, and name, shut or other } }, or null when it's gone. note: a file's card, by its note. */
  function cardOf(e, { card, note }) {
    for (const b of desk.list(e)) {
      const p = b.layout.panes.find((x) => (note ? x.piece === note : x.id === card));
      if (!p) continue;
      const name = given(p, !!note),
        how = unread(desk, e).cards.has(p.id)
          ? { shut: true }
          : foreign(e, { p, b })
            ? { other: true }
            : name
              ? { name }
              : {};
      return { board: b.id, says: { card: p.id, ...how } };
    }
    return null;
  }
  const send = (e, kind, says) => clients.news(e, UNDER[kind] || kind, { type: 'news', kind, ...says });

  /** Something is over. kind: 'done', 'failed' or 'answer'. at: { card } or { note }. */
  function over(email, kind, at) {
    const e = lower(email);
    if (halted(e) || !clients.wants(e, UNDER[kind] || kind)) return;
    const is = cardOf(e, at);
    if (is && !shows(e, is.board)) send(e, kind, is.says);
  }
  /** A chain came to its end (ai.js). Only one they started by a press, and that took a while. */
  function chain({ email, from, pressed, at, trouble }) {
    if (pressed && trouble !== 'Stopped.' && now() - at >= LONG)
      over(email, trouble ? 'failed' : 'done', { card: from });
  }

  /** What waits for someone, and whether a page in view shows it by itself: the top bar has the agents' questions, a chain's card stands on its board. */
  const asks = (e) => [
    ...waiting(e).map((x) => ({ what: `ask ${x.id ?? x.conn}`, card: x.card, near: looks(e) })),
    ...held(e).map((x) => ({ what: `held ${x.id}`, card: x.card, near: shows(e, x.board) })),
  ];
  function lookFor(e) {
    const all = asks(e),
      open = new Set(all.map((x) => x.what)),
      told = new Set(q.told.all(e).map((r) => r.what)),
      had = since.get(e) || new Map();
    let left = 0; // of those that were told
    for (const what of told)
      if (open.has(what)) left++;
      else q.drop.run(e, what);
    if (told.size && !left) send(e, 'over', {}); // nothing waits any more, so what was shown can go
    const fresh = all.filter((x) => !told.has(x.what));
    since.set(e, new Map(fresh.map((x) => [x.what, had.get(x.what) ?? now()])));
    const ripe = fresh.filter((x) => !x.near && now() - since.get(e).get(x.what) >= SETTLED);
    // Whatever became of the last one: a question that goes by itself and comes again would keep it ringing.
    if (!ripe.length || now() - (rang.get(e) ?? -Infinity) < APART) return;
    const n = left + ripe.length,
      one = n === 1 && ripe[0].card && cardOf(e, ripe[0]);
    if (!send(e, 'yes', n > 1 ? { n } : one ? one.says : {})) return;
    rang.set(e, now());
    for (const x of ripe) q.add.run(e, x.what);
  }
  /** They answered a question themselves, on the desk, so the next one may ring at once. */
  const answered = (email) => rang.delete(lower(email));
  /** Look for what waits, for those with a computer that tells them. */
  function tick() {
    for (const e of clients.wanting('yes'))
      try {
        if (halted(e)) since.delete(e);
        else lookFor(e);
      } catch (err) {
        console.error('news for the app:', String(err?.message || err));
      }
  }
  /** Called from the middle of other work, which goes on whatever happens here. */
  const safe =
    (go) =>
    (...a) => {
      try {
        go(...a);
      } catch (err) {
        console.error('news for the app:', String(err?.message || err));
      }
    };
  return { seen, answered, over: safe(over), chain: safe(chain), tick };
}
