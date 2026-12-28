// How many runs of this card's chain wait their turn, for the card's own code: hetu.waiting. The desk says it (made-port.js), and the page of every custom card
// uses this (made-frame.js), so nothing here needs another file.

/** say(error): where a mistake in the card's code goes. */
export function makeWaits(say) {
  const fns = [];
  let now = [0, { forYes: false }];
  const call = (fn) => {
    try {
      const late = fn(now[0], { ...now[1] });
      late?.catch?.(say);
    } catch (e) {
      say(e);
    }
  };
  return {
    /** Call fn(n, { forYes }) now, and each time that changes. */
    on(fn) {
      if (typeof fn !== 'function') return say(new Error('hetu.waiting takes a function.'));
      fns.push(fn);
      call(fn);
    },
    /** The desk says how many wait. */
    are({ n, forYes }) {
      now = [n, { forYes: !!forYes }];
      fns.forEach(call);
    },
  };
}
