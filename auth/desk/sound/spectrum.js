// Which pitches are in a sound, for the Spectrum card (synth.js): plain numbers, so tests can check it without a browser.
const MIDDLE_A = 440;

export const LOW = 20,
  HIGH = 20_000; // what an ear can hear, left to right, each octave as wide as the next
export const TOP = 6,
  FLOOR = -72; // dB, top and bottom of the picture; 0 is a wave as strong as one oscillator's
export const hzAt = (x) => LOW * (HIGH / LOW) ** x;
export const acrossOf = (hz) => Math.log(hz / LOW) / Math.log(HIGH / LOW);
export const decibels = (strength) => 20 * Math.log10(strength + 1e-9);

const kept = new Map();
/** For sounds of n samples: a window that fades in and out, and the turns the transform below needs. */
function ready(n) {
  if (!kept.has(n))
    kept.set(n, {
      fade: Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)),
      cos: Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n)),
      sin: Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n)),
      re: new Float64Array(n),
      im: new Float64Array(n),
    });
  return kept.get(n);
}
/** How strong each pitch is, from 0 Hz up in steps of rate / samples.length. A sine from -1 to 1 is 1. The number of samples is a power of two. */
export function spectrumOf(samples) {
  const n = samples.length,
    { fade, cos, sin, re, im } = ready(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = samples[i] * fade[i];
    im[j] = 0;
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2,
      step = n / size;
    for (let at = 0; at < n; at += size)
      for (let k = 0; k < half; k++) {
        const a = at + k,
          b = a + half,
          c = cos[k * step],
          s = sin[k * step],
          x = re[b] * c + im[b] * s,
          y = im[b] * c - re[b] * s;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
  return Float32Array.from({ length: n / 2 }, (_, i) => (4 / n) * Math.hypot(re[i], im[i]));
}
/** The strongest pitch, more exact than the steps are: { hz, strength }, or null when it's quiet. near: the last one, which stays unless another is clearly stronger. */
export function loudestOf(strengths, step, near = null) {
  const from = Math.max(1, Math.ceil(LOW / step)),
    to = Math.min(strengths.length - 1, Math.floor(HIGH / step));
  let best = 0;
  for (let i = from; i < to; i++)
    if (
      strengths[i] >= strengths[i - 1] &&
      strengths[i] > strengths[i + 1] &&
      !(best && strengths[i] <= strengths[best])
    )
      best = i; // a top, not the side of something too low to hear
  if (!best) return null;
  if (near) {
    let mine = 0;
    for (
      let i = Math.max(from, Math.round(near.hz / step) - 2);
      i <= Math.min(to - 1, Math.round(near.hz / step) + 2);
      i++
    )
      if (!mine || strengths[i] > strengths[mine]) mine = i;
    if (mine && strengths[mine] > strengths[best] * 0.8) best = mine;
  }
  if (decibels(strengths[best]) < -60) return null;
  const [a, b, c] = [-1, 0, 1].map((d) => decibels(strengths[best + d])),
    bend = a - 2 * b + c;
  return {
    hz: (best + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0)) * step,
    strength: strengths[best],
  };
}
/** The height of the picture, 0 to 1, at each of wide places across. */
export function outline(strengths, step, wide) {
  const high = (db) => Math.max(0, Math.min(1, (db - FLOOR) / (TOP - FLOOR))),
    last = strengths.length - 1;
  return Float32Array.from({ length: wide }, (_, x) => {
    const a = hzAt(x / wide) / step,
      b = hzAt((x + 1) / wide) / step;
    if (Math.floor(b) > Math.ceil(a)) {
      let most = 0;
      for (let i = Math.ceil(a); i <= Math.min(last, Math.floor(b)); i++) most = Math.max(most, strengths[i]);
      return high(decibels(most));
    }
    const i = Math.min(last - 1, Math.floor(a)),
      t = Math.min(1, a - i); // low pitches lie between two steps
    return high(decibels(strengths[i]) * (1 - t) + decibels(strengths[i + 1]) * t);
  });
}
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** The note nearest a pitch: A3. */
export function noteOf(hz) {
  const n = Math.round(69 + 12 * Math.log2(hz / MIDDLE_A));
  return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}
export const pitchText = (hz) =>
  hz < 100 ? `${hz.toFixed(1)} Hz` : hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(2)} kHz`;
