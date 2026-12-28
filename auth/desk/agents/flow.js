// An answer comes from the server in blocks, up to half a second of writing in each when it's a model on someone's own computer (gather in
// client-go/line.go). Here each block is laid out over the time until the next is due, so the words come evenly and a short answer isn't there all at once.
const LEAST = 400,
  MOST = 1200, // ms a block is spread over, at least and at most: as long as the one before it took to come
  STEP = 40, // ms between two looks
  WORD = 24; // characters: longer than this without a space, as in Chinese, it goes on inside

/** Where to cut a text that's shown up to n: at the end of the word there, and never inside a character. */
export function cutAt(text, n) {
  if (n >= text.length) return text.length;
  const space = text.slice(n, n + WORD).search(/\s/);
  if (space >= 0) return n + space;
  if (text.length - n < WORD && /^[\x21-\x7e]+$/.test(text.slice(n))) return text.length;
  return /[\udc00-\udfff]/.test(text[n]) ? n + 1 : n;
}

/** The pace of one card's answer. again(): draw it again, there's more to show. now, later, still: the clock, a timer, and whether nothing should move. */
export function makeFlow(
  again,
  {
    now = () => performance.now(),
    later = setTimeout,
    still = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches,
  } = {},
) {
  let run = null, // the run that is being shown, or null
    all = '', // what has come of it
    shown = 0,
    came = 0, // when its last block came, when it was last moved on, and when all that came should be there
    last = 0,
    due = 0,
    timer = 0;
  const over = (text) => {
    run = null;
    return { text, on: false };
  };
  /** What to show of a text now: { text, on }, on being whether more of it follows. writing: its AI is still at it. */
  return function flow(text, writing, id) {
    const at = now();
    if (still()) return over(text);
    if (writing && id !== run) {
      run = id;
      all = '';
      shown = 0;
      came = at - LEAST;
      last = due = at;
    }
    // What's left when the AI is done still flows in. Another text, such as the last answer after a stop, is just there.
    if (run === null || !text.startsWith(all.slice(0, cutAt(all, Math.floor(shown))))) return over(text);
    if (due > last) shown = Math.min(all.length, shown + ((all.length - shown) * (at - last)) / (due - last));
    if (at >= due) shown = all.length;
    if (text.length > all.length) {
      due = at + Math.min(MOST, Math.max(LEAST, at - came));
      came = at;
    }
    all = text;
    if (!writing) due = Math.min(due, at + LEAST);
    last = at;
    const end = cutAt(all, Math.floor(shown));
    if (end < all.length)
      timer ||= later(() => {
        timer = 0;
        again();
      }, STEP);
    else if (!writing) return over(text);
    return { text: all.slice(0, end), on: true };
  };
}
