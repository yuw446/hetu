// Which connected AI may read a board's own chat (board-chat.js), board by board: a switch in the board's window, under Users. Off until the owner turns
// it on, with a check that it's them. It was made for a daily look at where Hetu fell short, but all chats of an account share its connection, so it
// lets them all in, and the switch says that.
//
// - What's read is only what the owner typed there, and what Hetu itself noticed (typed in talks-since.js). Never what an AI wrote, nor a file.
// - It only reads: no tool answers there, takes a message or marks it as read.
// - It ends when the AI is paused or disconnected, with Stop everything, and when the board is closed to agents or gone. It isn't back after that.
// - No tool turns it on. It isn't in a board or its file, so a copy starts without it.
import { SYSTEM } from '../../desk/cards/system-rules.js';
import { chatOf } from '../../desk/agents/board-talk.js';
import { NO_TRAIL } from '../system/trail.js';

const CONN = /^c-[0-9a-f]{16}$/;

/** still(email, conn): whether it's connected and not paused. isOwner(email): only an owner's AIs have the tool. */
export function makeChatReaders({ db, desk, still, isOwner, told = () => {}, trail = NO_TRAIL, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_chat_readers (email TEXT NOT NULL, board TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (email, board, conn))`);
  const q = {
    of: db.prepare('SELECT * FROM desk_chat_readers WHERE email = ? ORDER BY at'),
    people: db.prepare('SELECT DISTINCT email FROM desk_chat_readers'),
    put: db.prepare('INSERT OR IGNORE INTO desk_chat_readers VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_chat_readers WHERE email = ? AND board = ? AND conn = ?'),
  };
  const low = (email) => String(email).toLowerCase(),
    open = (e, board) => board !== SYSTEM && !desk.isLocked(e, board) && desk.list(e).some((b) => b.id === board);
  const entry = (e, board, conn, phase) => ({ do: 'chat-reader', phase, who: e, board, conn });
  function end(r, why) {
    q.drop.run(r.email, r.board, r.conn);
    trail.tell({ ...entry(r.email, r.board, r.conn, 'off'), why }, 'grant');
  }
  /** Those that count now: [{ board, conn, at }]. One whose board or connection doesn't allow it any more ends here for good. */
  function given(email) {
    const rows = q.of.all(low(email));
    return rows.filter((r) => {
      if (open(r.email, r.board) && still(r.email, r.conn)) return true;
      end(r, 'closed');
      return false;
    });
  }
  // Right as a board is closed to agents or goes, and not only when somebody looks: opened again or brought back, it would still have its switch.
  desk.onShut((e, board) => {
    for (const r of q.of.all(e)) if (r.board === board) end(r, 'closed');
  });
  desk.onChange((email) => void given(email), 'acts');
  const may = (email, conn, board) => !!conn && given(email).some((r) => r.conn === conn && r.board === board);
  /** Whether this board can have the switch at all. */
  const can = (email, board) => isOwner(low(email)) && open(low(email), board);
  /** b: { board, conn, on }. checked: as from sure() in server.js. */
  function set(email, b, checked = {}) {
    const e = low(email),
      { board, conn } = b;
    if (b.on === true) {
      if (!can(e, board) || !CONN.test(conn ?? '') || !still(e, conn))
        return { status: 409, error: 'This board or this agent isn’t here any more, or the agent is paused.' };
      trail.act({ ...entry(e, board, conn, 'on'), ...checked }, 'grant');
      q.put.run(e, board, conn, now());
    } else for (const r of q.of.all(e)) if (r.board === board && r.conn === conn) end(r, 'person');
    told(e);
    return { status: 200 };
  }
  /** An AI was paused or disconnected, or with conn undefined everything was stopped. */
  function endFor(email, conn) {
    for (const r of q.of.all(low(email))) if (conn === undefined || r.conn === conn) end(r, conn ? 'ended' : 'stopped');
  }
  /** For the desk: who reads each chat, { the chat's id: [connections] }, or nothing. */
  function shown(email) {
    const out = {};
    for (const { board, conn } of given(email)) (out[chatOf(board)] ??= []).push(conn);
    return Object.keys(out).length ? out : undefined;
  }
  /** Changes with every one that's given or ends, so that open pages hear of it. */
  const mark = (email) => {
    const rows = given(email);
    return rows.length ? rows.map((r) => `${r.board}.${r.conn}`).join() : undefined;
  };
  const tidy = () => q.people.all().forEach((r) => given(r.email));
  /** An AI read a chat: which, and how much, and none of the words. */
  const was = (email, conn, board, n) =>
    trail.look({ do: 'chat-reader', phase: 'read', who: low(email), board, conn, count: n });
  return { given, may, can, set, endFor, shown, mark, tidy, was };
}
