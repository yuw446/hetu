// What stands for a name where there's only room for an icon: two letters, as for a group of boards in the narrow side bar, or a board there that has no icon of its own.

const WORD = /[\p{L}\p{N}]+/gu,
  WIDE = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u; // one of these says as much as two letters
const first = (word, n = 1) => [...word].slice(0, n).join('');

/**
 * "Hetu design" is HD, "Lamplight" Af, "节庆" 节, and a name of signs alone its first one. group: the name of the group it's in, which it may begin
 * with: "Lamplight stairs" in Lamplight is St, or all its boards would look alike.
 */
export function lettersOf(name, group = '') {
  const all = name.match(WORD) || [],
    its = group.match(WORD) || [],
    again = its.length < all.length && its.every((w, i) => w.toLowerCase() === all[i].toLowerCase()),
    words = again ? all.slice(its.length) : all;
  if (!words.length) return first(name.trim()) || '–';
  if (WIDE.test(first(words[0]))) return first(words[0]);
  const next = words.slice(1).find((w) => !WIDE.test(first(w)));
  if (next) return (first(words[0]) + first(next)).toUpperCase();
  return first(words[0]).toUpperCase() + first(words[0], 2).slice(first(words[0]).length);
}
