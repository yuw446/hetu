// What the cords of a board carry now, for the Claude Code that looks for a fault along them (agents/neighbours.js). Only an open page knows: numbers
// and most texts never reach this server by themselves. So, as with what's in view (view.js), the page hears of a question with its usual look for
// changes and answers once, for the cords that were asked about. Nothing of it is kept. desk/boards/cord-values.js is the page's part.
import crypto from 'node:crypto';

const OPEN = 12_000,
  WAIT = 9000; // ms: a page looks every 4 seconds, and listens to numbers for one
export const MOST = 24; // cords in one question
const TEXT = 4000,
  CORD = ['from', 'out', 'to', 'in'];
const num = (v) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null);

export function makeCordValues({ now = Date.now, wait = WAIT } = {}) {
  const people = new Map(); // email → { seenAt, asks: Map(id → { board, cords, done }) }
  const of = (email) => {
    const e = String(email).toLowerCase();
    if (!people.has(e)) people.set(e, { seenAt: -Infinity, asks: new Map() });
    return people.get(e);
  };
  /** An open page looks for changes. Answers what it should tell, or null. */
  function heard(email) {
    const P = of(email);
    P.seenAt = now();
    return P.asks.size ? [...P.asks].map(([id, a]) => ({ id, board: a.board, cords: a.cords })) : null;
  }
  /** What the page says: values, one for each cord that was asked about, in that order. */
  function tell(email, b) {
    const a = typeof b?.id === 'string' && of(email).asks.get(b.id);
    if (!a) return { status: 200 }; // too late, or another page was first
    if (!Array.isArray(b.values) || b.values.length !== a.cords.length)
      return { status: 400, error: 'Those aren’t its values.' };
    a.done(
      b.values.map((v) => {
        if (typeof v?.text === 'string')
          return { text: v.text.slice(0, TEXT), length: Number.isInteger(v.length) ? v.length : v.text.length };
        if (v && 'number' in v) {
          const [from, to] = Array.isArray(v.moves) ? v.moves.map(num) : [];
          return { number: num(v.number), ...(from !== null && to !== null && from < to ? { moves: [from, to] } : {}) };
        }
        return null;
      }),
    );
    return { status: 200 };
  }
  /** Ask the open page. Answers a value or null for each cord, or null when no page has the board open. */
  function ask(email, board, cords) {
    const P = of(email);
    if (now() - P.seenAt >= OPEN) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = crypto.randomBytes(8).toString('hex'),
        done = (values) => {
          clearTimeout(timer);
          P.asks.delete(id);
          resolve(values);
        },
        timer = setTimeout(done, wait, null);
      P.asks.set(id, { board, cords: cords.map((c) => Object.fromEntries(CORD.map((k) => [k, c[k]]))), done });
    });
  }
  return { MOST, heard, tell, ask };
}
