// What an If card's words match.
/** Whether a text has any of these words in it: "book, novel". Whole words, one or many ("books"), and capitals don't
 *  matter. Chinese has no spaces between words, so there a word counts anywhere. */
export function matches(words, text) {
  const has = (w) =>
    /\p{Script=Han}/u.test(w)
      ? text.includes(w)
      : new RegExp(
          `(?<![\\p{L}\\p{N}])${w.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?:e?s)?(?![\\p{L}\\p{N}])`,
          'iu',
        ).test(text);
  return words
    .split(/[,，、]/)
    .map((w) => w.trim())
    .some((w) => w && has(w));
}
