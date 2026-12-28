// The version in a Windows program's own version entry: node stamp.js <file> <version> writes it. The entry comes from rsrc_windows_amd64.syso with zeros, so
// that a new version needs no tool for it. The app compares it before an update takes its place (update.go), and ../../client-files/sign.js before it signs one.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Where the numbers of the entry begin: after VS_FIXEDFILEINFO's mark, in the section for resources alone. */
function entry(program) {
  const pe = program.readUInt32LE(0x3c),
    sections = pe + 24 + program.readUInt16LE(pe + 20);
  if (program.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('That’s no Windows program.');
  for (let i = 0; i < program.readUInt16LE(pe + 6); i++) {
    const at = sections + 40 * i;
    if (program.toString('latin1', at, at + 8) !== '.rsrc\0\0\0') continue;
    const from = program.readUInt32LE(at + 20),
      part = program.subarray(from, from + program.readUInt32LE(at + 16)),
      mark = part.indexOf(Buffer.from('bd04effe00000100', 'hex'));
    if (mark >= 0) return from + mark + 8;
  }
  throw new Error('That program has no version entry.');
}

export function versionIn(program) {
  const at = entry(program);
  return [program.readUInt16LE(at + 2), program.readUInt16LE(at), program.readUInt16LE(at + 6)].join('.');
}

export function stamp(program, version) {
  const at = entry(program),
    [major, minor, patch] = version.split('.').map(Number);
  for (const x of [at, at + 8]) {
    // the file's and the product's
    program.writeUInt16LE(minor, x);
    program.writeUInt16LE(major, x + 2);
    program.writeUInt16LE(0, x + 4);
    program.writeUInt16LE(patch, x + 6);
  }
  if (versionIn(program) !== version) throw new Error(`${version} can’t stand in the version entry.`);
  return program;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, version] = process.argv.slice(2);
  fs.writeFileSync(file, stamp(fs.readFileSync(file), version.trim()));
}
