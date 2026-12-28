// "Auto allow board changes": whether what Claude Code suggests in the Work chats is applied at once (board-offers.js). It's one switch for all chats, for
// the one computer it was set for, whichever is chosen in a chat (agent-pick.js). No tool reads or sets it. Where the owner set what agents may do on a
// board (board-users.js), that counts there instead.
import { makePicks } from './agent-pick.js';

const lower = (email) => String(email).toLowerCase();

/** may(email, board, steps), setAt(email, board): what agents may do to a board, and when the owner said so. conn: who the trail says it's for. told(email): something of the owner's changed. */
export function makeBoardAuto({ db, clients, trail, conn, told, now, may = () => 'as', setAt = () => 0 }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_board_auto (email TEXT PRIMARY KEY, computer TEXT NOT NULL, at INTEGER NOT NULL)',
  );
  const q = {
    of: db.prepare('SELECT computer, at FROM desk_board_auto WHERE email = ?'),
    on: db.prepare('INSERT OR REPLACE INTO desk_board_auto (email, computer, at) VALUES (?, ?, ?)'),
    off: db.prepare('DELETE FROM desk_board_auto WHERE email = ?'),
  };
  const picks = makePicks({ db, clients, now }),
    usual = (email) => picks.agentFor(lower(email))?.computer;
  /** Whether it's on for this computer, or for the one that answers in a new chat. Nothing that waits already is applied. */
  const auto = (email, computer = usual(email)) => !!computer && q.of.get(lower(email))?.computer === computer;
  /** Since when it's on for that computer, or null. */
  const since = (email, computer) => (auto(email, computer) ? q.of.get(lower(email)).at : null);
  /** Since when a chat's changes to this board are applied at once, or null while they wait. */
  const lets = (email, computer, board, steps) => {
    const is = may(email, board, steps);
    if (is === 'yes') return setAt(email, board);
    return is === 'as' ? since(email, computer) : null;
  };
  /** That switch while it's on, for the list of what's allowed (allowed.js): { computer, at }, or null. */
  const given = (email) => {
    const on = q.of.get(lower(email));
    return on && clients.has(lower(email), on.computer) ? on : null;
  };
  /** The desk's page and that list call this, and for on after a fresh check (routes/api/agents.js). computer: the one that answers in the chat it was pressed in. */
  function allow(email, on, checked = {}, computer = usual(email)) {
    const e = lower(email);
    if (on && !computer) return { status: 409, error: 'No computer with Claude Code is connected.' };
    if (on) trail.act({ do: 'board-auto', phase: 'on', who: e, conn, ...checked }, 'grant');
    else trail.tell({ do: 'board-auto', phase: 'off', who: e, conn }, 'grant');
    if (on) q.on.run(e, computer, now());
    else q.off.run(e);
    told(e);
    return { status: 200 };
  }
  /** Everything was stopped (halt.js). */
  const off = (email) => q.off.run(lower(email));
  return { auto, lets, given, allow, off };
}
