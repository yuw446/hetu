// The desk's files, kept in memory with their compressed copies and the name of the whole set (its version). Opening Hetu for the first
// time after a release asks for some two hundred of them at once, so nothing is read, hashed or compressed again for each one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { MADE_SCRIPTS, scriptOf } from '../basics/basics.js';
import { CARD_STYLES, STYLES, joinCardStyles, joinStyles } from './styles.js';
import { brotli } from './web.js';

const LOOK = 500; // ms between looks at the disk: a file changes there only while someone works on Hetu

/** dir: the desk's folder; names: its files that are sent, from there. */
export function keepDesk(dir, names) {
  const files = [...names].sort(),
    joins = { 'desk.css': [STYLES, joinStyles], 'guide/card.css': [CARD_STYLES, joinCardStyles] },
    onDisk = files.flatMap((f) => joins[f]?.[0] ?? MADE_SCRIPTS[f] ?? f);
  let of = '',
    looked = -Infinity,
    now = null; // { version, bodies, small }
  const read = (f) => {
    if (joins[f]) return Buffer.from(joins[f][1]());
    if (MADE_SCRIPTS[f]) return Buffer.from(scriptOf(fs.readFileSync(path.join(dir, MADE_SCRIPTS[f]), 'utf8')));
    return fs.readFileSync(path.join(dir, f));
  };
  /** The set as it is on disk. Its version and its files always belong together: a browser keeps what it gets under that version for good. */
  function present() {
    if (now && performance.now() - looked < LOOK) return now;
    const is = onDisk
      .map((f) => {
        const { mtimeMs, size } = fs.statSync(path.join(dir, f));
        return `${mtimeMs} ${size}`;
      })
      .join();
    if (is !== of) {
      const h = crypto.createHash('sha256'),
        bodies = new Map(files.map((f) => [f, read(f)]));
      for (const [f, body] of bodies) h.update(`/desk/${f}`).update(body);
      now = { version: h.digest('hex').slice(0, 12), bodies, small: new Map() };
      of = is;
    }
    looked = performance.now();
    return now;
  }
  /** Compressed once: a quarter of the size, which on a phone is most of the wait. */
  function small(f, set) {
    if (!set.small.has(f)) {
      const body = set.bodies.get(f),
        made = brotli(body, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length },
        });
      made.catch(() => set.small.delete(f));
      set.small.set(f, made);
    }
    return set.small.get(f);
  }
  return {
    version: () => present().version,
    body: (f) => present().bodies.get(f),
    /** One file, all of one moment: { version, body, small() }. */
    file(f) {
      const set = present();
      return { version: set.version, body: set.bodies.get(f), small: () => small(f, set) };
    },
    /** Compresses them all, those in first before the others, one at a time so that whoever asks for something meanwhile isn't held up. */
    async warm(first = []) {
      const set = present();
      for (const f of new Set([...first, ...files])) await small(f, set);
    },
  };
}
