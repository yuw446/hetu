// For the bar of suggested changes (board-gate.js), which loads later than the board does.
import { point } from '../cords/pointing.js';
import { whichOf } from './card-chip.js';

/** What the bar needs of the desk (answering.js): how a card looks, whether the board is saved, and a look at what changed on the server. */
export const forGate = (desk) => ({
  look(id) {
    const p = desk.paneById(id),
      { panes } = desk.board()?.layout || {};
    return p ? { accent: desk.accentOf(p), icon: desk.iconOf(p), which: whichOf(panes, p, desk.titleOf) } : {};
  },
  async saved() {
    if (desk.dirty.size) await desk.flush();
    return desk.dirty.size ? 'The board isn’t saved yet. Try again in a moment.' : '';
  },
  changes: (id) => desk.made.here.seeChange(id),
  news: () => desk.lookForChanges(),
  point,
});
