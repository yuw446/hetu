// Every request to a connected app (app-links.js) goes out here: over https, to a public address that isn't Hetu's, without following where
// it's sent on, and with an end to how much and how long is read.
//
// - Hetu's own hosts, the other apps on its domain and the server's own address are refused when an app is added and again as each connection
//   opens, by the address the name leads to then. Otherwise an agent could come back in as someone else.
// - An answer may be a stream that never ends, so its bytes and its time are counted as it comes, and it's cut as soon as it has what was asked for.
// - What an app says is its own word: clean() makes it plain text, with nothing hidden in it.
import dns from 'node:dns';
import https from 'node:https';
import { HOST } from '../people/keys.js';
import { strangerLookup } from '../cards/sends.js';

export const NET = { bytes: 2 * 1024 * 1024, ms: 30_000, events: 2000 };
const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** Something went wrong with an app, in words of Hetu's own. more: { gone } when the sign-in is over, { signIn } when it wants one. */
export class AppTrouble extends Error {
  constructor(message, more = {}) {
    super(message);
    Object.assign(this, more);
  }
}

const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
/** An app's words as plain text: line breaks and tabs stay when lines is set, and whatever can't be seen goes. */
export const clean = (v, max, lines = false) => {
  const s = String(v ?? '').replace(/\r\n?/g, '\n');
  return lines
    ? s.replace(HIDDEN, (c) => (c === '\n' || c === '\t' ? c : '')).slice(0, max)
    : s.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
};
/** What Fran is asked about, whole: what can't be seen is written out instead of left out. */
export const shown = (v) =>
  String(v).replace(HIDDEN, (c) =>
    c === '\n' ? '\n' : `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`,
  );

/** home: this Hetu's host, site: the domain its apps are on. lookup: how names are looked up. dial(options): changes how a connection is made, and via what: only tests give these. */
export function makeAppNet({ home = '', site = '', lookup = dns.lookup, dial = null, limits = {} }) {
  const L = { ...NET, ...limits };
  const isOurs = (host) => (!!home && host === home) || (!!site && within(host, site));

  /** An address as a URL, or it throws saying why Hetu won't go there. */
  function place(text) {
    let u = null;
    try {
      u = new URL(String(text ?? '').trim());
    } catch {}
    if (!u || u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || !HOST.test(u.hostname))
      throw new AppTrouble('An app’s address starts with https:// and is on the internet.');
    if (isOurs(u.hostname)) throw new AppTrouble('That’s Hetu itself, or an app on its own server.');
    return u;
  }

  /** One request. enough(event): for a stream, whether that was the last one wanted. Answers { status, headers, type, text, events }. */
  function ask(url, { method = 'GET', headers = {}, body = '', signal = null, enough = null, ms = L.ms } = {}) {
    const u = place(url),
      until = AbortSignal.timeout(ms),
      far = {
        host: u.hostname,
        port: 443,
        path: u.pathname + u.search,
        method,
        headers: {
          'user-agent': 'Hetu',
          ...headers,
          ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
        },
        lookup: strangerLookup(home, lookup),
        agent: false,
        signal: signal ? AbortSignal.any([signal, until]) : until,
      };
    const at = dial ? dial(far) : { request: https.request, options: far };
    return new Promise((resolve, reject) => {
      const fail = (err) => {
        if (err instanceof AppTrouble) return reject(err);
        if (signal?.aborted) return reject(new AppTrouble('It was stopped.', { stopped: true }));
        reject(
          new AppTrouble(
            until.aborted
              ? `${u.hostname} didn’t answer in time.`
              : /not a public address/.test(err.message)
                ? `${u.hostname} leads to Hetu’s own server or into a private network, so nothing was sent.`
                : `${u.hostname} can’t be reached just now.`,
          ),
        );
      };
      const req = at.request(at.options, (res) => {
        const type = String(res.headers['content-type'] || '').toLowerCase(),
          stream = type.startsWith('text/event-stream'),
          bits = [],
          events = [],
          utf8 = new TextDecoder();
        let size = 0,
          line = [], // the pieces of a line that hasn't ended: joined only when it does, or a long one would be read again with each piece
          turned = false, // it ends with a \r, which may be half of a \r\n
          data = [],
          over = false;
        const done = () => {
          if (over) return;
          over = true;
          resolve({
            status: res.statusCode,
            headers: res.headers,
            type,
            text: stream ? '' : Buffer.concat(bits).toString('utf8'),
            events,
          });
          req.destroy();
        };
        const event = () => {
          if (!data.length) return;
          const text = data.join('\n');
          data = [];
          events.push(text);
          if (enough?.(text)) return done();
          if (events.length >= L.events) over || res.destroy(new AppTrouble(`${u.hostname} sent too much.`));
        };
        res.on('data', (c) => {
          if (over) return;
          size += c.length;
          if (size > L.bytes) return res.destroy(new AppTrouble(`${u.hostname} sent too much.`));
          if (!stream) return void bits.push(c);
          const s = utf8.decode(c, { stream: true });
          if (!s) return;
          line.push(s);
          if (!turned && !/[\r\n]/.test(s)) return;
          const lines = line.join('').split(/\r\n|\n|\r(?!$)/),
            rest = lines.pop();
          line = rest ? [rest] : [];
          turned = rest.endsWith('\r');
          for (const l of lines) {
            if (over) return;
            if (!l) event();
            else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''));
          }
        });
        res.on('end', () => {
          if (stream) event();
          done();
        });
        res.on('error', fail);
      });
      req.on('error', fail);
      req.end(body || undefined);
    });
  }
  /** The same for a JSON document, or null when there's none there. */
  async function json(url, options = {}) {
    const r = await ask(url, { ...options, headers: { accept: 'application/json', ...options.headers } });
    let body = null;
    try {
      body = JSON.parse(r.text);
    } catch {}
    return { status: r.status, body: body && typeof body === 'object' && !Array.isArray(body) ? body : null };
  }
  return { place, ask, json };
}
