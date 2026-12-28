// A web page shown straight on a board (desk/cards/page.js), for the sites that let others show them. The browser asks the site itself;
// this server only looks at what the site says about being shown, so that the card can tell why a page would stay empty.
import crypto from 'node:crypto';
import https from 'node:https';
import { HOST, publicLookup } from '../people/keys.js';
import { strangerLookup } from './sends.js';
import { addressOf, frameOf } from '../../desk/cards/browser-rules.js';

export const FRAME_PATH = '/desk/page';
const MOST = 40,
  WINDOW = 60_000; // looks for one person in a minute
const HOPS = 5,
  PATIENCE = 6000;
const INDOORS = /\.(local|localhost|internal|lan|home|home\.arpa)$/; // names only a home or office network knows

/** Whether a site's answer lets a page of ours show it. headers: as Node gives them. */
export function lets(headers, url, ours) {
  const site = new URL(url),
    us = new URL(ours),
    said = [];
  for (const policy of String(headers['content-security-policy'] || '').split(','))
    for (const rule of policy.split(';')) {
      const [name, ...from] = rule.trim().split(/\s+/);
      if (name?.toLowerCase() === 'frame-ancestors') {
        said.push(from.map((x) => x.toLowerCase()));
        break;
      } // the first one in a policy counts
    }
  const port = (u) => u.port || (u.protocol === 'https:' ? '443' : '80');
  const fits = (s) => {
    if (s === '*') return true;
    if (s === "'self'") return site.origin === us.origin;
    if (/^[a-z][a-z0-9+.-]*:$/.test(s)) return s === us.protocol;
    const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([a-z0-9.-]+)(?::(\d+|\*))?(?:\/.*)?$/.exec(s);
    if (!m || (m[1] && `${m[1]}:` !== us.protocol && !(m[1] === 'http' && us.protocol === 'https:'))) return false;
    if (m[4] ? m[4] !== '*' && m[4] !== port(us) : us.port) return false;
    return m[2] ? us.hostname.endsWith(`.${m[3]}`) : us.hostname === m[3];
  };
  if (said.length) return said.every((from) => from.some(fits)); // where a site has both, browsers go by this one
  const old = String(headers['x-frame-options'] || '')
    .toLowerCase()
    .split(',')
    .map((x) => x.trim());
  return !old.some((x) => x === 'deny' || (x === 'sameorigin' && site.origin !== us.origin));
}

/** What a site answers: { status, headers }. Asked with HEAD and without the query, so that a one-time link isn't used up. */
function ask(url, home) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: u.hostname,
        port: 443,
        path: u.pathname,
        method: 'HEAD',
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Hetu)', accept: 'text/html,*/*;q=0.8' },
        lookup: strangerLookup(home),
        agent: false,
        signal: AbortSignal.timeout(PATIENCE),
      },
      (res) => {
        resolve({ status: res.statusCode, headers: res.headers });
        res.on('error', () => {});
        res.destroy();
      },
    );
    // Another site on Hetu's own server isn't asked from here, and is no private one either.
    req.on('error', (e) =>
      /not a public address/.test(e.message)
        ? publicLookup(u.hostname, {}, (no) => reject(no ? e : new Error('on this server')))
        : reject(e),
    );
    req.end();
  });
}

const STYLE = 'html,body{height:100%;margin:0;background:#fff}iframe{display:block;width:100%;height:100%;border:0}';
const esc = (s) => s.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
const STYLE_HASH = crypto.createHash('sha256').update(STYLE).digest('base64');
const NONE = [
  'camera',
  'microphone',
  'geolocation',
  'display-capture',
  'clipboard-read',
  'usb',
  'serial',
  'bluetooth',
  'midi',
  'payment',
  'publickey-credentials-get',
]
  .map((x) => `${x}=()`)
  .join(', ');

const hostOf = (url) => new URL(url).hostname.replace(/\.$/, '');
/** ours: Hetu's own address. domain: where its sign-in cookie goes, like .home.test. look: how a site is asked; tests give their own. */
export function makePages({ ours, domain = '', look = ask, now = Date.now }) {
  const looks = new Map(),
    home = new URL(ours).hostname,
    top = String(domain).replace(/^\./, '').toLowerCase();
  // Every address the sign-in cookie goes to, and what this one is under: the frame may show whatever is under the site it names.
  const isOurs = (host) =>
    host === home || home.endsWith(`.${host}`) || (!!top && (host === top || host.endsWith(`.${top}`)));
  /** Why an address can't be in a frame here, before anyone is asked: '' when it can. */
  function bar(url) {
    const u = new URL(url);
    return isOurs(hostOf(url))
      ? 'here'
      : u.protocol !== 'https:'
        ? 'http'
        : u.port
          ? 'port'
          : !HOST.test(hostOf(url)) || INDOORS.test(hostOf(url))
            ? 'private'
            : '';
  }
  /** { shows: true, false or null when the site didn't say, why, to: the host it leads on to } */
  async function check(email, text) {
    const typed = addressOf(text);
    if (!typed) return { status: 400, error: 'That isn’t a web address.' };
    const t = now(),
      mine = (looks.get(email) || []).filter((x) => t - x < WINDOW);
    if (mine.length >= MOST) return { status: 429, error: 'That was a lot of pages at once. Try again in a minute.' };
    looks.set(email, [...mine, t]);
    let url = frameOf(typed);
    for (let n = 0; n <= HOPS; n++) {
      const no = bar(url);
      if (no) return { status: 200, shows: false, why: no };
      let r;
      try {
        r = await look(url, home);
      } catch (e) {
        const why = e.code === 'ENOTFOUND' ? 'missing' : /not a public address/.test(e.message) ? 'private' : '';
        return { status: 200, shows: why ? false : null, ...(why ? { why } : {}) };
      }
      const on = r.status >= 300 && r.status < 400 && r.headers.location;
      if (!on)
        return {
          status: 200,
          ...(lets(r.headers, url, ours) ? { shows: true, to: hostOf(url) } : { shows: false, why: 'refuses' }),
        };
      try {
        url = new URL(on, url).href;
      } catch {
        break;
      }
    }
    return { status: 200, shows: null };
  }

  /**
   * The page of ours around someone else's: { headers, body }, or null for an address that may not be shown. to: a host it leads on
   * to. This page has no script and holds nothing. Its policy names that site alone, so nothing in the frame can lead to Hetu. The
   * site keeps its own origin, which it needs to work at all, and gets no camera, microphone or place.
   */
  function around(text, to = '') {
    const typed = addressOf(text),
      url = typed && frameOf(typed);
    if (!url || bar(url)) return null;
    const host = hostOf(url),
      sites = [host, to]
        .filter((x) => x && HOST.test(x) && !INDOORS.test(x) && !isOurs(x))
        .map((x) => x.replace(/^www\./, ''))
        .filter((x) => x.includes('.'));
    const from = [...new Set(sites)].flatMap((x) => [`https://${x}`, `https://*.${x}`]).join(' ');
    // YouTube plays only for a page that says where it is. It gets Hetu's address, no more; any other site gets nothing.
    const referrer = host === 'www.youtube-nocookie.com' ? 'strict-origin' : 'no-referrer';
    return {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': referrer,
        'Permissions-Policy': NONE,
        'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${STYLE_HASH}'; frame-src ${from}; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`,
      },
      body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>A web page</title><style>${STYLE}</style><iframe src="${esc(url)}" title="${esc(host)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" allow="fullscreen; autoplay" referrerpolicy="${referrer}"></iframe></html>`,
    };
  }
  return { check, around };
}
