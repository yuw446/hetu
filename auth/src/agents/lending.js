// Sending a kept picture (pictures.js) to whoever is to look at it or start from it. This server has little memory, and a picture is
// held several times over by the time it's inside a request: so one goes out at a time, for all boards together, read from its file bit by bit.
import crypto from 'node:crypto';
import fs from 'node:fs';

/** A line where one waits for the one before. Call it to wait for your turn, for as long as signal lets you; it answers what to call when you're done. */
export function makeLine() {
  let last = Promise.resolve();
  return async (signal) => {
    const before = last,
      mine = Promise.withResolvers();
    last = before.then(() => mine.promise); // one that gives up still lets the next in only after those before it
    let leave;
    try {
      signal.throwIfAborted();
      await Promise.race([
        before,
        new Promise((_, no) => {
          leave = () => no(signal.reason);
          signal.addEventListener('abort', leave, { once: true });
        }),
      ]);
    } catch (err) {
      mine.resolve();
      throw err;
    } finally {
      signal.removeEventListener('abort', leave);
    }
    return mine.resolve;
  };
}

const BIT = 48 * 1024; // a multiple of 3, so each bit is base64 by itself
/** What stands in for a picture while its request is put together: it begins like the picture's own base64, which tells its kind. */
export const standIn = (file) => `${file.starts}picture-${crypto.randomUUID()}`;
/** A request's body with the picture in place of its stand-in, as { length, bits }. sent: called when the last bit is out, or it's given up. */
export const withPicture = (text, stand, file, sent) => withPictures(text, [[stand, file]], sent);
/** The same with several, [[stand-in, file]], each in the text once and in this order. They're read one after another. */
export function withPictures(text, files, sent = () => {}) {
  const between = [];
  let left = text;
  for (const [stand] of files) {
    const [a, b, more] = left.split(stand);
    if (b === undefined || more !== undefined) throw new Error('a picture goes into a request once');
    between.push(Buffer.from(a));
    left = b;
  }
  const tail = Buffer.from(left);
  async function* bits() {
    try {
      for (const [i, [, file]] of files.entries()) {
        yield between[i];
        let rest = Buffer.alloc(0);
        for await (const x of fs.createReadStream(file.path, { highWaterMark: BIT })) {
          const all = rest.length ? Buffer.concat([rest, x]) : x,
            whole = all.length - (all.length % 3);
          rest = Buffer.from(all.subarray(whole));
          if (whole) yield Buffer.from(all.toString('base64', 0, whole));
        }
        if (rest.length) yield Buffer.from(rest.toString('base64'));
      }
      yield tail;
    } finally {
      sent();
    }
  }
  return {
    length:
      between.reduce((n, b) => n + b.length, tail.length) +
      files.reduce((n, [, f]) => n + 4 * Math.ceil(f.size / 3), 0),
    bits: bits(),
  };
}
