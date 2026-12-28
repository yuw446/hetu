// Takes Faye's name and what's private out of the code that the Mac app carries, since anyone may download the app. By the rules of the public
// copy (../../deploy/public), so there's one list. build.sh runs it:
//   node plain.js words <the app's Contents>    writes the changed files in place, before the app is signed
//   node plain.js look <file or folder>...      stops when something private is left, in a program too
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changed, edited, privateIn } from '../../deploy/public/copy.js';
import { neutral } from '../../deploy/public/neutral.js';

/** Where the code is in the app, and where it comes from. */
const PLACES = { 'Resources/hetu': 'auth', 'Resources/pieces': 'pieces' };
/** Node itself, as nodejs.org has it: build.sh checks its hash, and its words aren't ours. */
const NODE = /(^|\/)(MacOS\/node|NODE-LICENSE)$/;

/** Every file in a folder, or the one file. */
const filesIn = (at) =>
  fs.statSync(at).isFile()
    ? [at]
    : fs
        .readdirSync(at, { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => path.join(d.parentPath ?? d.path, d.name));

/** A file of the repository as the app has it. */
export function plain(file, bytes) {
  if (bytes.includes(0)) return bytes;
  return Buffer.from(neutral(file, changed(edited(file, bytes.toString('utf8')))));
}

/** What mustn't be in the app: [text]. file: its place in the repository, when it's code that was changed; that has no Faye in it either. */
export function left(file, bytes, ours = false) {
  const found = privateIn(file, bytes).map((x) => `${file}:${x.line}: ${x.what}`);
  if (ours && /faye/i.test(file + bytes.toString('latin1'))) found.push(`${file}: Faye`);
  return found;
}

/** The repository's name for a file of the app, or ''. */
function from(at) {
  for (const [place, folder] of Object.entries(PLACES)) {
    const [, rest] = at.split(`/${place}/`);
    if (rest) return `${folder}/${rest}`;
  }
  return '';
}

export function words(contents) {
  for (const place of Object.keys(PLACES))
    for (const at of filesIn(path.join(contents, place)))
      if (!NODE.test(at)) fs.writeFileSync(at, plain(from(at), fs.readFileSync(at)));
}

export const look = (all) =>
  all
    .flatMap(filesIn)
    .filter((at) => !NODE.test(at))
    .flatMap((at) => left(from(at) || at, fs.readFileSync(at), !!from(at)));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, ...at] = process.argv.slice(2).map((x, i) => (i ? path.resolve(x) : x));
  if (what === 'words' && at.length === 1) words(at[0]);
  else if (what === 'look' && at.length) {
    const found = look(at);
    if (found.length) {
      console.error(`This isn’t for everyone to read:\n  ${found.join('\n  ')}`);
      process.exit(1);
    }
  } else {
    console.error('node plain.js words <Contents>, or node plain.js look <file or folder>...');
    process.exit(2);
  }
}
