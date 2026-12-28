// The rules of what stands at the top of the boards' bar (shelf.js), which the server keeps to as well (src/boards/pins-kept.js).

/** As many boards as can be pinned. More would push the others out of sight. */
export const MOST_PINS = 12;

/** The pinned boards after a change: { board, on, before }. before: the one it goes before, null for the end; left out, one that's there keeps its place. */
export function pinnedTo(ids, { board, on, before }) {
  if (on && before === undefined && ids.includes(board)) return ids;
  const rest = ids.filter((id) => id !== board);
  if (!on) return rest;
  const i = before == null ? -1 : rest.indexOf(before);
  return i < 0 ? [...rest, board] : [...rest.slice(0, i), board, ...rest.slice(i)];
}

/** What this page shows as pinned: what the account keeps, with what was pressed here and isn't saved yet. */
export function makePins(ids = []) {
  let kept = ids,
    turned = -Infinity; // when something was last pressed or saved here
  const waits = [];
  const list = () => waits.reduce(pinnedTo, kept);
  return {
    list,
    put(change, at) {
      waits.push(change);
      turned = at;
    },
    /** The oldest one to save, or null. */
    next: () => waits[0] || null,
    /** It was saved, and the account has these now. now: null when it was refused. */
    saved(now, at) {
      waits.shift();
      if (now) kept = now;
      turned = at;
    },
    /** What the server says. asked: when the question began; an answer older than a press here is let be. Answers whether something is different now. */
    hear(now, asked) {
      if (waits.length || asked <= turned) return false;
      const was = list().join(' ');
      kept = now;
      return list().join(' ') !== was;
    },
  };
}
