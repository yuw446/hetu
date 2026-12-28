// What answers a request, or reads one: for server.js and routes/.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import crypto from 'node:crypto';
import { rangeOf } from '../cards/shots.js';
import { GUARD } from '../cards/files.js';

/** What a run of addresses (routes/) answers when the request isn't for one of its own. Anything else, also nothing: it's answered. */
export const NEXT = Symbol('next');
/** A page with the one script that asks for a passkey (desk/custom/check-page.js). */
export const CONFIRM_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
export const brotli = promisify(zlib.brotliCompress),
  zip = promisify(zlib.gzip),
  unzip = promisify(zlib.gunzip);
export const NOT_THERE = 'Do this in your browser. Hetu Room can’t confirm that it’s you.';
export class Http extends Error {
  constructor(status, message, more = {}) {
    super(message);
    this.status = status;
    this.more = more;
  }
}

export const MAX_BODY = 64 * 1024,
  MAX_INTO = 512 * 1024; // MAX_INTO: the names of a part's files, which can be thousands
export function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new Http(413, 'Too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(undefined);
      const text = Buffer.concat(chunks).toString('utf8');
      if (/application\/x-www-form-urlencoded/i.test(req.headers['content-type'] || ''))
        return resolve(Object.fromEntries(new URLSearchParams(text)));
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Http(400, 'Bad JSON'));
      }
    });
    req.on('error', reject);
  });
}
// A body passed on as it is (the desk's notes, which can be longer than MAX_BODY), up to a limit.
export function readRaw(req, limit, tooLong = 'That note is too long to save.') {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        chunks.length = 0;
        reject(new Http(413, tooLong));
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (size <= limit) resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}
export function json(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(JSON.stringify(data));
}
export const takesBrotli = (req) => /\bbr\b/.test(String(req.headers['accept-encoding'] || ''));
/** The same as json(), compressed when it's long: all of someone's boards are some 400 KB, and a tenth of that this way.
 *  Only for /desk/api/state (routes/api/own.js and profile.js). Never send anything with a key, token or sign-in in it this way: the size of a compressed answer
 *  can give a secret away to someone who has words of theirs beside it. */
export async function jsonSmall(req, res, status, data) {
  const text = JSON.stringify(data);
  if (text.length < 4096 || !takesBrotli(req)) return json(res, status, data);
  const small = await brotli(text, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } });
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Encoding': 'br',
    Vary: 'Accept-Encoding',
  });
  res.end(small);
}
// "Theme" in Settings (desk/settings/scheme.js) is kept with the person. This browser gets it in a cookie too, so the pages from before the
// sign-in, and those that don't know who it is, are light or dark like the desk.
const SCHEME_COOKIE = 'hetu_theme',
  schemeIn = (req) => /(?:^|;\s*)hetu_theme=(light|dark)(?:;|$)/.exec(String(req?.headers.cookie || ''))?.[1] || '';
/** A mode in this browser that turns developer mode off (desk/settings/modes.js) says so in a cookie. It can only take away: the person's own setting is what allows it. */
export const noDev = (req) => /(?:^|;\s*)hetu_no_dev=1(?:;|$)/.test(String(req?.headers.cookie || ''));
export const schemed = (scheme) => (scheme ? ` data-scheme="${scheme}"` : '');
/** The header that brings the cookie up to date, if it isn't. */
export const keepScheme = (req, scheme = '') =>
  schemeIn(req) === scheme
    ? {}
    : {
        'Set-Cookie': `${SCHEME_COOKIE}=${scheme}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${scheme ? 365 * 86400 : 0}`,
      };
export function html(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    // No form-action rule: Allow posts here and is redirected on to Claude, which browsers would count against it.
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    ...headers,
  });
  const scheme = schemeIn(res.req);
  res.end(scheme ? body.replace('<html lang="en"', (x) => x + schemed(scheme)) : body);
}

export function redirect(res, to, cookies = []) {
  res.writeHead(302, {
    Location: to,
    'Cache-Control': 'no-store',
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  });
  res.end();
}

/** A clip or picture of a Video card (shots.js), or the stretch of it that was asked for, bit by bit from its file. */
export function giveFile(req, res, f) {
  if (!f) throw new Http(404, 'That isn’t kept any more.');
  const part = rangeOf(req.headers.range, f.size);
  if (part === false) {
    res.writeHead(416, { ...GUARD, 'Content-Range': `bytes */${f.size}` });
    return void res.end();
  }
  res.writeHead(part ? 206 : 200, {
    ...GUARD,
    'Content-Type': f.kind,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Length': part ? part.to - part.from + 1 : f.size,
    ...(part ? { 'Content-Range': `bytes ${part.from}-${part.to}/${f.size}` } : {}),
  });
  pipeline(fs.createReadStream(f.path, part ? { start: part.from, end: part.to } : {}), res, () => {});
}

export const sameSecret = (a, b) => {
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  return !!a && !!b && crypto.timingSafeEqual(h(a), h(b));
};

// Forms that act on the signed-in person (sign out, disconnect, invite, cut off, Allow). The session cookie is set for
// all of home.test, so a page on another home.test app could post them with Fran's cookie: browsers send Origin on every
// form post, and one that isn't this service is refused.
export const COOKIE_FORMS = new Set([
  '/logout',
  '/disconnect',
  '/invite',
  '/cutoff',
  '/unblock',
  '/asked',
  '/oauth/authorize',
  '/mail/notice',
  '/mail/notice/send',
  '/mail/invite',
  '/mail/test',
  '/agree',
  '/app/allow',
  '/join',
  '/codes',
  '/codes/show',
  '/codes/cutoff',
  '/codes/answer',
  '/codes/end',
]);
export const foreignPost = (req, baseOrigin) => {
  const o = String(req.headers.origin || '').toLowerCase();
  if (o) return !baseOrigin || o !== baseOrigin;
  return ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site'] || '').toLowerCase());
};

// Read as it was sent: with new URL(req.url, …), //x/admin/people is /admin/people on a host called x, which nginx's own
// rules never saw.
export const urlOf = (req) => {
  try {
    return new URL(`http://x${req.url.startsWith('/') ? '' : '/'}${req.url}`);
  } catch {
    throw new Http(400, 'That address can’t be read.');
  }
};
