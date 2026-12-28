// What may be pinned to Hetu's own bar as a card (readouts.js), without the page: the server (src/boards/bar.js) goes by the same rules.
export const MOST_CARDS = 8,
  MOST_NAME = 24;
/** The signs of what always shows in the bar while it's so: safe mode, sensitive cards open to change, agents trusted, Stop all, and what's wrong. No pinned card wears one. */
export const OWN_SIGNS = new Set(['lock', 'unlock', 'shield', 'stop', 'info', 'boardlock', 'boardunlock']);
/** A name for the bar: one line, without characters nobody sees or that turn round how it reads. '' when nothing is left. */
export const nameOf = (s) =>
  [
    ...String(s ?? '')
      .slice(0, 200)
      .normalize('NFC')
      .replace(/[^\p{L}\p{M}\p{N} .,:;!?&/()'’"“”+·–—-]|\p{Default_Ignorable_Code_Point}/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, MOST_NAME)
    .join('')
    .trim();
