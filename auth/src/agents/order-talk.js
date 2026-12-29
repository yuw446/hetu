// Commenting on a work order, from the desk and by an agent (wish_comment). What's kept, and how much, is in order-notes.js. Here is on which ones:
// those in an empty place or on a cord that still wait for the owner. A card has its own chat, and one that was started has a chat too (planted-panel.js).
import { isSpot } from './board-chat.js';
import { closedCord } from './wish-place.js';

/** shut(email): which cards an AI knows by their kind only (closedTo in xray.js). Only the tool asks it. */
export function makeOrderTalk({ desk, wishes, shut = null, trail = null }) {
  const { spots } = wishes,
    { notes } = spots,
    no = (error, status = 400) => ({ status, error, message: error });
  /** One that's there, with whether it's still open to comments, or null. A board that agents get nothing of has none for them, nor has a cord with a closed end. */
  function at(email, id, forAgent) {
    const has = (s) => {
      if (!forAgent) return false;
      const b = desk.look(email).find((x) => x.id === s.board);
      return !b || desk.isLocked(email, s.board) || (s.place.cord && closedCord(b.layout, s.place.cord, shut(email)));
    };
    if (isSpot(id)) {
      const s = spots.get(email, id);
      return s && !has(s) ? { open: !!s.by && !s.went, board: s.board } : null;
    }
    const w = wishes.list(email).wishes.find((x) => x.id === id);
    return w && !w.place.card && !has(w) ? { open: w.state === 'waiting', board: w.board } : null;
  }
  const GONE = 'That work order isn’t there any more.',
    BEGUN = 'This work order was started, so it takes no more comments.';
  /** From the desk. POST { item, words }, DELETE { item, id }: the owner takes any off. Answers the wishes, or { status, error }. */
  function act(email, method, body) {
    const a = body && typeof body === 'object' ? body : {},
      w = at(email, a.item, false);
    if (!w) return no(GONE, 404);
    if (method === 'POST') {
      if (!w.open) return no(BEGUN, 409);
      const wrong = notes.add(email, a.item, a.words);
      if (wrong) return no(wrong);
    } else notes.drop(email, a.item, a.id);
    wishes.moved();
    return { status: 200, ...wishes.list(email) };
  }
  /** wish_comment { wish, words }, from the agent on this connection. */
  function tool(email, args, conn) {
    const { wish, words } = args && typeof args === 'object' ? args : {};
    if (!conn) return no('Hetu can’t tell which agent this is, so it can’t comment.', 403);
    const w = at(email, wish, true);
    if (!w) return no('There’s no work order by that id. pending_messages shows them.', 404);
    if (!w.open) return no(`${BEGUN} Tell Fran in your chat.`, 409);
    const wrong = notes.add(email, wish, words, String(conn));
    if (wrong) return no(wrong, 409);
    trail?.tell({ do: 'wish-comment', who: String(email).toLowerCase(), conn: String(conn), board: w.board });
    wishes.moved();
    return {
      status: 200,
      commented: true,
      next: 'It stands under your name at the work order. It starts nothing: Fran decides when work begins.',
    };
  }
  return { act, tool };
}
