// "Ask in chat", for the parts that say something's wrong: it opens a card's chat, or the board's, with the words ready in its field. Nothing is sent
// until the owner sends it. The desk says how (chats.js). Where there's no chat, as for a guest, the words are copied instead (custom/broken.js).
let now = null; // the open page's

/** how: { can(id), ask(id, say, bring) }, where id is a card's, or '' for the open board. */
export const asksWith = (how) => {
  now = how;
};
export const canAsk = (id) => !!now?.can(id);
/** say: the words, with cards as [[card:ID]]. bring: go to the card first if it's out of sight. */
export const askIn = (id, say, bring = false) => now.ask(id, say, bring);
