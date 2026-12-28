// How long Hetu waits for a computer to say that it has a job, and what it says when that didn't come (clients.js).
//
// A computer is only blamed for its own silence. While this server was held up, what a computer said may lie here unread, so that time doesn't
// count. And one that says something else meanwhile, such as the rest of a big picture, is there: what it says goes one after another, so the
// word about a new job may stand behind that.
const STEP = 1000, // how often to look
  MOST = 120_000; // the longest it may take in all, however much of it doesn't count

/** signs(computer): a number that changes each time the computer is heard. */
export function makeSilence({ signs, most = MOST }) {
  /**
   * Wait for a computer to take a job, ms long. over(message, asleep): it didn't. asleep: nothing at all was heard from it. Answers what ends the waiting.
   */
  return function silence({ id, name }, ms, over) {
    const step = Math.min(STEP, ms / 4),
      began = performance.now();
    let last = began,
      counted = 0,
      held = 0,
      sign = signs(id),
      there = false;
    const timer = setInterval(() => {
      const at = performance.now(),
        went = at - last,
        counts = Math.min(went, step * 2);
      last = at;
      held += went - counts;
      counted += counts;
      if (signs(id) !== sign) {
        sign = signs(id);
        there = true;
        counted = 0;
      }
      if (counted < ms && at - began < ms + most) return;
      clearInterval(timer);
      if (there) over(`“${name}” is connected, but was too busy to start this. Try again in a moment.`, false);
      else if (held > ms)
        over('Hetu’s server was too slow just now, so this didn’t start. Try again in a moment.', false);
      else over(`${name} didn’t respond. It may have gone to sleep.`, true);
    }, step);
    return () => clearInterval(timer);
  };
}
