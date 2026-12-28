// Who a question at a paired computer comes from: a card on one of its owner's boards, or an AI. The computer shows the name and, for a card, a link to
// it, so that whoever sits there can look before they answer (../../client/CONTRACT.md, "Who asks"). It's only for showing.
import { calledIn } from '../../desk/cards/dress.js';

const short = (text) => String(text || '').slice(0, 80);

/** list(email): their boards. agentOf(email, conn): what the program behind that connection is called. */
export function makeAskers({ list, agentOf = () => '' }) {
  const find = (email, fits) => {
    for (const board of list(email)) {
      const card = board.layout.panes.find(fits);
      if (card) return { card, board };
    }
    return null;
  };
  const by = (at, usual) => (at ? { card: at.card.id, name: short(calledIn(at.card) || usual) } : null);
  return {
    /** For cards of one kind: { name, board } by its id, or null. */
    cardOf: (app, name) => (email, id) => {
      const at = find(email, (x) => x.id === id && x.app === app);
      return at && { name: calledIn(at.card) || name, board: at.board.name };
    },
    browser: (email, id) =>
      by(
        find(email, (x) => x.id === id),
        'Browser',
      ),
    file: (email, note, name) =>
      by(
        find(email, (x) => x.piece === note),
        name,
      ),
    agent(email, conn) {
      const name = conn && short(agentOf(email, conn));
      return name ? { name } : null;
    },
  };
}
