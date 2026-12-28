// A picture's file with nothing in it but the picture: for one that goes to people outside Hetu. Programs that make pictures write the
// prompt, their settings, a place or a name into the file. Only parts known to be about the picture or its colours stay, so a kind
// of part nobody thought of goes too. The picture itself isn't touched, and nothing after its end is kept.
// The one thing said again is which way up it goes: a phone writes that beside the picture, not into it.
import { crc32 } from 'node:zlib';
import { kindOf } from './pictures.js';

const PNG = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'cICP', 'iCCP', 'sBIT']);
const WEBP = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);

/** Which way up it goes, 2 to 8, from the EXIF in a file, or 1 for as it is. */
function turned(t) {
  const little = t.toString('latin1', 0, 2) === 'II',
    two = (i) => (little ? t.readUInt16LE(i) : t.readUInt16BE(i)),
    four = (i) => (little ? t.readUInt32LE(i) : t.readUInt32BE(i));
  try {
    const at = four(4);
    for (let k = 0, n = two(at); k < n; k++)
      if (two(at + 2 + k * 12) === 0x112) {
        const way = two(at + 10 + k * 12);
        return way >= 1 && way <= 8 ? way : 1;
      }
  } catch {}
  return 1;
}
/** EXIF that says only that. */
const saying = (way) =>
  Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, way, 0, 0, 0, 0, 0, 0, 0]);

function png(b) {
  const out = [b.subarray(0, 8)];
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 12 + b.readUInt32BE(i),
      name = b.toString('latin1', i + 4, i + 8);
    if (end > b.length) return null;
    if (PNG.has(name)) out.push(b.subarray(i, end));
    if (name === 'eXIf' && turned(b.subarray(i + 8, end - 4)) > 1) {
      const part = Buffer.concat([
        Buffer.alloc(4),
        Buffer.from('eXIf'),
        saying(turned(b.subarray(i + 8, end - 4))),
        Buffer.alloc(4),
      ]);
      part.writeUInt32BE(part.length - 12);
      part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4);
      out.push(part);
    }
    if (name === 'IEND') return Buffer.concat(out);
    i = end;
  }
  return null;
}
function jpeg(b) {
  const out = [b.subarray(0, 2)];
  for (let i = 2; i + 2 <= b.length;) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1];
    if (mark === 0xff) {
      i++;
      continue;
    }
    if (mark === 0xd9) {
      out.push(b.subarray(i, i + 2));
      return Buffer.concat(out);
    }
    if (i + 4 > b.length) return null;
    let end = i + 2 + b.readUInt16BE(i + 2);
    if (end > b.length || end < i + 4) return null;
    const app = mark >= 0xe0 && mark <= 0xef,
      colours =
        (mark === 0xe2 && b.toString('latin1', i + 4, i + 16) === 'ICC_PROFILE\0') ||
        (mark === 0xee && b.toString('latin1', i + 4, i + 9) === 'Adobe');
    const way =
      mark === 0xe1 && b.toString('latin1', i + 4, i + 10) === 'Exif\0\0' ? turned(b.subarray(i + 10, end)) : 1;
    if (way > 1) out.push(Buffer.from([0xff, 0xe1, 0, 34]), Buffer.from('Exif\0\0', 'latin1'), saying(way));
    // After the start of a scan comes the picture, up to the next part. In it, ff is followed by 00 or a restart (d0 to d7).
    if (mark === 0xda)
      while (
        end + 1 < b.length &&
        !(b[end] === 0xff && b[end + 1] !== 0 && b[end + 1] !== 0xff && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))
      )
        end++;
    if (mark !== 0xfe && (!app || colours)) out.push(b.subarray(i, end));
    i = end;
  }
  return null;
}
function parts(b, from, to) {
  const out = [];
  for (let i = from; i + 8 <= to;) {
    const name = b.toString('latin1', i, i + 4),
      size = b.readUInt32LE(i + 4),
      end = i + 8 + size;
    if (end > to) return null;
    if (name === 'ANMF') {
      // one picture of a moving one: 16 bytes about it, then parts of its own
      const inner = size >= 16 ? parts(b, i + 24, end) : null;
      if (!inner) return null;
      const body = Buffer.concat([b.subarray(i + 8, i + 24), inner]),
        head = Buffer.from('ANMF\0\0\0\0', 'latin1');
      head.writeUInt32LE(body.length, 4);
      out.push(head, body);
    } else if (WEBP.has(name)) {
      const part = Buffer.from(b.subarray(i, end));
      if (name === 'VP8X') part[8] &= ~0x0c; // it says that EXIF and XMP follow
      out.push(part);
      if (size % 2) out.push(Buffer.alloc(1));
    } else if (name === 'EXIF' && out[0]?.toString('latin1', 0, 4) === 'VP8X') {
      const start = i + 8 + (b.toString('latin1', i + 8, i + 14) === 'Exif\0\0' ? 6 : 0),
        way = turned(b.subarray(start, end));
      if (way > 1) {
        out[0][8] |= 0x08;
        const head = Buffer.from('EXIF\0\0\0\0', 'latin1');
        head.writeUInt32LE(26, 4);
        out.push(head, saying(way));
      }
    }
    i = end + (size % 2);
  }
  return Buffer.concat(out);
}
function webp(b) {
  const body = parts(b, 12, Math.min(b.length, 8 + b.readUInt32LE(4)));
  if (!body?.length) return null;
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}
/** The bytes of a PNG, JPEG or WebP without anything but the picture, or null when they can't be read as one. */
export function bare(b) {
  const kind = kindOf(b);
  try {
    return kind === 'image/png' ? png(b) : kind === 'image/jpeg' ? jpeg(b) : kind === 'image/webp' ? webp(b) : null;
  } catch {
    return null;
  }
}
