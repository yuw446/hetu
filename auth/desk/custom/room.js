// How much a custom card may keep and give out, for the desk and the server alike. made-frame.js has the first as a number of its own.
export const SAVES = 200_000, // characters of JSON a card saves, and of a text it gives out: as much as a cord carries (MAX_TEXT in cords/patch.js)
  READS = 16_000; // how much of either an AI is given, and what a card shown in a chat may save
// The room a card asks for (hetu.room), apart from that: pieces, each of up to SAVES characters under a name of its own.
export const MB = 1_000_000,
  MOST_ROOM = 20, // MB a card may ask for
  PIECES = 1000,
  NAMES = 100; // characters of a piece's name
/** What hetu.room and hetu.store get where a card has no room of its own: on a website, in a chat, as a mod or while an older save is looked at. */
export const noRoom = ({ do: what }, why) =>
  what === 'set'
    ? { error: why }
    : { value: { ask: false, get: null, delete: true }[what] ?? { used: 0, most: 0, pieces: [] } };
/** How full something is, once that's worth a word: 'full', 'nearly full' or ''. */
export const fullness = (used, most) =>
  most && used >= most * 0.99 ? 'full' : most && used >= most * 0.9 ? 'nearly full' : '';
/** Bytes, in the MB they are given in. The last tenth isn't rounded up to all of it. */
export const inMb = (n) => (n ? `${Math.max(0.1, Math.floor(n / (MB / 10)) / 10)}` : '0');
