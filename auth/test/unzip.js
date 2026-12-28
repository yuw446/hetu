// For tests of what's saved as a .zip.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

/** The files of a zip, by its own list at the end. */
export function unzip(b) {
  const files = {};
  let at = b.readUInt32LE(b.length - 6);
  for (let n = b.readUInt16LE(b.length - 12); n; n--) {
    const long = b.readUInt32LE(at + 20),
      name = b.readUInt16LE(at + 28),
      from = b.readUInt32LE(at + 42),
      start = from + 30 + b.readUInt16LE(from + 26);
    const text = zlib.inflateRawSync(b.subarray(start, start + long));
    assert.equal(zlib.crc32(text), b.readUInt32LE(at + 16));
    files[b.toString('utf8', at + 46, at + 46 + name)] = text.toString();
    at += 46 + name;
  }
  return files;
}
