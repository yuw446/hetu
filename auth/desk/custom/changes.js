// What a card saved can change from outside its code: by Undo, or on another page. Its code hears that by hetu.changed, and else the card starts again. The page of
// every custom card uses this (made-frame.js), so nothing here needs another file. The desk's side is `tellSaved` in made-saved.js.

/** say(error): where a mistake in the card's code goes. post(message): to the desk. */
export function makeChanges(say, post) {
  const fns = [];
  return {
    /** Call fn(saved) each time that happens. */
    on(fn) {
      if (typeof fn !== 'function') return say(new Error('hetu.changed takes a function.'));
      if (!fns.length) post({ hears: 'changed' });
      fns.push(fn);
    },
    /** The desk says so. It then hears whether all went well (took): what the card saved before that is of the old state. */
    came(n, saved) {
      let ok = fns.length > 0;
      for (const fn of fns) {
        try {
          const late = fn(structuredClone(saved));
          late?.catch?.(say);
        } catch (e) {
          ok = false;
          say(e);
        }
      }
      post({ took: { n, ok } });
    },
  };
}
