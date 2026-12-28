// The boards as this browser keeps them for when there's no connection. Each board comes with how it was last saved (base), which is nearly
// always the same as how it is, so that's said and not written out twice: a browser gives a site about 5 million characters in all.

/** The boards, to be kept. */
export const forKeeping = (boards) =>
  boards.map((b) => {
    const { base, ...rest } = b;
    return base && JSON.stringify(base) === JSON.stringify(b.layout) ? { ...rest, saved: true } : b;
  });
/** The boards again, from what was kept, also by a page from before `saved`. */
export const fromKept = (boards) =>
  (Array.isArray(boards) ? boards : []).map(({ saved, ...b }) =>
    saved ? { ...b, base: structuredClone(b.layout) } : b,
  );

/** Keep what `text(boards)` makes of them. When they don't all fit, those with unsent changes and the open one are kept, since the server has the others. Throws when not even those fit. */
export function keepBoards(put, text, { boards, unsent, open }) {
  try {
    put(text(forKeeping(boards)));
  } catch (err) {
    const few = boards.filter((b) => b.id === open || unsent.has(b.id));
    if (few.length === boards.length) throw err;
    put(text(forKeeping(few)));
  }
}
