// Four drums made in code, for a Sample card to start from (synth.js). They are plain numbers and nobody's recordings.
const TAU = 2 * Math.PI;
/** The same noise every time, -1 to 1, so a sound is the same on every device. */
const hiss = () => {
  let n = 1;
  return () => {
    n = (n * 48271) % 2147483647;
    return n / 1073741823.5 - 1;
  };
};
const fall = (t, long) => Math.exp(-t / long);
/** Takes the low part of a sound away; f: 0 to 1, the higher the more. */
const thin = (f) => {
  let low = 0;
  return (x) => {
    low += (x - low) * f;
    return x - low;
  };
};

const MAKE = {
  // A sine that drops fast, with a tick at the front.
  kick: [
    0.45,
    () => {
      let turn = 0;
      return (t, d) => {
        turn += (48 + 170 * fall(t, 0.028)) * d;
        return Math.sin(TAU * turn) * fall(t, 0.13) + 0.25 * Math.sin(TAU * 1800 * t) * fall(t, 0.0025);
      };
    },
  ],
  // Two tones for the skin, noise for the wires.
  snare: [
    0.3,
    () => {
      const n = hiss(),
        high = thin(0.25);
      return (t) =>
        (0.5 * Math.sin(TAU * 185 * t) + 0.3 * Math.sin(TAU * 330 * t)) * fall(t, 0.045) +
        0.75 * high(n()) * fall(t, 0.07);
    },
  ],
  // Six square waves that don't fit together, with their low part taken away twice.
  hat: [
    0.14,
    () => {
      const a = thin(0.65),
        b = thin(0.65),
        n = hiss();
      return (t) =>
        b(
          a(
            [2.05, 3.08, 4.13, 5.43, 6.79, 8.21].reduce((s, f) => s + Math.sign(Math.sin(TAU * f * 1000 * t)), 0) / 6 +
              0.6 * n(),
          ),
        ) * fall(t, 0.03);
    },
  ],
  // Three short bursts and a longer one, as several hands are.
  clap: [
    0.32,
    () => {
      const n = hiss(),
        high = thin(0.12);
      return (t) => {
        const late = t < 0.033 ? fall(t % 0.011, 0.004) : fall(t - 0.033, 0.055);
        return high(n()) * late;
      };
    },
  ],
};
/** One of them: samples from -0.9 to 0.9, rate of them a second. */
export function drum(name, rate) {
  const [long, make] = MAKE[name],
    at = make(),
    out = Float32Array.from({ length: Math.round(long * rate) }, (_, i) => at(i / rate, 1 / rate));
  const top = out.reduce((m, x) => Math.max(m, Math.abs(x)), 0),
    end = Math.round(0.01 * rate);
  return out.map((x, i) => (x / top) * 0.9 * Math.min(1, (out.length - i) / end));
}
