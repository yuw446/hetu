// Under a message in a card's Work chat: that Claude Code was told what had changed in the card's prompt since it last read it (src/agents/prompt-seen.js). A press shows the change.
import { changedText } from './words-changed.js';

/** x: { was, now }. open: the messages where it's open, kept by whoever draws the chat anew. wish: this one's message. */
export function promptChanged({ el, icon }, x, open, wish) {
  return el(
    'details',
    {
      class: 'talk-heard',
      open: open.has(wish),
      ontoggle: (e) => e.currentTarget.isConnected && open[e.currentTarget.open ? 'add' : 'delete'](wish),
    },
    el('summary', {}, icon('pencil'), el('span', {}, 'It heard what changed in the prompt'), icon('unfold')),
    changedText(el, x.was, x.now),
  );
}
