// The sliders on the synth cards: their marks, what holds them, and a setting typed over the way it reads. No page in here.
import { typedNumber } from '../shared/kit.js';
import { KNOBS, octaveOf, says } from './synth-rules.js';

/** The setting that reads as what somebody typed: "800" or "1.2k" for a cutoff, "200" or "1.1 s" for a time. NaN when there's no number in it. */
export function typedKnob(p, name, text) {
  const amount = (t) => (typedNumber(t) ?? NaN) * (/\d\s*s/i.test(t) && !/ms/i.test(t) ? 1000 : 1),
    want = amount(text);
  if (Number.isNaN(want)) return NaN;
  for (const end of [0, 1]) if (amount(says(p, name, end)) === want) return end;
  // Several settings read the same, so it's the middle of them.
  const edge = (over) => {
    let a = 0,
      b = 1;
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (over(amount(says(p, name, m)))) b = m;
      else a = m;
    }
    return b;
  };
  return (edge((n) => n >= want) + edge((n) => n > want)) / 2;
}
/** What a setting's slider has: the numbers under it, and what holds it. A tune is held at each half step. */
export function sliderOf(p, name) {
  const start = KNOBS[p.app][name],
    at = (text, words = text) => [typedKnob(p, name, text), words];
  if (name === 'tune' && octaveOf(p) === 'slow') return { start };
  if (name === 'tune')
    return {
      start,
      marks: [
        [0, '−12'],
        [0.5, '0'],
        [1, '+12'],
      ],
      snap: Array.from({ length: 25 }, (_, i) => i / 24),
    };
  if (name === 'cutoff') return { start, fine: 0.0001, marks: [at('100'), at('1k'), at('10k')] };
  return { start };
}
