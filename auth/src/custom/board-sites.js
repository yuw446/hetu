// The sites of one board (the desk's "This board", Access, Sites): its setting, its own list of allowed sites and those blocked there. The rules are in
// desk/custom/board-sites.js. The gate for all that cards ask (system/gate.js) asks here for each request, with the card it's for.
//
// - Which boards a card is on is looked up here, among the saved boards. A page never says it.
// - A board's list opens a site the way "One list for all" in Settings does: to custom cards, for reading, and not to those that always ask for themselves (sites.js).
// - Only their owner decides, on the desk. No tool of the MCP reads or changes any of it, and an agent takes no card off a board that's stricter than usual or
//   has blocked sites (boards/moves.js), nor a board out of such a one (parts), since other lists would count then.
// - A board's setting goes along in its file. Its lists don't: what's on them says something about whoever made them. A copy into Work, which is the same
//   person's, takes the blocked ones along, and never what's allowed.
import {
  WAYS,
  boardsOfCards,
  boardsOver,
  coversSite,
  onBoards,
  strictness,
  whyNot,
} from '../../desk/custom/board-sites.js';

export const MOST = 200; // sites on one list

/** boards(email): their boards, only to look at (desk.look). all(email): those and the closed ones, which can come back. ours(host): whether it's Hetu's own. closed(email, host): whether it's blocked for all of Hetu. siteIn(typed): a site as typed, as its host alone (sites.js). */
export function makeBoardSites({
  db,
  siteIn,
  boards,
  all = boards,
  ours = () => false,
  closed = () => false,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_board_ways (email TEXT NOT NULL, board TEXT NOT NULL, way TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board));
    -- kind: 'open' or 'blocked'
    CREATE TABLE IF NOT EXISTS desk_board_sites (email TEXT NOT NULL, board TEXT NOT NULL, kind TEXT NOT NULL, host TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board, kind, host));`);
  const q = {
    way: db.prepare('SELECT way FROM desk_board_ways WHERE email = ? AND board = ?'),
    ways: db.prepare('SELECT board, way FROM desk_board_ways WHERE email = ?'),
    set: db.prepare('INSERT OR REPLACE INTO desk_board_ways (email, board, way, at) VALUES (?, ?, ?, ?)'),
    unset: db.prepare('DELETE FROM desk_board_ways WHERE email = ? AND board = ?'),
    of: db.prepare('SELECT kind, host, at FROM desk_board_sites WHERE email = ? AND board = ? ORDER BY host'),
    sites: db.prepare('SELECT board, kind, host, at FROM desk_board_sites WHERE email = ? ORDER BY board, host'),
    put: db.prepare('INSERT OR IGNORE INTO desk_board_sites (email, board, kind, host, at) VALUES (?, ?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_board_sites WHERE email = ? AND board = ? AND kind = ? AND host = ?'),
    clear: db.prepare('DELETE FROM desk_board_sites WHERE email = ? AND board = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    has = (e, board) => boards(e).some((b) => b.id === board),
    GONE = { status: 404, error: 'That board isn’t here any more.' };
  const wayOf = (email, board) => q.way.get(who(email), board)?.way || 'usual';
  function said(e, board) {
    const rows = q.of.all(e, board),
      of = (kind) => rows.filter((r) => r.kind === kind).map((r) => r.host);
    return { way: wayOf(e, board), open: of('open'), blocked: of('blocked') };
  }
  const known = new WeakMap(); // a person's boards as looked at → which have a say about each card
  /** The boards that have a say about a card. */
  function boardsOf(e, card) {
    const now = boards(e);
    if (!known.has(now)) known.set(now, boardsOfCards(now));
    return known.get(now).get(card) || [];
  }
  /** How a site stands for a card by the boards it's on (onBoards). */
  const stands = (email, host, card) => {
    const e = who(email);
    return onBoards(boardsOf(e, String(card)), host, (id) => said(e, id));
  };
  /** Why a card can't ask a site from where it is, or ''. */
  const no = (email, host, card) => whyNot(stands(email, host, card), host);
  /** What each board says that isn't as usual: { id: { way, open, blocked } }. */
  function state(email) {
    const e = who(email);
    return Object.fromEntries(
      [...new Set([...q.ways.all(e), ...q.sites.all(e)].map((r) => r.board))].map((id) => [id, said(e, id)]),
    );
  }
  /** The sites that boards of this person allow, for the list of all that's allowed: [{ board, host, at }]. */
  const opened = (email) =>
    q.sites
      .all(who(email))
      .filter((r) => r.kind === 'open' && has(who(email), r.board))
      .map(({ board, host, at }) => ({ board, host, at }));
  /** Whether other lists would count for a card that left this board: it, or one that holds it, is stricter than usual or blocks something. */
  const strict = (email, board) => {
    const e = who(email);
    return [...boardsOver(boards(e))(board)].some((id) => {
      const { way, blocked } = said(e, id);
      return way !== 'usual' || blocked.length > 0;
    });
  };
  /** Why an agent can't change a board so, or '': it would take a board out of a stricter one, by the card that stands for it or runs it. was, next: the layout before and after. */
  function parts(email, board, was, next) {
    const inside = (layout) => new Set(layout.panes.map((p) => p.board).filter(Boolean)),
      stay = inside(next);
    return [...inside(was)].some((x) => !stay.has(x)) && strict(email, board)
      ? 'This board has rules of its own for which sites its cards may ask, and they count for the boards on it too. So only Fran takes a board off it, on the desk.'
      : '';
  }
  const looser = (email, board, way) => strictness(way) < strictness(wayOf(email, board));

  function fit(e, board, typed, kind) {
    const host = siteIn(typed);
    if (!host) return { status: 400, error: 'A site looks like api.example.com.' };
    if (kind === 'open' && ours(host)) return { status: 400, error: 'That’s Hetu’s own server. Cards never reach it.' };
    if (kind === 'open' && closed(e, host))
      return { status: 400, error: `${host} is blocked in Settings, under Sites.` };
    if (kind === 'open' && coversSite(said(e, board).blocked, host))
      return { status: 400, error: `${host} is blocked on this board. Unblock it first.` };
    return { status: 200, host };
  }
  /** Put a site, as typed, on a board's list ('open') or among those blocked there. */
  function add(email, board, typed, kind) {
    const e = who(email);
    if (!has(e, board)) return GONE;
    const r = fit(e, board, typed, kind),
      have = said(e, board)[kind];
    if (r.status !== 200) return r;
    if (!have.includes(r.host) && have.length >= MOST) return { status: 400, error: `${MOST} sites is the most.` };
    q.put.run(e, board, kind, r.host, now());
    return r;
  }
  const remove = (email, board, kind, host) =>
    q.drop.run(who(email), board, kind, host).changes
      ? { status: 200 }
      : { status: 404, error: 'That site is already off the list.' };
  /** Set a board's way. open: sites that go on its list with it, all or none. */
  function setWay(email, board, way, open = []) {
    const e = who(email);
    if (!has(e, board)) return GONE;
    if (!WAYS.includes(way)) return { status: 400, error: 'Choose one of the three.' };
    const fits = open.map((x) => fit(e, board, x, 'open')),
      bad = fits.find((x) => x.status !== 200);
    if (bad) return bad;
    if (new Set([...said(e, board).open, ...fits.map((x) => x.host)]).size > MOST)
      return { status: 400, error: `${MOST} sites is the most.` };
    db.exec('SAVEPOINT board_sites');
    try {
      for (const { host } of fits) q.put.run(e, board, 'open', host, now());
      if (way === 'usual') q.unset.run(e, board);
      else q.set.run(e, board, way, now());
      db.exec('RELEASE board_sites');
    } catch (err) {
      db.exec('ROLLBACK TO board_sites; RELEASE board_sites');
      throw err;
    }
    return { status: 200 };
  }
  /** What a new board has from the one it was made of: its setting, and what's blocked there. Never what it allows. */
  function came(email, board, { way = 'usual', blocked = [] }) {
    const e = who(email);
    if (way !== 'usual') q.set.run(e, board, WAYS.includes(way) ? way : 'none', now());
    for (const x of blocked.slice(0, MOST)) if (siteIn(x)) q.put.run(e, board, 'blocked', siteIn(x), now());
  }
  /** A deleted board's go with it. A closed one keeps them. */
  function swept(email) {
    const e = who(email),
      ids = new Set([...q.ways.all(e), ...q.sites.all(e)].map((r) => r.board));
    if (!ids.size) return;
    const on = new Set(all(e).map((b) => b.id));
    for (const id of ids)
      if (!on.has(id)) {
        q.unset.run(e, id);
        q.clear.run(e, id);
      }
  }
  return {
    stands,
    no,
    state,
    said: (email, board) => said(who(email), board),
    wayOf,
    opened,
    strict,
    parts,
    looser,
    add,
    remove,
    setWay,
    came,
    swept,
  };
}
