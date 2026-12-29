// Comparing two versions of a card's content: which two at first, which of a note's many saves are worth a line, and the words that changed. No page in here, so the tests read it as it is.
import { changedWords, nameOf } from '../notes/draft-rules.js';

const SITTING = 10 * 60_000, // saves of one writer closer together than this are one stretch of writing
  LONG = 420, // characters of unchanged text that are shown whole
  EDGE = 140; // and what stays of a longer one, beside each change

/** The two to begin with: what the card has now, and the one before it that isn't the very same. versions: newest first. */
export function firstPair(versions) {
  const own = versions.filter((v) => !v.minor),
    to = own[0],
    from = own[1];
  return { from: from || to, to };
}

/** A note's versions for the menus: its drafts, those with a name, and the last save of each stretch of writing. The other saves are marked minor. versions: newest first. */
export function stretches(versions) {
  return versions.map((v, i) => {
    const after = versions[i - 1],
      ends = !after || after.by !== v.by || Date.parse(after.at) - Date.parse(v.at) > SITTING;
    return { ...v, minor: !(ends || v.draft || v.name || i === versions.length - 1) };
  });
}
export { nameOf };

const words = (t) =>
  (t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
const cut = (t, back) => {
  // At a space, so no word is cut in two.
  if (back) {
    const i = t.slice(-EDGE).search(/\s/);
    return i < 0 ? t.slice(-EDGE) : t.slice(-EDGE + i + 1);
  }
  const s = t.slice(0, EDGE),
    i = s.search(/\s\S*$/);
  return i < 0 ? s : s.slice(0, i + 1);
};
/**
 * From one text to another: { same, added, removed, runs: [{ how, text }] }. how: '' in both, 'gone', 'new', or 'fold' for a long stretch that's in both. added and removed count words.
 */
export function textDiff(was, now) {
  const all = changedWords(was, now),
    sum = (how) => all.reduce((n, r) => n + (r.how === how ? words(r.text) : 0), 0),
    same = !all.some((r) => r.how);
  for (const r of all.slice(-2)) r.text = r.text.replace(/\n$/, ''); // the end of the last line, which changedWords adds
  const runs = same
    ? all
    : all.flatMap((r, i) => {
        if (r.how || r.text.length <= LONG) return [r];
        const head = i ? cut(r.text, false) : '',
          tail = i < all.length - 1 ? cut(r.text, true) : '',
          mid = r.text.slice(head.length, r.text.length - tail.length);
        return [
          { how: '', text: head },
          { how: 'fold', text: mid, words: words(mid) },
          { how: '', text: tail },
        ].filter((x) => x.text);
      });
  return { same, added: sum('new'), removed: sum('gone'), runs };
}

/** The parts of two versions side by side, by name, in the order of the newer one: [{ name, is, was, now }]. A part that only one has is undefined in the other. */
export function pairUp(was, now) {
  const left = new Map(was.map((x) => [x.name, x])),
    out = [];
  for (const x of now) {
    const old = left.get(x.name);
    left.delete(x.name);
    if (old && old.is !== x.is)
      out.push({ ...old, was: old.value, now: undefined }, { ...x, was: undefined, now: x.value });
    else out.push({ ...x, was: old?.value, now: x.value });
  }
  for (const x of left.values()) out.push({ ...x, was: x.value, now: undefined });
  return out;
}
