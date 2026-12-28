// In the board's Users tab (board-users.js), for one connected AI: whether it may read what the owner typed in the board's own chat. It goes by no level,
// since those are for doing, and who else that lets in always stands under it. The server keeps to it (src/agents/chat-readers.js).
import { READS, SAID } from './user-levels.js';

/** row: how the tab draws one thing there is to allow. u: the AI. */
export const readingPart = (el, row, u) =>
  el(
    'div',
    { class: 'u-reads' },
    row(READS, {
      key: 'reads',
      now: u.reads ? 'yes' : 'no',
      options: ['no', 'yes'].map((v) => [v, SAID[v]]),
      set: (v) => ({ reads: v === 'yes' }),
      who: u.who,
    }),
    el('p', { class: 'v-quiet' }, READS.who(u.kind)),
  );
