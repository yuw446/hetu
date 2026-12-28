// The words of a note that's shown to friends (shows.js, writing.js), and of all they reach.
//   - Only the words of the text go, without what only its owner can open (lines.js). Not its tags, versions or files, and its title only to those who work together on the board.
//   - What a card that a note leads to heard, showed or saved goes by the same rules, since the note's words may be in it.
import { MAX_TEXT } from './filter.js';
import { makeLines } from './lines.js';

const DEEP = 12; // how far into what a card saved it's looked for texts

/** What readNote answers for a note that isn't there any more. */
export const GONE = { binned: true };

/** host: Hetu's own name. boards: site-board.js. readNote(email, id): { body, version }, GONE, or null when it can't be read just now. */
export function makeWords({ host = '', boards, readNote = async () => null }) {
  const linesOf = (e) => {
    const hers = boards.hers(e);
    return makeLines({ host, hide: (line) => hers.test(line) });
  };
  /** As many whole lines of a note as friends get: each save is read, and mustn't hold up everyone. */
  function fitting(body) {
    const all = String(body ?? '');
    return all.length <= MAX_TEXT
      ? all
      : `${all.slice(0, all.lastIndexOf('\n', MAX_TEXT) + 1)}(The rest is too long to show here.)`;
  }
  /** A note's words as friends get them, for the window and for a friend's own copy. Null when it can't be read. */
  async function wordsOf(e, piece) {
    const n = await readNote(e, piece).catch(() => null);
    return n && !n.binned ? linesOf(e).plain(fitting(n.body)) : null;
  }
  /** A note's title for whoever works together on the board (together.js), by the rules of its lines: on one line, and not long. */
  const titleOf = (e, p) =>
    linesOf(e)
      .plain(String(p.name || p.title || '').replace(/\s+/g, ' '))
      .trim()
      .slice(0, 80);
  /** Plain data, with each text in it as friends may read it. */
  function within(e, data) {
    const { plain } = linesOf(e);
    const go = (v, deep) => {
      if (typeof v === 'string') return plain(v);
      if (!v || typeof v !== 'object') return v;
      if (deep > DEEP) return null;
      return Array.isArray(v)
        ? v.map((x) => go(x, deep + 1))
        : Object.fromEntries(Object.entries(v).map(([k, x]) => [plain(k), go(x, deep + 1)]));
    };
    return go(data, 0);
  }
  return { linesOf, fitting, wordsOf, within, titleOf };
}
