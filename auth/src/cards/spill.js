// Reading an answer that may have a whole video inside it. This server has little memory, and a clip as base64 inside JSON would be held
// several times over by JSON.parse. So the answer is read as it comes: every long text in it goes straight to a file, turned back
// into bytes, and what's left is small enough to be read as usual.
import fs from 'node:fs';

const LONG = 128 * 1024; // characters of one text before it goes to a file
const REST = 2 * 1024 * 1024; // characters of everything else

/** However much came at once, no more than this is looked at together. */
async function* inBits(body) {
  for await (const all of body) for (let i = 0; i < all.length; i += 65_536) yield all.subarray(i, i + 65_536);
}

/**
 * body: an answer's stream, or null. put(): a path for one more file. most: bytes one may have.
 * Answers { json, files: Map(what stands in the JSON → { path, size }) }. What isn't wanted of them is the caller's to delete;
 * when this throws, they're gone already. An answer that isn't JSON gives json: null.
 */
export async function readSpilling(body, put, most) {
  const files = new Map(),
    plain = new TextDecoder();
  let kept = '',
    inText = false,
    escaped = false,
    start = 0; // start: where in kept the text began that's being read
  let out = null; // { fd, path, size, left, name }: the long text on its way to a file
  const write = (last) => {
    // Google may write = and / as escapes. One cut in half waits for the rest of it.
    let text = out.left;
    out.left = '';
    const cut = last ? -1 : text.indexOf('\\', Math.max(0, text.length - 5));
    if (cut >= 0) {
      out.left = text.slice(cut);
      text = text.slice(0, cut);
    }
    text = text.replace(/\\u003d/gi, '=').replaceAll('\\/', '/');
    if (/[^\w+/=-]/.test(text)) throw new Error('a long text that isn’t a file');
    const whole = last ? text.length : text.length - (text.length % 4);
    out.left = text.slice(whole) + out.left;
    const bytes = Buffer.from(text.slice(0, whole), 'base64');
    out.size += bytes.length;
    if (out.size > most) throw Object.assign(new Error('the file is too big'), { tooBig: true });
    fs.writeSync(out.fd, bytes);
  };
  try {
    for await (const piece of inBits(body || [])) {
      let text = plain.decode(piece, { stream: true });
      while (text) {
        if (out) {
          const end = text.indexOf('"');
          out.left += end < 0 ? text : text.slice(0, end);
          write(end >= 0);
          if (end < 0) break;
          fs.closeSync(out.fd);
          out.fd = null;
          files.set(out.name, { path: out.path, size: out.size });
          kept += `${out.name}"`;
          out = null;
          inText = false;
          text = text.slice(end + 1);
          continue;
        }
        let i = 0;
        for (; i < text.length; i++) {
          const c = text[i];
          if (escaped) escaped = false;
          else if (inText && c === '\\') escaped = true;
          else if (c === '"') {
            inText = !inText;
            if (inText) start = kept.length + i + 1;
          }
        }
        kept += text;
        text = '';
        if (inText && !escaped && kept.length - start > LONG) {
          const path = put();
          out = {
            fd: fs.openSync(path, 'wx', 0o600),
            path,
            size: 0,
            left: kept.slice(start),
            name: `file-${files.size}`,
          };
          kept = kept.slice(0, start);
          write(false);
        }
        if (kept.length > REST) throw new Error('the answer is too long');
      }
    }
    if (out) throw new Error('the answer broke off');
  } catch (err) {
    if (out) {
      if (out.fd !== null) fs.closeSync(out.fd);
      fs.rmSync(out.path, { force: true });
    }
    for (const f of files.values()) fs.rmSync(f.path, { force: true });
    throw err;
  }
  let json = null;
  try {
    json = JSON.parse(kept);
  } catch {
    /* not JSON */
  }
  return { json, files };
}
