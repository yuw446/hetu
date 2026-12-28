// What the client remembers: the Hetu it's paired with, its token, and what you share. One file, readable only by you.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function settingsFile(env = process.env, system = process.platform) {
  const home = os.homedir();
  const dir =
    env.HETU_CLIENT_HOME ||
    (system === 'darwin'
      ? path.join(home, 'Library', 'Application Support', 'Hetu client')
      : system === 'win32'
        ? path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Hetu client')
        : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'hetu-client'));
  return path.join(dir, 'client.json');
}
/** Text from elsewhere, safe to show in a terminal: without the characters that would move about in it, recolour it or hide things. */
export const plain = (text) => String(text).replace(/[^\P{C}\n]/gu, '');
const FRESH = { hetu: '', id: '', name: '', token: '', places: [], shared: [] };
export function load(file = settingsFile()) {
  try {
    return { ...FRESH, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    if (e.code === 'ENOENT') return { ...FRESH };
    throw new Error(`${file} can’t be read (${e.message}). Move it away and pair again.`);
  }
}
export function save(settings, file = settingsFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Written beside it and then moved, so a running client never reads half a file.
  const half = `${file}.${process.pid}`;
  fs.writeFileSync(half, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(half, file);
}
