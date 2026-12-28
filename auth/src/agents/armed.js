// Whether running a board could have an AI use cards: asked by uses.js and ai-outs.js before something is let through to it.
import { toolsOf } from '../../desk/agents/uses.js';
import { joined } from '../../desk/boards/nest.js';

/** Whether a Chain card's board, or one it runs, or one that's a card on those (desk/boards/nest.js), has a Semantic card with tools on it. */
export function armedOn(own) {
  const boards = joined(own, true);
  const has = (p, seen = []) => {
    const b = !seen.includes(p.board) && boards.find((x) => x.id === p.board);
    return (
      !!b &&
      b.layout.panes.some((x) => toolsOf(b.layout, x.id).length || (x.app === 'chain' && has(x, [...seen, b.id])))
    );
  };
  return (p) => has(p);
}
