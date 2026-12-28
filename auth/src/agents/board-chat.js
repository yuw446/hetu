// A board's own Work chat: the same chat as a card has (talks.js), answered by the same Claude Code (agent.js), but about the whole board. So there's
// one way for a chat to work, and here is only what's different: a board stands in the list of cards under an id of its own, chatOf(board).
//
// - It's no card. Nothing on the board has that id, no agent's tool finds the chat by it, and it goes with no board that's sent or copied.
// - A board that agents get nothing of has none: the System board, and those that are guarded (desk.isLocked).
// - An AI that the owner lets read it, board by board, gets what the owner typed there and no more (chat-readers.js).
// - It reads the board and its open cards, and suggests changes to the board (board-offers.js). It writes no card's code. Work on that goes on in the
//   card's own chat, by the same move that a card's chat makes.
import { chatOf } from '../../desk/agents/board-talk.js';
import { unread } from '../boards/unread.js';

export { chatOf };
/** Cards where Fran gives a yes: an agent's words don't belong beside that question (as in working.js). */
const YES = ['ask', 'key', 'send'];
/** Whether a wish is a message in a board's chat. w: a row of wishes.js, with its place read. */
export const inBoardChat = (w) => w.place.card === chatOf(w.board);

/** Every card on this person's boards but those that agents get nothing of, and the boards themselves: id → { p, b, closed }, with board: true for a board.
 *  closed: no agent reads what's on it, so none reads its chat either (private.js). */
export function chatsOf(desk, email) {
  const all = new Map(),
    boards = desk.look(email).filter((b) => !desk.isLocked(email, b.id)),
    hidden = new Set([...desk.privateCards(email), ...desk.rowCards(email), ...unread(desk, email).cards]);
  for (const b of boards)
    for (const p of b.layout.panes) all.set(p.id, { p, b, closed: hidden.has(p.id) || YES.includes(p.app) });
  // After the cards, so that no card can stand in a board's place.
  for (const b of boards) {
    const id = chatOf(b.id);
    all.set(id, { p: { id, app: 'board', x: 0, y: 0 }, b, closed: false, board: true });
  }
  return all;
}
/** These ids of cards, and those of the boards that are there or can come back. */
export const withBoards = (desk, email, cards) => new Set([...cards, ...desk.all(email).map((b) => chatOf(b.id))]);
