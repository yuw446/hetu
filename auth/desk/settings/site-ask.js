// What the window for websites (site.js) asks Hetu, and how long it waits for an answer.
import { api } from '../shared/api.js';

export const FAILED = 'That didn’t work. Try again in a moment.';
const BIG = 'That’s more than Hetu takes at once, so nothing has changed there.';
/** How long a look at what would go out may take, in ms: slow, after which the window says what it waits for, and look, after which it gives up. */
export const LIMITS = { slow: 4000, look: 45000 };

/** asks: for a board, what's ticked and typed so far; it's read at each look. */
export function makeAsk({ card, board, asks, limits }) {
  /** lost: no answer from Hetu came back, so what was asked may have been done or not. Any other error is Hetu's own no. */
  const call = async (path, options) => {
    try {
      const r = await api(path, options),
        said = await r.json().catch(() => null),
        big = r.status === 413, // nginx's own answer, which has no words of Hetu's: nothing was done
        lost = !big && (!said || r.status >= 500);
      return { ...(big ? { error: BIG } : {}), ...said, ok: r.ok && !lost, lost, big };
    } catch (e) {
      const error =
        e.name === 'TimeoutError'
          ? `Hetu gave no answer in ${Math.ceil(limits.look / 1000)} seconds.`
          : 'Hetu can’t be reached. You may be offline.';
      return { ok: false, lost: true, error };
    }
  };
  /** What would go out at an address, as things are now. also: a second address that was picked for it, '' for none, null for the one it has. */
  const lookAt = (name, also = null) => {
    const signal = AbortSignal.timeout(limits.look);
    return board
      ? call('/desk/api/site/board', {
          signal,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...asks, name, ...(also === null ? {} : { also }) }),
        })
      : call(
          `/desk/api/site?card=${encodeURIComponent(card)}${name === undefined ? '' : `&name=${encodeURIComponent(name)}`}${also === null ? '' : `&also=${encodeURIComponent(also)}`}`,
          { signal },
        );
  };
  /** Have exactly the page of a look put online, or kept for a preview. to: online or preview. r: that look. */
  const send = (to, { name, hash, chosen, also }, more = {}) =>
    call(`/desk/api/site/${to}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...(board ? chosen : { card }), name, hash, also, ...more }),
    });
  return { call, lookAt, send };
}
