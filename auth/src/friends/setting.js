// What a friend may set on a card (may.js, doing.js), made safe the way the card itself reads it: a number stays between its ends, a shape or a mode is one that there is.
import { heldIn, limitsOf, spanOf } from '../../desk/cards/number-rules.js';
import { SHAPES } from '../../desk/cards/numbers.js';
import { synthOf } from '../../desk/sound/synth-rules.js';

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v),
  unit = (v) => Math.max(0, Math.min(1, v));
/** Each: (value, the card as it would be) → the value it gets, or undefined when it's none of the kind. */
const HOW = {
  value: (v, p) => (!isNumber(v) ? undefined : p.app === 'slider' ? heldIn(v, limitsOf(p)) : unit(v)),
  low: (v, p) => (isNumber(v) ? limitsOf(p).low : undefined),
  high: (v, p) => (isNumber(v) ? limitsOf(p).high : undefined),
  flip: (v) => (typeof v === 'boolean' ? v : undefined),
  shape: (v) => (typeof v === 'string' && Object.hasOwn(SHAPES, v) ? v : undefined),
  span: (v, p) => (isNumber(v) ? spanOf(p) : undefined),
  octave: (v, p) => (typeof v === 'string' ? (synthOf(p).octave ?? null) : undefined),
  mode: (v, p) => (typeof v === 'string' ? (synthOf(p).mode ?? null) : undefined),
  knobs: (v, p) => (v && typeof v === 'object' && !Array.isArray(v) ? (synthOf(p).knobs ?? null) : undefined),
};
/** These fields of a card, safe; null takes one away, so that it's as on a new card. Answers null when something isn't what it should be. A slider's value can't be taken away. */
export function settled(p, to) {
  const next = { ...p, ...to },
    out = {};
  for (const [k, v] of Object.entries(to)) {
    const is = v === null && k !== 'value' ? null : HOW[k]?.(v, next);
    if (is === undefined) return null;
    out[k] = is;
  }
  return out;
}
