// The scale a number runs on, and what a Slider, a Range card, an inverted wave and a Scope are set to, for the page and for the board as it's kept (layout.js). No page in here.

/** A place on a scale the other way up: 0 becomes 1, and 1 becomes 0. */
export const inverted = (n) => 1 - n;
/** The scale of a number that says nothing of its own: a filter's slider, a light, a sound's knob. Ends are always { low, high }. */
export const UNIT = Object.freeze({ low: 0, high: 1 }),
  FARTHEST = 1e6; // no end lies further out, either way
const held = (n, low, high) => Math.max(low, Math.min(high, n)),
  tidy = (n) => +n.toFixed(6) || 0; // never -0
/** The lowest and the highest a Slider or a Range card is set to. Without settings that's 0 and 1. A Slider always has some way to go. */
export const limitsOf = (p) => {
  const [low, high] = [p?.low ?? 0, p?.high ?? 1].map((n) => tidy(held(Number(n) || 0, -FARTHEST, FARTHEST)));
  if (p?.app === 'slider') return low < high ? { low, high } : UNIT;
  return { low, high: Math.max(low, high) };
};
/** The ends a custom card's number port says it has (from and to), or 0 and 1. */
export const endsOf = (port) =>
  Number.isFinite(port?.from) && port.from < port.to ? { low: port.from, high: port.to } : UNIT;
/** Those ends as a port states them, made safe: { from, to }, or null when they're none. */
export function statedEnds(p) {
  const ok = [p?.from, p?.to].every((n) => typeof n === 'number' && Math.abs(n) <= FARTHEST);
  return ok && p.from < p.to ? { from: tidy(p.from), to: tidy(p.to) } : null;
}
export const heldIn = (n, { low, high }) => held(n, low, high);
/** Whether a number between these ends can lie outside those. */
export const passes = (from, to) => from.low < to.low || from.high > to.high;
/** "0 to 1", "−12 to 12". */
export const minus = (n) => String(tidy(n)).replace('-', '−');
export const saysEnds = ({ low, high }) => `${minus(low)} to ${minus(high)}`;
/** How far a slider over these ends goes at a time: 0.01 from 0 to 1, 0.1 from −12 to 12, 1 from 0 to 100. */
export const stepOver = ({ low, high }) => +(10 ** (Math.floor(Math.log10(high - low) + 1e-9) - 2)).toPrecision(1);
/** The place a slider goes back to: the middle, or 0 when that lies in between. */
export const middleOf = ({ low, high }) => (low < 0 && high > 0 ? 0 : tidy((low + high) / 2));
/** Where a Slider is. */
export const sliderAt = (p) => heldIn(Number.isFinite(p?.value) ? p.value : middleOf(limitsOf(p)), limitsOf(p));
/** How a number between these ends reads: as many digits as a step has, and one more when it was set finer. even: always as many, for one that moves by itself. */
export function wordsOver(ends, even = false) {
  const step = stepOver(ends),
    digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return (n) => {
    const fine = !even && Math.abs(n / step - Math.round(n / step)) > 0.01,
      text = n.toFixed(digits + (fine ? 1 : 0));
    return (Number(text) === 0 ? text.replace('-', '') : text).replace('-', '−');
  };
}
/** The scale on which a Range card reads what comes in: 0 to 1, or that of the card it comes from when that one goes outside it. */
export const readsOn = (from) => (from && passes(from, UNIT) && from.high > from.low ? from : UNIT);
/** A number as a Range card gives it on: inverted if it's set to, then fitted between its low and its high. from: the ends of what comes in. */
export function ranged(n, p, from = UNIT) {
  const { low, high } = limitsOf(p),
    on = readsOn(from),
    at = held((n - on.low) / (on.high - on.low), 0, 1);
  return low + (high - low) * (p?.flip ? inverted(at) : at);
}
/** A Range card with one of its limits moved. Pushed past the other, it takes that one along. A Slider keeps its length then, since it needs some way to go. */
export function withLimit(p, which, n) {
  const was = limitsOf(p),
    now = { ...was, [which]: tidy(held(n, -FARTHEST, FARTHEST)) };
  if (p.app === 'slider' ? now.low >= now.high : now.low > now.high) {
    const long = p.app === 'slider' ? was.high - was.low : 0;
    if (which === 'low') now.high = tidy(now.low + long);
    else now.low = tidy(now.high - long);
  }
  return now;
}
/** How many seconds a Scope can show at once, and what it shows until another is chosen. */
export const SPANS = [5, 10, 30, 60],
  SPAN = 10;
export const spanOf = (p) => (SPANS.includes(p?.span) ? p.span : SPAN);
