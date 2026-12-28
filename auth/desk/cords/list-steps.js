// Steps that go into a list on a custom card: what one is, as the text on a cord, and how far the list goes on by those plugged into it.

/** One step for a list, from a card's text: { kind: 'step', step, total, from, at } as JSON. Null for any other text. step is how many places
 *  this press goes, total all of them so far, from who presses, and at when, in ms. A cord only holds the last text, and brings it again
 *  when a board opens, so total is what counts: no press is lost, and none is done twice. */
export function stepOf(text) {
  if (typeof text !== 'string' || text.length > 400 || !text.trimStart().startsWith('{')) return null;
  let s;
  try {
    s = JSON.parse(text);
  } catch {
    return null;
  }
  const whole = (n) => Number.isInteger(n) && Math.abs(n) <= 1e9;
  return s?.kind === 'step' &&
    whole(s.step) &&
    whole(s.total) &&
    typeof s.from === 'string' &&
    /^\w{1,40}$/.test(s.from) &&
    Number.isFinite(s.at)
    ? { step: s.step, total: s.total, from: s.from, at: s.at }
    : null;
}
const FRESH = 3000;
/** How many places a list goes on by, with these texts plugged into it. seen: the last total of each that presses, kept here. One not seen
 *  before counts only when it was pressed just now: anything older is from before the card opened or the cord went in. */
export function stepsIn(list, seen, now = Date.now()) {
  let by = 0;
  for (const s of list.map(stepOf)) {
    if (!s) continue;
    by += seen.has(s.from) ? s.total - seen.get(s.from) : Math.abs(now - s.at) < FRESH ? s.step : 0;
    seen.set(s.from, s.total);
  }
  return by;
}
