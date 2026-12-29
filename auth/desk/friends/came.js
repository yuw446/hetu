// What the cards of somebody else's board came to, on the page of who works together on it (src/friends/results.js sends it, visiting.js puts it here): { card: { text, as } or { picture }, { video } or { sound }, or null }.
// On one's own desk there's nothing in here.
let all = {};
const hears = new Set();
export const came = {
  has: (id) => Object.hasOwn(all, id),
  of: (id) => all[id] ?? null,
  /** What it gives on along a cord. */
  text: (id) => all[id]?.text ?? '',
  /** Those that are new, or all of them. */
  take(some, whole = false) {
    all = whole ? some : { ...all, ...some };
    for (const f of hears) f(Object.keys(some));
  },
  onChange: (f) => void hears.add(f),
};
