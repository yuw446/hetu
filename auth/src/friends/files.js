// The cleaned pictures, videos and sounds that friends look at (results.js), on disk and not in memory: Hetu has 256 MB in all, and each can have 32.
//   - One at a time is read and cleaned, whoever asks, and its memory is given back at once: Node would keep several for a while.
//   - Beside each is a line that says what it is. So after a restart boards that stay shared are opened again without reading a file.
//   - One that no board shows goes within an hour. There's one limit for everybody together.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const HOUR = 3_600_000,
  JUST = 60_000, // asked for a moment ago: a board that's being shared may be about to show it
  MOST = 1 << 30,
  CLEANED = 1; // another number when bare.js or bare-media.js leaves out more: then all are made again
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');

/** Give back the memory of a large one. Small ones share theirs with others. */
const letGo = (b) => void (b?.buffer.byteLength > 1 << 20 && b.buffer.transfer(0));

/** dir: a folder of its own, or '' where there is none. most: bytes, all together. */
export function makeFiles({ dir = '', most = MOST, now = Date.now }) {
  const known = new Map(), // name → { type, size, is }, or { no: true } for one that can't be cleaned
    asked = new Map(), // name → when it was last asked for
    began = now();
  let line = Promise.resolve(),
    swept = began;
  const at = (name) => path.join(dir, name),
    gone = (name) => (
      known.delete(name),
      asked.delete(name),
      // What it is goes first: without that line the file counts as not there.
      fs.rm(at(`${name}.json`), { force: true }).then(() => fs.rm(at(name), { force: true }))
    );
  /** Do this once all that was asked before is done. */
  const inTurn = (fn) => {
    const mine = line.then(fn);
    line = mine.catch(() => {});
    return mine;
  };
  async function find(name) {
    if (known.has(name)) return known.get(name);
    try {
      const is = JSON.parse(await fs.readFile(at(`${name}.json`), 'utf8'));
      if (!is.no && (await fs.stat(at(name))).size !== is.size) return null;
      known.set(name, is);
      return is;
    } catch {
      return null;
    }
  }
  async function write(name, is, bytes) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (bytes) await fs.writeFile(at(name), bytes, { mode: 0o600 });
    await fs.writeFile(at(`${name}.json`), JSON.stringify(is), { mode: 0o600 });
    known.set(name, is);
  }
  /** Those on disk: name → bytes. */
  async function all() {
    const names = (await fs.readdir(dir).catch(() => [])).map((x) => x.replace(/\.json$/, '')),
      sizes = new Map();
    for (const name of new Set(names)) sizes.set(name, (await fs.stat(at(name)).catch(() => null))?.size || 0);
    return sizes;
  }
  let used = new Set();
  /** Delete those that nobody shows and that weren't asked for in this time. */
  async function clear(rest) {
    for (const name of (await all()).keys())
      if (!used.has(name) && now() - (asked.get(name) ?? began) >= rest) await gone(name);
  }
  /** Room for so many bytes more, after deleting what isn't shown, if need be. */
  async function room(bytes) {
    const fits = async () => [...(await all()).values()].reduce((n, x) => n + x, bytes) <= most;
    if (await fits()) return true;
    await clear(JUST);
    return fits();
  }
  const given = (name, is) =>
    is.no ? { no: true } : { is: is.is, file: { name, path: at(name), size: is.size, kind: is.type } };

  return {
    /** The cleaned file for this key: { is, file: { name, path, size, kind } }, is being a name for its very bytes. get(): the bytes as they are, for this alone, or null. clean(bytes): { bytes, type }, or null. { no: true } when it can't be cleaned, { full: true } without room, null when it can't be read just now. */
    async of(key, get, clean) {
      if (!dir) return null;
      const name = sha(`${CLEANED} ${key}`).slice(0, 32);
      asked.set(name, now());
      const had = await find(name);
      if (had) return given(name, had);
      return inTurn(async () => {
        const since = await find(name); // somebody before in the line asked for the same
        if (since) return given(name, since);
        const raw = await get();
        if (!raw) return null;
        let got = null;
        try {
          got = clean(raw);
          if (got && !(await room(got.bytes.length))) return { full: true };
          const is = got ? { type: got.type, size: got.bytes.length, is: sha(got.bytes).slice(0, 16) } : { no: true };
          await write(name, is, got?.bytes);
          return given(name, is);
        } finally {
          letGo(raw);
          letGo(got?.bytes);
        }
      });
    },
    inTurn,
    /** names: of the files that are shown now. Once in a while the others go. */
    sweep(names) {
      used = new Set(names);
      if (!dir || now() - swept < HOUR / 6) return line;
      swept = now();
      return inTurn(() => clear(HOUR)).catch(() => {});
    },
  };
}
