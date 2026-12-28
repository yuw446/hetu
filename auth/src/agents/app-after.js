// After an agent read something from a connected app, or a page in a Browser card (page-reads.js), what it read may be a stranger's words, and may have told it what to do. So for a day (LASTS,
// from the last read, also over a restart) that agent's connection is held shorter:
//
// - What it writes on boards counts as text from outside Hetu, like a webhook's, and stays so (from(), for uses.js).
// - What leaves Hetu asks Fran first: a card with a site that text of this agent's can reach since Fran's last yes (since(), for custom/sites.js),
//   the deciding board can't say yes in Fran's place (uses.js), and the tools in ASKS want a yes for that exact call (app-tools.js). Those in SHUT wait until it's over.
// - Code it wrote in that time opens with a press, also when the agent is trusted (wary(), for trust.js), and also once the day is over.
//
// Notes count too, since a note can be a card on a board (wrote()).
//
// Not covered: the garden, which is private; words in chats; what the agent remembers, and its own tools outside Hetu.
import { feeders } from '../../desk/agents/uses.js';
import { joined } from '../../desk/boards/nest.js';

export const LASTS = 24 * 3600_000;
/** Tools that reach out of Hetu by themselves: Fran says yes to that one call. */
export const ASKS = ['video_make', 'computer_use'];
/** Tools of other apps that show something to more people. */
const SHUT = ['invento_share_box', 'invento_share_inventory', 'invento_invite_friend'];
/** The tools that put an agent's words or code on a board. */
const WRITES = [
  'board_add_card',
  'board_set_card',
  'board_swap_card',
  'board_make',
  'artifact_make',
  'artifact_update',
  'board_stack',
];
/** The tools that change what a note says. */
export const NOTES = ['pieces_write_note', 'pieces_edit_note', 'pieces_restore_version'];

export function makeAppAfter({ db, desk, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_app_reads (email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (email, conn, at));
    -- what: a card's id or an artifact's. kind: 'words' it wrote, or 'cord' for a card it plugged something into
    CREATE TABLE IF NOT EXISTS desk_app_touched (email TEXT NOT NULL, what TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, what, kind));`);
  const q = {
    last: db.prepare('SELECT * FROM desk_app_reads WHERE email = ? AND conn = ? ORDER BY until DESC LIMIT 1'),
    add: db.prepare('INSERT INTO desk_app_reads (email, conn, at, until) VALUES (?, ?, ?, ?)'),
    more: db.prepare('UPDATE desk_app_reads SET until = ? WHERE email = ? AND conn = ? AND at = ?'),
    then: db.prepare('SELECT 1 FROM desk_app_reads WHERE email = ? AND conn = ? AND at <= ? AND until >= ?'),
    touch: db.prepare('INSERT OR REPLACE INTO desk_app_touched (email, what, kind, at) VALUES (?, ?, ?, ?)'),
    touched: db.prepare('SELECT what, kind, at FROM desk_app_touched WHERE email = ?'),
  };
  const who = (email) => String(email).toLowerCase();

  /** That connection got an answer from an app. */
  function read(email, conn) {
    const e = who(email),
      was = q.last.get(e, conn);
    if (was && was.until >= now()) q.more.run(now() + LASTS, e, conn, was.at);
    else q.add.run(e, conn, now(), now() + LASTS);
  }
  /** Until when a connection is held shorter, or 0. */
  const until = (email, conn) => {
    const r = conn ? q.last.get(who(email), conn) : null;
    return r && r.until > now() ? r.until : 0;
  };
  /** Whether what it wrote then was written in such a day. */
  const wary = (email, conn, at) => !!q.then.get(who(email), String(conn), Number(at) || 0, Number(at) || 0);

  /** A tool did something for that connection. */
  function did(email, tool, args, said, conn) {
    if (!until(email, conn)) return;
    const e = who(email),
      put = (what, kind) => typeof what === 'string' && what.length <= 64 && q.touch.run(e, what, kind, now()),
      ids = (v) =>
        (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []).map((x) => x?.card ?? x?.id ?? x);
    if (WRITES.includes(tool)) {
      for (const x of [said?.card, args?.card, said?.artifact, args?.artifact, ...ids(said?.cards)]) put(x, 'words');
    }
    // A cord brings other things to a card, though the words are not this agent's.
    for (const c of [
      ...(Array.isArray(args?.cords) ? args.cords : []),
      ...(Array.isArray(args?.plug) ? args.plug : []),
    ])
      put(c?.to, 'cord');
  }
  /** A note it wrote, as the graph reports a call (trail-calls.js): the ids it named or got back. A note on a board is a card with the note's id, and cords can bring its text on. */
  function wrote(email, conn, tool, ids) {
    if (!NOTES.includes(tool) || !Array.isArray(ids) || !until(email, conn)) return;
    for (const x of ids.slice(0, 10))
      if (typeof x === 'string' && x.length <= 64)
        q.touch.run(who(email), x.replace(/^pieces:note:/, ''), 'words', now());
  }
  /** A card goes over to another artifact and keeps what it saved: what stood on its old artifact stands on the card from now on. */
  function carry(email, made, card) {
    const e = who(email),
      at = (what) => q.touched.all(e).find((r) => r.what === what && r.kind === 'words')?.at ?? 0;
    if (at(made) > at(card)) q.touch.run(e, card, 'words', at(made));
  }
  /** Whether a card (a pane) has words or code from such a day. */
  function from(email) {
    const all = new Set(
      q.touched
        .all(who(email))
        .filter((r) => r.kind === 'words')
        .map((r) => r.what),
    );
    return (p) => all.size > 0 && (all.has(p.id) || (!!p.made && all.has(p.made)));
  }
  /** When such an agent last changed a card, or anything that reaches it. 0: never. */
  function since(email, card) {
    const all = new Map();
    for (const r of q.touched.all(who(email))) all.set(r.what, Math.max(r.at, all.get(r.what) ?? 0));
    if (!all.size) return 0;
    const boards = joined(desk.list(who(email))),
      self = boards.flatMap((b) => b.layout.panes).find((p) => p.id === card);
    return Math.max(
      0,
      ...[self, ...feeders(boards, card).map((x) => x.pane)]
        .filter(Boolean)
        .flatMap((p) => [all.get(p.id) ?? 0, all.get(p.made) ?? 0]),
    );
  }
  /** Why a tool of another app waits, or ''. */
  const shut = (email, conn, tool) =>
    SHUT.includes(tool) && until(email, conn)
      ? 'You read from a connected app or a web page in the last 24 hours, so sharing and inviting wait. Fran can do it in the app. Say so, and go on.'
      : '';
  return { read, until, wary, did, wrote, carry, from, since, shut };
}
