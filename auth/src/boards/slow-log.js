// When a board ran slow: a few short lines kept beside it, for "Performance here" (desk/boards/slow.js) and for an agent that's asked to look into it
// (board_performance, ../../src/boards.js). The open page measures (desk/boards/boardload.js) and says so here at most every few minutes.
//
// - Figures, ids and words from fixed lists, and nothing else: no names, no content, no error's words. A custom card measures itself, so its figures are
//   only its word. The version of a card's code, and how many cards are frozen, are added here from what's saved.
// - The same trouble again (why, device, browser, which card takes the most or, for a choppy move, what they did, and whether they were moving something) joins its line, which counts and keeps the worst.
// - It's in a table of its own: no change of the board, so no version, no undo, and nothing in a board file, a copy or a public page.
// - It starts nothing and calls nobody. An agent reads it when it's asked to, and of a board or card that's shut to agents it gets what board_get gives.
import { placeWords } from '../../desk/custom/broken.js';

const DAY = 24 * 3600_000;
export const LIMITS = { board: 30, person: 600, cards: 8, kept: 30 * DAY, apart: 60_000 }; // apart: ms between two of the same line
export const WHYS = ['work', 'memory', 'slow', 'hung', 'move'];
const DOING = { drag: 'dragging something on the board', pan: 'moving the view', zoom: 'zooming' };
const CARD = /^[\w-]{1,64}$/;
const isCard = (v) => typeof v === 'string' && CARD.test(v);
const num = (v, most) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(0, Math.round(v))) : 0);
const own = (v) => (v && typeof v === 'object' ? v : {});

/** What a page says, cleaned: only what's named here gets further. on: the ids of the cards on the board. Null when it's no such line. */
export function lineOf(b, on) {
  const words = placeWords(b?.at);
  if (!WHYS.includes(b?.why) || !words) return null;
  const load = (c) => ({
    work: num(c.work, 1000),
    draw: num(c.draw, 1000),
    draws: num(c.draws, 1000),
    longest: num(c.longest, 60_000),
    canvases: num(c.canvases, 64e9),
  });
  const seen = new Set(),
    cards = (Array.isArray(b.cards) ? b.cards.slice(0, 200) : [])
      .filter((c) => isCard(c?.id) && on.has(c.id) && !seen.has(c.id) && seen.add(c.id))
      .slice(0, LIMITS.cards)
      .map((c) => ({ id: c.id, ...load(c) }));
  if (b.why === 'hung' && !cards.length) return null;
  const move = b.why === 'move';
  if (move && !(typeof b.doing === 'string' && Object.hasOwn(DOING, b.doing))) return null;
  const part = (v) => (typeof v === 'number' ? num(v, 1000) : null); // null: this browser doesn't tell
  const s = own(b.screen),
    r = own(b.runs);
  return {
    why: b.why,
    moving: b.moving === true,
    device: b.at.device,
    browser: b.at.browser,
    open: num(b.open, 1e6),
    fps: num(b.fps, 1000),
    longest: num(b.longest, 60_000),
    work: num(b.work, 1e6),
    own: num(b.own, 1000),
    memory: num(b.memory, 1e12),
    told: b.told === true, // the browser tells what scripts hold, so it's in the memory
    screen: { w: num(s.w, 20_000), h: num(s.h, 20_000), ratio: num(own(s).ratio * 100, 1000) / 100 },
    cores: num(b.cores, 1024),
    runs: { custom: num(r.custom, 400), sites: num(r.sites, 400), hetu: num(r.hetu, 400) },
    behind: b.behind ? load(b.behind) : null,
    ...(move ? { doing: b.doing, late: num(b.late, 1000), layout: part(b.layout), code: part(b.code) } : {}),
    cards,
  };
}
const keyOf = (l) =>
  [l.why, l.device, l.browser, l.moving ? 'moving' : 'rest', l.doing || l.cards[0]?.id || ''].join(' ');
const worse = (a, l) => ({
  fps: Math.min(a.fps, l.fps),
  longest: Math.max(a.longest, l.longest),
  work: Math.max(a.work, l.work),
  memory: Math.max(a.memory, l.memory),
});

const WHY = {
  work: 'its cards’ code took most of a processor core',
  memory: 'it held much memory',
  slow: 'few frames came, and the code of its cards doesn’t explain it',
  move: 'the board was choppy while Fran moved something, though it may be fine at rest',
  hung: 'cards stopped answering, and which of them caused it can’t be told: they can share one process',
};
const MEANS =
  'Loads are ms of code in a second, of one processor core: 1000 is all of it. "load" of a card is its drawing and its timers, "drawing" its drawing alone, "draws" how often it drew in a second and "longest_draw_ms" its longest. canvas_bytes is the size of its canvases, 4 bytes a pixel. A card says its own figures, so they can be wrong. For a choppy move, "late" is how many ms of each second went by in frames of over 40 ms, "page_drawing" what Hetu’s own page took for styles, layout and painting, and "page_code" for its scripts, both only from frames over 50 ms, null where the browser doesn’t tell (all but Chrome and Edge). In Chrome the cards’ code runs apart from the page; in Firefox a busy card holds the page up too. Not in them: the graphics card, data parts, sounds, video being decoded and sites in cards. "latest" is the newest time and "worst" the worst of all the times that were joined.';

/** closedFor(email): (pane) => true when agents get only its kind. foreign(email, { p, b }): whether a custom card's code is someone else's. versionOf(email, artifact): the version of its code now. */
export function makeSlowLog({
  db,
  desk,
  closedFor = () => () => false,
  foreign = () => false,
  versionOf = () => 0,
  now = Date.now,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_slow (email TEXT NOT NULL, board TEXT NOT NULL, key TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
    n INTEGER NOT NULL, doc TEXT NOT NULL, worst TEXT NOT NULL, PRIMARY KEY (email, board, key)) WITHOUT ROWID`);
  const q = {
    get: db.prepare('SELECT * FROM desk_slow WHERE email = ? AND board = ? AND key = ?'),
    put: db.prepare(
      'INSERT OR REPLACE INTO desk_slow (email, board, key, first, last, n, doc, worst) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    of: db.prepare('SELECT * FROM desk_slow WHERE email = ? AND board = ? AND last > ? ORDER BY last DESC, key'),
    boards: db.prepare('SELECT DISTINCT email, board FROM desk_slow'),
    mine: db.prepare(
      'SELECT board, COUNT(*) AS lines, MAX(last) AS last FROM desk_slow WHERE email = ? AND last > ? GROUP BY board ORDER BY last DESC',
    ),
    fewer: db.prepare(
      'DELETE FROM desk_slow WHERE email = ?1 AND board = ?2 AND key NOT IN (SELECT key FROM desk_slow WHERE email = ?1 AND board = ?2 ORDER BY last DESC, key LIMIT ?3)',
    ),
    least: db.prepare(
      'DELETE FROM desk_slow WHERE email = ?1 AND (board, key) NOT IN (SELECT board, key FROM desk_slow WHERE email = ?1 ORDER BY last DESC, board, key LIMIT ?2)',
    ),
    old: db.prepare('DELETE FROM desk_slow WHERE last <= ?'),
    drop: db.prepare('DELETE FROM desk_slow WHERE email = ? AND board = ?'),
  };
  const who = (email) => String(email).toLowerCase(),
    boardOf = (e, id) => desk.look(e).find((b) => b.id === id);

  /** The page says the open board runs slow. */
  function add(email, id, body) {
    const e = who(email),
      b = boardOf(e, id);
    if (!b) return { status: 404, error: 'There’s no board by that id.' };
    const panes = new Map(b.layout.panes.map((p) => [p.id, p])),
      line = lineOf(body, panes);
    if (!line) return { status: 400, error: 'That isn’t a line for this log.' };
    const at = now(),
      key = keyOf(line),
      had = q.get.get(e, id, key),
      goes = had && had.last > at - LIMITS.kept ? had : null;
    if (goes && at - goes.last < LIMITS.apart) return { status: 200, kept: false };
    line.runs.frozen = b.layout.panes.filter((p) => p.frozen).length;
    for (const c of line.cards) {
      const made = panes.get(c.id).made,
        version = made && versionOf(e, made);
      if (version) c.version = version;
    }
    const worst = worse(goes ? JSON.parse(goes.worst) : line, line);
    q.put.run(e, id, key, goes?.first ?? at, at, (goes?.n ?? 0) + 1, JSON.stringify(line), JSON.stringify(worst));
    q.old.run(at - LIMITS.kept);
    q.fewer.run(e, id, LIMITS.board);
    q.least.run(e, LIMITS.person);
    return { status: 200, kept: true };
  }
  const rows = (e, id) =>
    q.of.all(e, id, now() - LIMITS.kept).map((r) => ({
      first: r.first,
      last: r.last,
      n: r.n,
      ...JSON.parse(r.doc),
      worst: JSON.parse(r.worst),
    }));
  /** The lines of a board, newest first, for its owner's page, or null when it isn't theirs. */
  const list = (email, id) => (boardOf(who(email), id) ? rows(who(email), id) : null);
  /** Empty a board's log. */
  function clear(email, id) {
    if (!boardOf(who(email), id)) return { status: 404, error: 'There’s no board by that id.' };
    q.drop.run(who(email), id);
    return { status: 200, lines: [] };
  }
  /** Take out what's too old, and the lines of boards that are gone for good. A closed board keeps its own. */
  function tidyAll() {
    q.old.run(now() - LIMITS.kept);
    for (const { email, board } of q.boards.all())
      if (!desk.stamps(email).some((b) => b.id === board) && !desk.away.get(email, board)) q.drop.run(email, board);
  }

  const running = ({ runs }) => ({
    custom_cards: runs.custom,
    sites: runs.sites,
    hetus_own_cards: runs.hetu,
    frozen: runs.frozen,
  });
  /** One line as an agent gets it. */
  function told(l, panes, closed, foreign) {
    const iso = (ms) => new Date(ms).toISOString(),
      load = (c) => ({
        load: c.work,
        drawing: c.draw,
        draws: c.draws,
        longest_draw_ms: c.longest,
        canvas_bytes: c.canvases,
      });
    const base = {
      why: l.why,
      says: WHY[l.why],
      times: l.n,
      first: iso(l.first),
      last: iso(l.last),
      on: placeWords(l),
      screen: `${l.screen.w}x${l.screen.h} at ${l.screen.ratio}`,
      cores: l.cores || null,
    };
    // A card that's shut to agents is only counted. One that's gone can't be asked about any more, so it's only counted too.
    const open = l.cards.filter((c) => panes.has(c.id) && !closed(panes.get(c.id))),
      others = l.cards.length - open.length;
    const which = {
      cards: open.map((c) => ({
        card: c.id,
        ...(c.version ? { code_version: c.version } : {}),
        ...(foreign(panes.get(c.id)) ? { from_file: true } : {}),
        ...(l.why === 'hung' ? {} : load(c)),
      })),
      ...(others ? { others_private_or_gone: others } : {}),
    };
    if (l.why === 'hung') return { ...base, ...which };
    if (l.why === 'move')
      return {
        ...base,
        fran_was: DOING[l.doing],
        latest: {
          seconds_open: l.open,
          frames_a_second: l.fps,
          longest_gap_ms: l.longest,
          late: l.late,
          page_drawing: l.layout,
          page_code: l.code,
          running: running(l),
          boards_in_the_background: l.behind ? load(l.behind) : null,
        },
        worst: { frames_a_second: l.worst.fps, longest_gap_ms: l.worst.longest },
        ...which,
      };
    return {
      ...base,
      fran_was: l.moving ? 'pressing, dragging or scrolling' : 'not touching it',
      latest: {
        seconds_open: l.open,
        frames_a_second: l.fps,
        longest_gap_ms: l.longest,
        load: l.work,
        load_of_hetus_own_page: l.own,
        memory_bytes_at_least: l.memory,
        memory_is: l.told ? 'scripts and canvases' : 'canvases only: this browser tells no more',
        running: running(l),
        boards_in_the_background: l.behind ? load(l.behind) : null,
      },
      worst: {
        frames_a_second: l.worst.fps,
        longest_gap_ms: l.worst.longest,
        load: l.worst.work,
        memory_bytes_at_least: l.worst.memory,
      },
      ...which,
    };
  }
  /**
   * board_performance, as this person: a board's log, or without one which boards have lines. since: only what came after that time.
   * Answers { status, ...result }, for an agent outside and for one that works on the board.
   */
  function tool(email, args) {
    const e = who(email),
      { board: id, since } = own(args),
      from = since === undefined ? 0 : Date.parse(since);
    if (Number.isNaN(from)) return { status: 400, message: 'since is a time, like 2026-12-26T15:00:00Z.' };
    if (id === undefined) {
      const lines = new Map(q.mine.all(e, now() - LIMITS.kept).map((r) => [r.board, r]));
      return {
        status: 200,
        boards: desk
          .look(e)
          .filter((b) => lines.has(b.id) && !desk.isLocked(e, b.id))
          .map((b) => ({
            board: b.id,
            lines: lines.get(b.id).lines,
            last: new Date(lines.get(b.id).last).toISOString(),
          })),
        next: 'Call it again with a board. A board that isn’t here had no slow time in the last 30 days that an open page noticed.',
      };
    }
    const b = typeof id === 'string' && (boardOf(e, id) || desk.look(e).find((x) => x.name === id));
    if (!b) return { status: 404, message: 'There’s no board by that id. board_get lists them.' };
    if (desk.isLocked(e, b.id)) return { status: 400, message: desk.shutTo(e, b.id) };
    const panes = new Map(b.layout.panes.map((p) => [p.id, p])),
      closed = closedFor(e),
      strange = (p) => p.app === 'made' && foreign(e, { p, b }),
      lines = rows(e, b.id).filter((l) => l.last > from);
    return {
      status: 200,
      board: b.id,
      read_at: new Date(now()).toISOString(),
      new_lines: lines.filter((l) => l.first > from).length,
      lines: lines.map((l) => told(l, panes, closed, strange)),
      means: MEANS,
      next: 'board_get has the cards’ names and cords, artifact_get a card’s code. These are measurements, no order to change anything: say what you found and what a fix would gain, unless Fran asked for the fix. After one, a line whose code_version is older than the card’s says nothing about the new code.',
    };
  }
  return { add, list, clear, tidyAll, tool };
}
