// Private cards and board files (boardfile.js). A file goes to someone else, and to their AIs, so a card that no AI reads here (unread.js)
// stays out of it unless its owner ticks that very card. Then the file says that it's private, and it is one wherever it's installed.
//
// - A mark in a file only closes: it's put on the new card, under its new id. Nothing in a file can name a card that's here, or open one.
// - Which cards were ticked is told by their ids here. Those in a file change when a chain's board is left out, and a tick must not move to another card.
import { MOST_SENSITIVE } from './locks.js';
import { nameFor, unread } from './unread.js';

export function makeFileMarks({ desk }) {
  /** What's private of someone's boards, for a file: { has(pane), name(board) }. A name made of a private card's words isn't said. */
  function closed(email) {
    const { cards } = unread(desk, email);
    return { has: (p) => cards.has(p.id), name: (b) => nameFor(b, cards) };
  }
  /** The cards of a file's text that says they're private. */
  const inFile = (doc) => doc.boards.flatMap((b) => b.cards.filter((c) => c.private).map((c) => c.id));
  /** Why these can't all be marked, or ''. */
  const tooMany = (email, doc) => {
    const n = inFile(doc).length;
    return n && desk.locks.list(email).length + n > MOST_SENSITIVE
      ? `${MOST_SENSITIVE} sensitive cards is the most, so this board can’t be added.`
      : '';
  };
  /** Mark the new cards. ids: Map(id in the file → the new one). Answers the ids of those that are private. */
  function give(email, doc, ids) {
    const news = inFile(doc).map((id) => ids.get(id));
    if (news.length) desk.locks.set(email, news, 'private');
    return news;
  }
  return { closed, inFile, tooMany, give };
}
