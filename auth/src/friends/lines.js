// A note's text for a friend who may write in it, line by line, and what they send back (writing.js).
//   - What only its owner can open never goes out: addresses inside Hetu, files, pictures, comments, codes of boxes. A line that had something left out is numbered, and a friend's page
//     gives back its number, never its words. The server has the line it stands for, so nothing is ever matched by how it looks.
//   - Those lines can't be changed, taken out, moved past each other or sent twice: a save where one is missing is refused.
//   - What a friend writes goes through the same, so nothing they write can lead into Hetu, tie itself to a note there, or hide.
import { openWords } from '../cards/site-board.js';

export const PRIVATE = '(a private address)';
const UNSEEN = /[^\P{C}\t\u200d]/gu, // control and format characters: those that hide or turn text round. The joiner in emoji stays
  TAG = /<[a-z!/?][^<>]*(?:>|$)/gi, // those with a = in them. Looking for that in here too would take very long on some lines
  WIKI = /\[\[([^[\]]{0,300})\]\]/g,
  BOX = /\b([A-Z][A-Z0-9]{0,3})-(\d{3,})\b/g,
  INSIDE = /(^|[^\w/.])\/(?:desk|api|admin|login|friends|mcp)(?=[/?#\s)"'>]|$)[^\s)"'<>]*/gi,
  QUERY = /[?&](?:card|board|note|piece)=[\w-]+/gi,
  OTHER = /\b(?!https?:)[a-z][a-z0-9+.-]{1,20}:\/\/[^\s<>()[\]"']+/gi,
  NAMED = /^(\s{0,3}(?:>\s*)*)\[([^\]]+)\]:\s*(.*)$/;
const exactly = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** The rules for one Hetu. host: its own name, as hetu.home.test. */
function rulesFor(host) {
  const home = host.split('.').slice(1).join('.'),
    bare =
      home &&
      new RegExp(
        `(^|[^\\w@.-]|//)((?:[\\w-]+\\.)*${exactly(home)})(?![\\w-]|\\.\\w)(?:[/:?#][^\\s<>()[\\]"']*)?`,
        'gi',
      );
  /** What a line and a friend's own have in common. */
  const without = (line) => {
    const open = openWords(line, host)
      .replace(TAG, (tag) => (tag.includes('=') ? '' : tag))
      .replace(/<!--/g, '')
      .replace(OTHER, PRIVATE)
      .replace(INSIDE, `$1${PRIVATE}`)
      .replace(QUERY, '')
      .replace(WIKI, (_, words) => words.replace(/@v\d{1,6}$/, ''))
      .replace(UNSEEN, '');
    return bare ? open.replace(bare, `$1${PRIVATE}`) : open;
  };
  return {
    seen: (line) => {
      const named = NAMED.exec(line);
      if (named && !/^<?https?:\/\//i.test(named[3])) return '';
      return without(line).replace(BOX, '(a box)');
    },
    // A link shows where it leads, and none is given a name that other words in the note could use.
    written: (line) =>
      without(line.replace(/<!--|-->/g, ''))
        .replace(/\[([^\]\n]*)\]\((https?:[^)\s]*)[^)\n]*\)/gi, (_, words, to) =>
          words.trim() ? `${words} (${to})` : to,
        )
        .replace(NAMED, '$1$2: $3')
        .replace(BOX, '$1 $2'),
  };
}
/** Until nothing changes any more: what's taken out can join what stood around it into something new. */
function settled(line, how) {
  let now = line;
  for (let n = 0; n < 8; n++) {
    const next = how(now);
    if (next === now) return now;
    now = next;
  }
  return '';
}
/** The lines without comments, which can go on over several. */
function uncommented(lines) {
  let open = false;
  return lines.map((line) => {
    let out = '',
      rest = line;
    while (rest) {
      const at = rest.indexOf(open ? '-->' : '<!--');
      if (at < 0) {
        if (!open) out += rest;
        break;
      }
      if (!open) out += rest.slice(0, at);
      rest = rest.slice(at + (open ? 3 : 4));
      open = !open;
    }
    return out;
  });
}

/** hide(line): whether a line has something else that mustn't go out, such as its owner's address. */
export function makeLines({ host = '', hide = () => false } = {}) {
  const rules = rulesFor(host);
  /** A text as a friend gets it: parts, each a line's words or { cut, text } for one that had something left out, and kept, those lines as they are. */
  function open(body) {
    const raw = String(body ?? '').split('\n'),
      kept = [],
      parts = uncommented(raw).map((line, i) => {
        const text = hide(raw[i]) ? '' : settled(line, rules.seen);
        return text === raw[i] ? text : { cut: kept.push(raw[i]) - 1, text };
      });
    return { parts, kept, own: new Set(parts.filter((x) => typeof x === 'string')) };
  }
  const plain = (body) =>
    open(body)
      .parts.map((x) => x.text ?? x)
      .join('\n');
  /** What a friend sent, a line's words or the number of one they couldn't change, on top of what they were given. Answers { body } or { no }. */
  function close({ kept, own }, sent) {
    if (
      !Array.isArray(sent) ||
      sent.length > 10_000 ||
      !sent.every((x) => typeof x === 'string' || Number.isInteger(x))
    )
      return { no: 'form' };
    const cuts = sent.filter((x) => typeof x === 'number');
    if (cuts.length !== kept.length || cuts.some((x, i) => x !== i)) return { no: 'lines' };
    // Words that stood there and had nothing left out stay to the letter, the owner's own links too.
    const mine = (line) => (own.has(line) ? line : hide(line) ? '' : settled(line, rules.written)),
      body = sent
        .flatMap((x) => (typeof x === 'number' ? kept[x] : x.split(/\r\n?|[\n\u2028\u2029]/).map(mine)))
        .join('\n');
    // Read again, it has to have just the same lines left out: nothing they wrote may hide a line, or bring one out.
    const again = open(body).kept;
    return again.length === kept.length && again.every((x, i) => x === kept[i]) ? { body } : { no: 'form' };
  }
  return { open, plain, close };
}
