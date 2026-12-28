// The clock and the dice of a card while one of its kept tests runs (kept-tests.js), so that what it gives out is the same each time. It goes into the sealed
// page ahead of the card's code, and into its data part, and nowhere else: the desk's own clock and the server's are never touched.
//
// The clock begins at a set moment and goes on at its real pace, since a card that waits a second has to see one go by. A test is recorded with the first of
// PINS and again with the second. What differs between the two comes from the time or from chance, so it isn't compared (kept-judge.js).

/** Runs in the page. at: when the clock begins, in ms. seed: where the dice begin. */
/* c8 ignore start */
function pin(at, seed) {
  const Real = Date,
    began = performance.now(),
    now = () => Math.floor(at + performance.now() - began);
  const Pinned = new Proxy(Real, {
    construct: (T, args, N) => Reflect.construct(T, args.length ? args : [now()], N === Pinned ? T : N),
    apply: () => new Real(now()).toString(),
  });
  Real.now = now;
  Real.prototype.constructor = Pinned;
  globalThis.Date = Pinned;
  let s = seed >>> 0;
  const roll = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Math.random = roll;
  const bytes = (n) => Uint8Array.from({ length: n }, () => Math.floor(roll() * 256));
  try {
    Object.defineProperty(Crypto.prototype, 'getRandomValues', {
      configurable: true,
      value: (into) => {
        new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(bytes(into.byteLength));
        return into;
      },
    });
    Object.defineProperty(Crypto.prototype, 'randomUUID', {
      configurable: true,
      value: () => {
        const b = bytes(16);
        b[6] = (b[6] & 15) | 64;
        b[8] = (b[8] & 63) | 128;
        return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
      },
    });
  } catch {}
}
/* c8 ignore stop */

const TEXT = String(pin).replace(/\s*\n\s*/g, ' ');
const pinOf = (at, seed) => `(${TEXT})(${at},${seed});`;
/** Each as text to put into a page, on one line, so that the lines of the card's own code keep their numbers. */
export const PINS = [pinOf(Date.UTC(2026, 0, 15, 17), 1), pinOf(Date.UTC(2031, 7, 9, 3, 23, 45), 987654321)];
