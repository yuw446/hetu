// Asks for a file of the desk's when it's needed (parts.js), a few times over a bad connection.
import { OPEN } from './api.js';

const TRIES = 3,
  PATIENCE = 20_000; // ms for one file: on a bad connection a request may never be answered
export const wait = (ms) => new Promise((go) => setTimeout(go, ms));

/** A release came while this page was open: its files don't belong with the ones that are here. */
export class Updated extends Error {}

/** withIt(name): the files that are asked for together with it. Answers get(name). */
export function makeGet(withIt) {
  const files = new Map(); // a file's name → the module, coming or here
  let asked = 0;
  async function bring(name) {
    for (let n = 1; ; n++) {
      try {
        // Safari remembers a module that was refused and never asks again, so ask for the files first, and import what came.
        if (!OPEN)
          await Promise.all(
            [name, ...withIt(name)].map(async (f) => {
              const r = await fetch(new URL(`../${f}`, import.meta.url), { signal: AbortSignal.timeout(PATIENCE) });
              await r.arrayBuffer();
              if (!r.ok) throw new Error(`${f}: ${r.status}`);
              if (!/immutable/.test(r.headers.get('cache-control') || '')) throw new Updated(f);
            }),
          );
        // The board without a sign-in may not fetch (src/system/open.js): there, another address is a new try.
        return await import(OPEN && asked ? `../${name}?again=${asked}` : `../${name}`);
      } catch (e) {
        if (e instanceof Updated || n >= TRIES) throw e;
        asked++;
        await wait(1500 * n);
      }
    }
  }
  /** A file of the desk's, as a module. */
  return function get(name) {
    if (!files.has(name))
      files.set(
        name,
        bring(name).catch((e) => {
          files.delete(name);
          throw e;
        }),
      );
    return files.get(name);
  };
}
