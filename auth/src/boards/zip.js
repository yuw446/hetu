// A folder as one .zip file.
import zlib from 'node:zlib';

const NAMES_IN_UTF8 = 0x800,
  DAY_ONE = 0x21; // Jan 1, 1980: the same files give the same zip

/** files: { 'folder/name.txt': text }. Answers a Buffer. */
export function zip(files) {
  const all = [],
    list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const path = Buffer.from(name),
      body = Buffer.from(text),
      small = zlib.deflateRawSync(body),
      facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(NAMES_IN_UTF8, 2);
    facts.writeUInt16LE(8, 4);
    facts.writeUInt16LE(DAY_ONE, 8);
    facts.writeUInt32LE(zlib.crc32(body), 10);
    facts.writeUInt32LE(small.length, 14);
    facts.writeUInt32LE(body.length, 18);
    facts.writeUInt16LE(path.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, end, path);
    const one = [Buffer.from('PK\x03\x04', 'latin1'), facts, path, small];
    all.push(...one);
    at += one.reduce((n, b) => n + b.length, 0);
  }
  const long = list.reduce((n, b) => n + b.length, 0),
    last = Buffer.alloc(22);
  last.write('PK\x05\x06', 'latin1');
  last.writeUInt16LE(Object.keys(files).length, 8);
  last.writeUInt16LE(Object.keys(files).length, 10);
  last.writeUInt32LE(long, 12);
  last.writeUInt32LE(at, 16);
  return Buffer.concat([...all, ...list, last]);
}
