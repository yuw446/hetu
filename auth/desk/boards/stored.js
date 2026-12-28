// What a card or a board keeps on Hetu's server, in words (src/boards/storage.js counts it): for "Performance here" and a card's developer tools.
import { bytes } from '../shared/bytes.js';

/** The kinds, in the order they're listed: what it's called, and what one of it is called where the number says something. */
const PARTS = {
  saved: ['What its code saved'],
  saves: ['Older saves', 'save'],
  room: ['In the storage you gave it', 'piece'],
  code: ['Its code'],
  versions: ['Older versions of its code', 'version'],
  note: ['Its note'],
  'note-versions': ['Older versions of its note', 'version'],
  files: ['Files in its note', 'file'],
  rows: ['Its table', 'row'],
  copies: ['Earlier copies of its table', 'copy', 'copies'],
  patch: ['Its patch'],
  pictures: ['Pictures it made', 'picture'],
  clips: ['Clips it made', 'clip'],
  refs: ['Pictures it was given', 'picture'],
  frozen: ['The picture of it, frozen'],
  answers: ['Runs of its AI', 'run'],
  story: ['Notes in its card version history', 'entry', 'entries'],
  chat: ['Its chat', 'message'],
  'chat-files': ['Files in its chat', 'file'],
};
/** What every card can have, so it's named with nothing in it too. */
const ALWAYS = { made: ['versions', 'story', 'chat', 'chat-files'], own: ['story', 'chat', 'chat-files'] };

/** What a card keeps, a line for each kind: [{ id, name, n, bytes }], n being how many in words, or ''. kind: 'made' for a custom card. */
export function linesOf(parts, kind) {
  const always = ALWAYS[kind === 'made' ? 'made' : 'own'];
  return Object.entries(PARTS)
    .filter(([id]) => parts[id] || always.includes(id))
    .map(([id, [name, one, many = `${one}s`]]) => {
      const p = parts[id] || { n: 0, bytes: 0 };
      return {
        id,
        name,
        n: one && p.n ? `${p.n.toLocaleString('en-US')} ${p.n === 1 ? one : many}` : '',
        bytes: p.n ? bytes(p.bytes) : 'none',
      };
    });
}
/** The kinds that take the most of a card, for the small line under its name: 'Pictures it made 8 MB, its chat 1 MB'. */
export function mostOf(parts, n = 2) {
  const all = Object.entries(parts)
    .filter(([id, p]) => PARTS[id] && p.bytes)
    .toSorted((a, b) => b[1].bytes - a[1].bytes)
    .slice(0, n)
    .map(([id, p]) => `${PARTS[id][0]} ${bytes(p.bytes)}`);
  return all.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', ');
}
/** The rows of a board: the cards that keep the most, what the others keep together, the board itself and what was closed on it. of: what the server said. */
export function rowsOf(of, most = 5) {
  const cards = of.cards.filter((c) => c.bytes).toSorted((a, b) => b.bytes - a.bytes),
    rest = cards.length > most + 1 ? cards.slice(most) : [],
    old = of.board.parts['board-versions'];
  return [
    ...cards
      .slice(0, rest.length ? most : cards.length)
      .map((c) => ({ card: c.id, bytes: c.bytes, says: mostOf(c.parts) })),
    ...(rest.length
      ? [{ id: 'rest', name: `${rest.length} more cards`, bytes: rest.reduce((n, c) => n + c.bytes, 0), says: '' }]
      : []),
    {
      id: 'board',
      name: 'The board itself',
      bytes: of.board.bytes,
      says: old
        ? `${old.n.toLocaleString('en-US')} older ${old.n === 1 ? 'version' : 'versions'} ${bytes(old.bytes)}`
        : '',
    },
    ...(of.closed.n
      ? [
          {
            id: 'closed',
            name: `${of.closed.n} closed ${of.closed.n === 1 ? 'card' : 'cards'}`,
            bytes: of.closed.bytes,
            says: 'Kept until you delete them, under Closed',
          },
        ]
      : []),
  ];
}
