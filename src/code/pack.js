// Packs Hetu's own code for agents to read (read.js): node src/code/pack.js <repository> <new folder>. The Dockerfile runs it while the graph's image is built,
// so the running graph has the code of its own version, and neither the repository nor a way to it.
//
// Only what's in git's index: it says which files there are and the hash of each, and a file on the disk with another content is left out. So a file that only
// lies about on the server can't get in, whatever its name. The index isn't the commit: what was staged and not committed is in it, and nothing here can tell. Then rules.js says which of them may be read, and what is blanked in them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOST, blanked, hasKey, mayRead } from './rules.js';

const FILE = 0o100000,
  KIND = 0o170000;
/** The files in git's index: [{ file, id }], with the hash of what's in each. Plain files only: no links, and none that waits for a merge. */
export function indexOf(bytes) {
  const version = bytes.readUInt32BE(4);
  if (bytes.toString('latin1', 0, 4) !== 'DIRC' || ![2, 3].includes(version))
    throw new Error('git’s index has a form that isn’t known here');
  const found = [];
  let at = 12;
  for (let n = bytes.readUInt32BE(8); n; n--) {
    const mode = bytes.readUInt32BE(at + 24),
      id = bytes.toString('hex', at + 40, at + 60),
      flags = bytes.readUInt16BE(at + 60),
      name = at + 62 + (flags & 0x4000 ? 2 : 0),
      end = bytes.indexOf(0, name);
    if (end < 0) throw new Error('git’s index ends too soon');
    if ((mode & KIND) === FILE && !(flags & 0x3000)) found.push({ file: bytes.toString('utf8', name, end), id });
    at += Math.ceil((end - at + 1) / 8) * 8;
  }
  return found;
}
const idOf = (bytes) => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/** The commit that's checked out, or ''. */
export function commitOf(repo) {
  const read = (f) => fs.readFileSync(path.join(repo, '.git', f), 'utf8'),
    is = (v) => (/^[0-9a-f]{40}$/.test(v?.trim()) ? v.trim() : '');
  try {
    const head = read('HEAD').trim(),
      ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
    if (!ref || ref.includes('..')) return is(head);
    if (fs.existsSync(path.join(repo, '.git', ref))) return is(read(ref));
    return is(
      read('packed-refs')
        .split('\n')
        .find((l) => l.endsWith(` ${ref}`))
        ?.split(' ')[0],
    );
  } catch {
    return '';
  }
}

/** Answers { commit, files, left: [{ file, why }] }. */
export function pack(repo, out) {
  const files = [],
    left = [];
  for (const { file, id } of indexOf(fs.readFileSync(path.join(repo, '.git/index')))) {
    if (!mayRead(file)) continue;
    const from = path.join(repo, file),
      no = (why) => left.push({ file, why });
    const is = fs.lstatSync(from, { throwIfNoEntry: false });
    if (!is?.isFile()) {
      no('isn’t there');
      continue;
    }
    if (is.size > MOST) {
      no('is too long');
      continue;
    }
    const bytes = fs.readFileSync(from);
    if (idOf(bytes) !== id) {
      no('isn’t as git’s index has it');
      continue;
    }
    if (bytes.includes(0)) continue;
    const text = bytes.toString('utf8');
    if (hasKey(text)) {
      no('has something that looks like a key');
      continue;
    }
    const to = path.join(out, 'files', file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, blanked(text));
    files.push({ file, lines: text.replace(/\n$/, '').split('\n').length });
  }
  if (!files.length) throw new Error('there’s nothing to pack');
  const commit = commitOf(repo);
  fs.writeFileSync(path.join(out, 'list.json'), JSON.stringify({ commit, files }));
  return { commit, files, left };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [repo, out] = process.argv.slice(2).map((x) => path.resolve(x));
  fs.mkdirSync(out, { recursive: true });
  try {
    const { commit, files, left } = pack(repo, out);
    console.log(`Hetu's code for agents: ${files.length} files of ${commit.slice(0, 8) || 'an unknown commit'}.`);
    for (const x of left) console.log(`  left out: ${x.file} ${x.why}`);
  } catch (e) {
    // The graph runs without it, and then doesn't offer the tool. An update never fails for this.
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out);
    console.error(`Hetu's code can't be read by agents in this image: ${e.message}`);
  }
}
