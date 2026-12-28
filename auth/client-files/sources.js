// One hash of everything the client is built from. Run by itself, it writes BUILT.json: that hash, one of the rules for its words, and one for each
// built file. A test compares the first two, so a changed client can't be merged with the old files' hashes. The server checks the others.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function sources() {
  const all = crypto.createHash('sha256');
  for (const dir of ['client-go', 'client-mac', 'client-front', 'client-front/page', 'client-front/win']) {
    const at = new URL(`../${dir}/`, import.meta.url);
    for (const f of fs
      .readdirSync(at, { withFileTypes: true })
      .filter((x) => x.isFile() && !/^\.|\.md$|_test\.go$/.test(x.name))
      .map((x) => x.name)
      .sort())
      all.update(`${dir}/${f}\0`).update(crypto.hash('sha256', fs.readFileSync(new URL(f, at))));
  }
  return all.digest('hex');
}
/** One hash of the rules that change the words of the code in the Mac app (../client-mac/plain.js), or '' in the public copy, which hasn't got them. That copy is known by having no .github/workflows either: here it's an error when they're missing. */
export function words() {
  const at = new URL('../../deploy/public/', import.meta.url);
  if (!fs.existsSync(at) && !fs.existsSync(new URL('../../.github/workflows/', import.meta.url))) return '';
  const all = crypto.createHash('sha256');
  for (const f of ['copy.js', 'edits.js', 'neutral.js', 'rules.js'])
    all.update(`${f}\0`).update(crypto.hash('sha256', fs.readFileSync(new URL(f, at))));
  return all.digest('hex');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = new URL('./', import.meta.url),
    files = {};
  for (const f of [
    'Hetu-Client.dmg',
    'Hetu-Client-App.exe',
    'hetu-client.exe',
    'hetu-client-linux-x64',
    'hetu-client-linux-arm64',
  ])
    files[f] = crypto.hash('sha256', fs.readFileSync(new URL(f, here)));
  fs.writeFileSync(
    new URL('BUILT.json', here),
    `${JSON.stringify({ sources: sources(), words: words(), files }, null, 2)}\n`,
  );
}
