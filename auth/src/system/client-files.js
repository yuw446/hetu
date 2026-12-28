// The Hetu client's files that Settings offers for download, their version, and the signed updates of the Mac and Windows apps. What a paired computer does is in clients.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..', 'client-files');
/** What Settings offers for download. The files aren't in this repository's main branch, only their hashes: see ../client-files/README.md. */
export const CLIENT_FILES = [
  'Hetu-Client.dmg',
  'Hetu-Client-App.exe',
  'hetu-client.exe',
  'hetu-client-linux-x64',
  'hetu-client-linux-arm64',
];
const checked = new Map();
/** A file's SHA-256, read a piece at a time: the Mac app is 55 MB, and this server has little memory. */
function hashOf(at) {
  const all = crypto.createHash('sha256'),
    piece = Buffer.allocUnsafe(1 << 20),
    fd = fs.openSync(at);
  try {
    for (let n; (n = fs.readSync(fd, piece)) > 0;) all.update(piece.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return all.digest('hex');
}
/** Where one of them is, or null when there's no such file, or it isn't the one that was built from this version of the client. */
export function clientFile(name, dir = FILES) {
  if (!CLIENT_FILES.includes(name)) return null;
  const at = path.join(dir, name);
  try {
    const key = `${at} ${fs.statSync(at).mtimeMs}`;
    if (!checked.has(key))
      checked.set(key, JSON.parse(fs.readFileSync(path.join(dir, 'BUILT.json'), 'utf8')).files[name] === hashOf(at));
    return checked.get(key) ? at : null;
  } catch {
    return null;
  }
}
/** Each system's update: its name in the signed text, the app, and the file with the signature. The same as in ../../client-files/sign.js. */
export const UPDATES = {
  mac: { name: 'mac-arm64', app: 'Hetu-Client.dmg', note: 'UPDATE.json' },
  windows: { name: 'windows-x64', app: 'Hetu-Client-App.exe', note: 'UPDATE-windows.json' },
};
/** The one for a computer, by the system it told when it was paired. */
export const updateFor = (system) => (/windows/i.test(system) ? UPDATES.windows : UPDATES.mac);
/**
 * The app's update as GitHub signed it, { text, sig }, or null when there's none for the file that is here. The app checks the signature
 * itself (../client-go/update.go); this only saves it from asking for something that can't be right.
 */
export function clientUpdate(dir = FILES, { name, app, note } = UPDATES.mac) {
  try {
    const { text, sig } = JSON.parse(fs.readFileSync(path.join(dir, note), 'utf8'));
    const built = JSON.parse(fs.readFileSync(path.join(dir, 'BUILT.json'), 'utf8')).files[app];
    return typeof text === 'string' &&
      typeof sig === 'string' &&
      text.length < 400 &&
      sig.length < 200 &&
      text.startsWith(`hetu-client-update 1\n${name}\n`) &&
      text.endsWith(`\n${built}\n`) &&
      clientFile(app, dir)
      ? { text, sig }
      : null;
  } catch {
    return null;
  }
}
/** Send a system's app. It's read from the disk in pieces. over(): called once it's sent, or whoever asked is gone. name: what a browser saves it as. */
export function sendUpdateFile(res, over, dir = FILES, { app } = UPDATES.mac, name = '') {
  const at = path.join(dir, app);
  res.on('close', over);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': fs.statSync(at).size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}),
  });
  const file = fs.createReadStream(at).on('error', () => res.destroy());
  res.on('close', () => file.destroy());
  file.pipe(res);
}
export const clientVersion = () => fs.readFileSync(path.join(FILES, 'VERSION'), 'utf8').trim();
/** The version to offer a computer of this system. None on Windows while its app isn't here: the download would put the client for a terminal in the app's place. */
export const versionFor = (system, dir = FILES) =>
  /windows/i.test(system) && !clientFile('Hetu-Client-App.exe', dir) ? '' : clientVersion();

const UPDATES_A_DAY = 10; // 55 MB each, for one computer
/** Send its system's app to a computer (its row in clients.js) that asked for it: one at a time, and a few a day. */
export function makeSendUpdate(now) {
  const fetched = new Map(); // computer → { times, now }: when it fetched an update in the last day, and whether it is just now
  return function sendUpdate(row, res, dir = FILES) {
    const update = updateFor(row.system);
    if (!clientUpdate(dir, update)) return { status: 404, error: 'There’s no signed update here.' };
    const f = fetched.get(row.id) || { times: [], now: false };
    f.times = f.times.filter((t) => t > now() - 24 * 3600_000);
    if (f.now || f.times.length >= UPDATES_A_DAY)
      return { status: 429, error: 'This computer fetched it too often today.' };
    f.times.push(now());
    f.now = true;
    fetched.set(row.id, f);
    sendUpdateFile(res, () => (f.now = false), dir, update);
    return null;
  };
}
