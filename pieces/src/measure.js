// How wide and high a picture or video says it is, and how long a video or sound lasts, so its room on the page is kept while it
// loads. The desk works that out in the browser (auth/desk/notes/note-files.js); this is for files an agent sends. It only follows the
// lengths in a file's head, reading a little at a time and a set number of steps, and says nothing about a file it can't follow.
import fs from 'node:fs';

const STEPS = 500,
  HEAD = 64 * 1024,
  WIDEST = 100_000,
  LONGEST = 1e6; // pixels, seconds

/** type: what files.js found it to be. Answers { w, h, n }, n in whole seconds, each only when known. */
export function measure(path, type) {
  let f;
  try {
    f = fs.openSync(path, 'r');
    const size = fs.fstatSync(f).size;
    const at = (from, n) => {
      const b = Buffer.alloc(Math.max(0, Math.min(n, size - from)));
      return b.subarray(0, fs.readSync(f, b, 0, b.length, from));
    };
    const { w, h, n } =
      {
        'image/png': png,
        'image/gif': gif,
        'image/webp': webp,
        'image/jpeg': jpeg,
        'video/mp4': movie,
        'video/quicktime': movie,
        'audio/mp4': movie,
      }[type]?.(at, size) || {};
    const fits = (x) => x > 0 && x <= WIDEST;
    return {
      ...(fits(w) && fits(h) ? { w: Math.round(w), h: Math.round(h) } : {}),
      ...(n > 0 && n < LONGEST ? { n: Math.max(1, Math.round(n)) } : {}),
    };
  } catch {
    return {};
  } finally {
    if (f !== undefined) fs.closeSync(f);
  }
}

const png = (at) => {
  const b = at(16, 8);
  return { w: b.readUInt32BE(0), h: b.readUInt32BE(4) };
};
const gif = (at) => {
  const b = at(6, 4);
  return { w: b.readUInt16LE(0), h: b.readUInt16LE(2) };
};
function webp(at) {
  const b = at(0, 30),
    part = b.toString('latin1', 12, 16);
  if (part === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (part === 'VP8L') {
    const n = b.readUInt32LE(21);
    return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 };
  }
  return part === 'VP8 ' ? { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : null;
}
/** A JPEG is a row of parts, each with its length. One says which way up a camera held it: from 5 on, it's shown on its side. */
function jpeg(at, size) {
  let turned = false;
  for (let i = 2, step = 0; i < size && step < STEPS; step++) {
    const b = at(i, 10);
    if (b[0] !== 0xff) return null;
    if (b[1] === 0xff) {
      i++;
      continue;
    }
    if (b[1] === 0xe1) turned ||= sideways(at(i + 4, Math.min(HEAD, b.readUInt16BE(2) - 2)));
    if (b[1] >= 0xc0 && b[1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[1])) {
      const h = b.readUInt16BE(5),
        w = b.readUInt16BE(7);
      return turned ? { w: h, h: w } : { w, h };
    }
    if (b[1] === 0xda || b[1] === 0xd9) return null;
    i += 2 + Math.max(2, b.readUInt16BE(2));
  }
  return null;
}
function sideways(b) {
  if (b.toString('latin1', 0, 6) !== 'Exif\0\0') return false;
  try {
    const t = b.subarray(6),
      little = t.toString('latin1', 0, 2) === 'II',
      two = (i) => (little ? t.readUInt16LE(i) : t.readUInt16BE(i)),
      first = little ? t.readUInt32LE(4) : t.readUInt32BE(4);
    for (let k = 0, n = Math.min(two(first), STEPS); k < n; k++)
      if (two(first + 2 + k * 12) === 0x0112) {
        const way = two(first + 10 + k * 12);
        return way >= 5 && way <= 8;
      }
  } catch {
    /* cut short */
  }
  return false;
}
/** An MP4 or MOV is boxes in boxes. moov has the length (mvhd) and, for each track, its size on the page and how it's turned (tkhd). */
function movie(at, size) {
  const out = {};
  let steps = 0;
  const walk = (from, to, see) => {
    for (let i = from; i + 8 <= to && steps++ < STEPS;) {
      const b = at(i, 16);
      let n = b.readUInt32BE(0),
        head = 8;
      if (n === 1) {
        n = Number(b.readBigUInt64BE(8));
        head = 16;
      } else if (n === 0) n = to - i;
      if (!(n >= head) || i + n > to) return;
      see(b.toString('latin1', 4, 8), i + head, i + n);
      i += n;
    }
  };
  walk(0, size, (kind, a, z) => {
    if (kind === 'moov')
      walk(a, z, (kind2, a2, z2) => {
        if (kind2 === 'mvhd') {
          const b = at(a2, 32),
            long = b[0] === 1;
          out.n = long ? Number(b.readBigUInt64BE(24)) / b.readUInt32BE(20) : b.readUInt32BE(16) / b.readUInt32BE(12);
        }
        if (kind2 === 'trak')
          walk(a2, z2, (kind3, a3) => {
            if (kind3 !== 'tkhd' || out.w) return;
            const b = at(a3, 96),
              m = b[0] === 1 ? 52 : 40,
              w = b.readUInt32BE(m + 36) / 65536,
              h = b.readUInt32BE(m + 40) / 65536;
            if (w && h)
              Object.assign(out, b.readInt32BE(m) === 0 && b.readInt32BE(m + 16) === 0 ? { w: h, h: w } : { w, h });
          });
      });
  });
  return out;
}
