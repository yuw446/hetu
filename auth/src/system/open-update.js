// The Mac app's update for a computer that isn't paired: one with boards of its own and no account (../../home/mine.js). It asks once a day, without a token,
// and says nothing of the person or the boards. An app that couldn't ask would keep old faults for good.
//
// So anyone can fetch the app here. The file is 64 MB, so there's a limit for each address and one for all together. For that an address is remembered as a
// fingerprint, in memory only, for a day. The app says nothing of itself when it asks: what stands in an address ends up in the web server's log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { FILES, clientUpdate, sendUpdateFile } from './client-files.js';

const DAY = 24 * 3600_000,
  EACH = 3, // times a day for one address
  ALL = 100, // …and for all of them
  AT_ONCE = 4;
/** Apps up to this version hold words that aren't meant for everyone. They're only for computers that are paired. */
const NOT_OPEN = [0, 15, 27];
/** The update if it's for everyone, or null: a later version, whose build reworded its code and said by which rules (`words` in BUILT.json, ../../client-mac). */
function openOne(dir = FILES) {
  const update = clientUpdate(dir),
    v = /^hetu-client-update 1\n[a-z0-9-]+\n(\d+)\.(\d+)\.(\d+)\n/.exec(update?.text ?? ''),
    i = v ? NOT_OPEN.findIndex((n, k) => Number(v[k + 1]) !== n) : -1;
  if (i < 0 || Number(v[i + 1]) < NOT_OPEN[i]) return null;
  try {
    const { words } = JSON.parse(fs.readFileSync(path.join(dir, 'BUILT.json'), 'utf8'));
    return typeof words === 'string' && /^[0-9a-f]{64}$/.test(words) ? update : null;
  } catch {
    return null;
  }
}
/** What counts as one address: with IPv6 a home has 2^64 of them. */
export function oneAddress(ip) {
  const at = String(ip || '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(at)) return at;
  const [head, tail] = at.split('%')[0].split('::'),
    first = head ? head.split(':') : [],
    last = tail ? tail.split(':') : [];
  while (tail !== undefined && first.length + last.length < 8) first.push('0');
  return [...first, ...last]
    .slice(0, 4)
    .map((x) => parseInt(x, 16).toString(16))
    .join(':');
}

export function makeOpenUpdate({ now = Date.now, dir } = {}) {
  const salt = crypto.randomBytes(16);
  let times = [], // { who, at } of the last day
    going = []; // who is fetching it now
  return {
    /** What GitHub signed, or null: also when that app isn't for everyone. */
    about: () => openOne(dir),
    /** Send the file to whoever asks from this address. name: what a browser saves it as. Answers null, or what's wrong. */
    send(ip, res, name = '') {
      if (!openOne(dir)) return { status: 404, error: 'There’s no signed update here.' };
      const who = crypto.createHash('sha256').update(salt).update(oneAddress(ip)).digest('hex');
      times = times.filter((t) => t.at > now() - DAY);
      if (going.includes(who) || times.filter((t) => t.who === who).length >= EACH)
        return { status: 429, error: 'The app was fetched too often from here today. Try again tomorrow.' };
      if (going.length >= AT_ONCE || times.length >= ALL)
        return { status: 429, error: 'Too many are fetching the app just now. Try again later.' };
      times.push({ who, at: now() });
      setTimeout(() => (times = times.filter((t) => t.at > now() - DAY)), DAY + 1000).unref();
      going.push(who);
      sendUpdateFile(res, () => (going = going.filter((x) => x !== who)), dir, undefined, name);
      return null;
    },
  };
}
