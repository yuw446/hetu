// What a number did in the last seconds, for a Scope (synth.js). No page in here, so tests can run it.

import { SPANS } from '../cards/number-rules.js';

const GAP = 0.5; // seconds with nothing noted, as while the page was hidden: the line stops there and starts again

/** Notes a number as it changes. now: seconds, always going up. It remembers as long as the longest a Scope shows. */
export function makeTrace(keep = SPANS.at(-1)) {
  const notes = []; // [when, the number, or null for none]
  return {
    add(now, n) {
      notes.push([now, Number.isFinite(n) ? n : null]);
      let old = 0;
      while (old < notes.length - 1 && notes[old + 1][0] <= now - keep) old++; // the last one before that stays: the line comes in from the edge
      if (old > 200) notes.splice(0, old);
    },
    clear() {
      notes.length = 0;
    },
    /** The lines to draw for the last span seconds: [[[how far along, 0 to 1 is now, the number], …], …]. */
    lines(now, span) {
      const all = [];
      let line = null,
        before = -Infinity,
        from = notes.length;
      while (from > 0 && notes[from - 1][0] >= now - span) from--;
      for (const [at, n] of notes.slice(Math.max(0, from - 1))) {
        if (n === null || at - before > GAP) line = null;
        if (n !== null) {
          if (!line) all.push((line = []));
          line.push([1 - (now - at) / span, n]);
          before = at;
        }
      }
      return all;
    },
  };
}
/** Where to draw time lines behind it, counted back from now at the right: [[how far along, its words]]. */
export function agoMarks(span) {
  const step = { 5: 1, 10: 2, 30: 10, 60: 15 }[span] || span / 4,
    marks = [];
  for (let s = step; s < span; s += step) marks.push([1 - s / span, `−${s} s`]);
  return marks;
}
