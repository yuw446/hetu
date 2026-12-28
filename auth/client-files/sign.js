// Signs an update of an app: node sign.js mac-arm64|windows-x64 <sha256> <file>, with the private key (PEM) in UPDATE_KEY. It writes the file of UPDATES. Only GitHub runs
// it, on main, for a file that GitHub built itself and that is the one in BUILT.json: see "Updates" in README.md. The app reads the text in
// ../client-go/update.go. --by-the-old-spare is for the day the first key is lost: that key isn't in the new list any more.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { versionIn } from '../client-front/win/stamp.js';

/** Which file is an update for which system, and where its signature goes. The text names the system, so no app takes another's. */
export const UPDATES = {
  'mac-arm64': { app: 'Hetu-Client.dmg', note: 'UPDATE.json' },
  'windows-x64': { app: 'Hetu-Client-App.exe', note: 'UPDATE-windows.json' },
};
/** The public keys the app has, as in ../client-go/update-keys.txt. */
export const publicKeys = (list) =>
  list
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => crypto.createPublicKey({ key: Buffer.from(l, 'base64'), format: 'der', type: 'spki' }));

export const updateText = ({ system, version, day, size, hash }) =>
  `hetu-client-update 1\n${system}\n${version}\n${day}\n${size}\n${hash}\n`;

export function signUpdate({ system, hash, size, version, inside, day, files, key, keys }) {
  if (!Object.hasOwn(UPDATES, system)) throw new Error(`There are no updates for ${system}.`);
  if (!/^[0-9a-f]{64}$/.test(hash) || hash !== files[UPDATES[system].app])
    throw new Error('GitHub’s own build isn’t the file in BUILT.json, so it wasn’t signed.');
  if (!/^(0|[1-9]\d{0,3})(\.(0|[1-9]\d{0,3})){2}$/.test(version))
    throw new Error(`${version} isn’t a version the app can read.`);
  if (system === 'windows-x64' && inside !== version)
    throw new Error(`That program says it’s ${inside}, not ${version}.`);
  if (!Number.isInteger(size) || size < 1 || size > 200 * 2 ** 20) throw new Error('The app takes 200 MB at most.');
  const text = updateText({ system, version, day, size, hash }),
    sig = crypto.sign('sha256', Buffer.from(text), key);
  if (keys && !keys.some((k) => crypto.verify('sha256', Buffer.from(text), k, sig)))
    throw new Error('HETU_UPDATE_KEY isn’t the private half of a key in client-go/update-keys.txt.');
  return { text, sig: sig.toString('base64') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const [system, hash, file, how] = process.argv.slice(2);
  const program = fs.readFileSync(file);
  if (crypto.hash('sha256', program) !== hash) throw new Error('That isn’t the file GitHub built.');
  const update = signUpdate({
    system,
    hash,
    size: program.length,
    inside: system === 'windows-x64' ? versionIn(program) : undefined,
    version: read('VERSION').trim(),
    day: new Date().toISOString().slice(0, 10),
    files: JSON.parse(read('BUILT.json')).files,
    key: process.env.UPDATE_KEY,
    keys: how === '--by-the-old-spare' ? null : publicKeys(read('../client-go/update-keys.txt')),
  });
  fs.writeFileSync(new URL(UPDATES[system].note, import.meta.url), `${JSON.stringify(update)}\n`);
}
