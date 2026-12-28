// A large save of a custom card comes packed and in parts, since nginx lets 64 KB through at once. They wait here, in memory, until all have come.
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';

const unpack = promisify(gunzip);
export const MOST = 20, // parts of one save
  WAITS = 60_000,
  EACH = 3, // saves of one person that wait at once: the oldest goes for a newer one
  ALL = 16 << 20, // bytes of everyone's together
  WHOLE = 1_500_000; // bytes of one, unpacked: 200,000 characters, written as JSON twice

const bad = (error, status = 400) => ({ status, error });
export function makeParts({ now = Date.now } = {}) {
  const waiting = new Map(); // `person key` → { who, at, of, size, parts }
  const held = () => [...waiting.values()].reduce((n, x) => n + x.size, 0);
  /** One part, bytes being packed ones: { status, more: true } while others are missing, then { status, body }, or { status, error }. */
  async function take(email, key, n, of, bytes) {
    const who = String(email).toLowerCase();
    for (const [k, x] of waiting) if (now() - x.at > WAITS) waiting.delete(k);
    if (
      !/^[0-9a-f]{16}$/.test(key) ||
      !(of >= 1 && of <= MOST) ||
      !(n >= 0 && n < of) ||
      ![n, of].every(Number.isInteger)
    )
      return bad('That isn’t part of a save.');
    const k = `${who} ${key}`,
      had = waiting.get(k);
    if (had && had.of !== of) return bad('That isn’t part of the same save.');
    if (held() + bytes.length > ALL) return bad('Hetu is busy with other saves. This one is tried again.', 503);
    if (!had) {
      const mine = [...waiting].filter(([, x]) => x.who === who);
      if (mine.length >= EACH) waiting.delete(mine[0][0]);
    }
    const x = had || { who, of, at: 0, size: 0, parts: new Map() };
    x.size += bytes.length - (x.parts.get(n)?.length || 0);
    x.at = now();
    x.parts.set(n, bytes);
    waiting.set(k, x);
    if (x.parts.size < of) return { status: 200, more: true };
    waiting.delete(k);
    try {
      const whole = Buffer.concat(Array.from({ length: of }, (_, i) => x.parts.get(i)));
      return { status: 200, body: JSON.parse((await unpack(whole, { maxOutputLength: WHOLE })).toString()) };
    } catch (e) {
      return e.code === 'ERR_BUFFER_TOO_LARGE'
        ? bad('That’s more than a card can save.', 413)
        : bad('That didn’t arrive whole.');
    }
  }
  return { take };
}
