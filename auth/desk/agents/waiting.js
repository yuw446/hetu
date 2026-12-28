// How many runs of a card's chain wait their turn, by the card that sets them off, as the server last said (ai.js). A Button shows it, and so may the code of
// any custom card: hetu.waiting. A card hears only of its own.
const hearing = new Map(); // a card's id → what to call, each fn(n, { forYes })
let queued = {}, // the card's id → how many wait
  held = {}; // the card's id → the card whose yes they wait for

const now = (id) => [queued[id] || 0, { forYes: !!(queued[id] && held[id]) }];

/** line and by: the server's { queued, held }. */
export function tellWaiting(line = {}, by = {}) {
  const was = new Map([...hearing.keys()].map((id) => [id, JSON.stringify(now(id))]));
  queued = line;
  held = by;
  for (const [id, fns] of hearing)
    if (JSON.stringify(now(id)) !== was.get(id)) for (const fn of [...fns]) fn(...now(id));
}
/** Call fn with how many wait now, and each time that changes. Answers what ends it. */
export function onWaiting(id, fn) {
  const fns = hearing.get(id) || new Set();
  hearing.set(id, fns.add(fn));
  fn(...now(id));
  return () => {
    fns.delete(fn);
    if (!fns.size && hearing.get(id) === fns) hearing.delete(id);
  };
}
