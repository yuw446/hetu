// What a card's page does with data saved in an older form (schema.js). Only the page of a card whose code states what it saves has this: src/custom/saved-part.js puts it in, with fits.js and
// schema.js ahead of it. It runs wherever the card's page does, so a look at an older save, the editor, a test and a chat all convert alike.
import { shapeOfSchema, misfit, misfitWords } from './schema.js';

const WAITS = 10_000; // ms the card's function may take

/** says: { kind, schema } from the card's code. save(data): keep it, as the card does. say(error), problem(text): tell the desk. */
export function makeConvert({ says, save, say, problem }) {
  const stated = { kind: says.kind, shape: shapeOfSchema(says.schema) };
  let fn = null,
    over = false;
  const began = new Promise((done) => {
    // The card's own scripts have run once the page is read.
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => setTimeout(done));
    else setTimeout(done);
  });
  return {
    /** hetu.convert: how older data becomes what this code saves. */
    take(f) {
      if (typeof f !== 'function') return problem('hetu.convert takes a function: older data in, new data out.');
      if (over)
        return problem(
          'hetu.convert came too late. Call it as the card’s script begins, before it waits for anything.',
        );
      fn = f;
    },
    /** The data to begin with: what was saved, or that converted, when it doesn't fit. kind: what the code that saved it called it, if known. */
    async start(was, kind) {
      const no = misfit(stated, was, kind);
      if (!no) return was;
      await began;
      over = true;
      if (!fn) {
        problem(`What it saved doesn’t fit this code: ${misfitWords(no)}. The code has no hetu.convert.`);
        return was;
      }
      let now;
      try {
        now = await Promise.race([
          fn(structuredClone(was)),
          new Promise((_, fail) => setTimeout(fail, WAITS, new Error('hetu.convert took over 10 seconds.'))),
        ]);
        now = JSON.parse(JSON.stringify(now ?? null));
      } catch (e) {
        say(e);
        return was;
      }
      // What it had stays as it is then. The card's code can still make something of it.
      const still = misfit(stated, now);
      if (now === null || still) {
        problem(
          `hetu.convert gave ${now === null ? 'nothing' : `data that doesn’t fit either: ${misfitWords(still)}`}.`,
        );
        return was;
      }
      save(now);
      return now;
    },
  };
}
