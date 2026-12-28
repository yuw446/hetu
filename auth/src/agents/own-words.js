// made.js words its answers for the owner's AI. Only Hetu's own sentences are reworded, never what's on a board.
const OURS = new Set(['next', 'note', 'private', 'sensitive', 'empty', 'now']);
export const forAnyone = (t) =>
  t
    .replace(/\bFran\b/g, 'the person')
    .replace(/\b(asks?|for|tells?|lets?) them\b/gi, '$1 them')
    .replace(/(^|[.!?:] )the person/g, '$1The person');
export const reworded = (v, key = '') =>
  typeof v === 'string'
    ? OURS.has(key)
      ? forAnyone(v)
      : v
    : Array.isArray(v)
      ? v.map((x) => reworded(x))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reworded(x, k)]))
        : v;
