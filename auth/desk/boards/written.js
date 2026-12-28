// What was written in a card, as undo keeps it (undo.js): only the part that differs, so a long note isn't kept whole for each step.
// It goes back only while the text is still as they left it, to the letter: an agent, a cord or another device may have written since.
// Only watch() needs a page.

/** A short sum of a text, to tell whether it's still the same one. */
export function sumOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length} ${h >>> 0}`;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** How one text became another: { at, was, now, sums }, was and now being the part that differs, from at on. */
function cut(was, now) {
  const most = Math.min(was.length, now.length);
  let a = 0,
    z = 0;
  while (a < most && was[a] === now[a]) a++;
  while (z < most - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
  return {
    at: a,
    was: was.slice(a, was.length - z),
    now: now.slice(a, now.length - z),
    sums: [sumOf(was), sumOf(now)],
  };
}

/** What differs between two states of what's in a card, field by field, or null when nothing does. */
export function wordsOf(was, now) {
  const out = {};
  for (const k of Object.keys(now))
    if (!same(was[k], now[k]))
      out[k] =
        typeof was[k] === 'string' && typeof now[k] === 'string'
          ? cut(was[k], now[k])
          : { was: was[k] ?? null, now: now[k] ?? null };
  return Object.keys(out).length ? out : null;
}
/** The fields as they were before, or null when one of them isn't as it was left. */
export function wordsBack(words, doc) {
  const out = {};
  for (const [k, w] of Object.entries(words)) {
    if (!w.sums) {
      if (!same(doc[k] ?? null, w.now)) return null;
      out[k] = w.was;
      continue;
    }
    const text = doc[k];
    if (typeof text !== 'string' || sumOf(text) !== w.sums[1]) return null;
    out[k] = text.slice(0, w.at) + w.was + text.slice(w.at + w.now.length);
  }
  return out;
}
/** The same words the other way round: what does it again. */
export const wordsTurned = (words) =>
  Object.fromEntries(
    Object.entries(words).map(([k, w]) => [
      k,
      { ...w, was: w.now, now: w.was, ...(w.sums ? { sums: [w.sums[1], w.sums[0]] } : {}) },
    ]),
  );

/** Tell of what they type in a field: typed(was, now). While Chinese or Japanese is being composed, it waits for the word. set(text): other text, which isn't theirs. */
export function watch(box, typed) {
  let last = box.value;
  const look = () => {
    const was = last,
      now = box.value;
    if (was === now) return;
    last = now;
    typed(was, now);
  };
  box.addEventListener('input', (e) => {
    if (!e.isComposing) look();
  });
  box.addEventListener('compositionend', () => queueMicrotask(look));
  return {
    set(text) {
      if (box.value !== text) box.value = text;
      last = box.value;
    },
  };
}
