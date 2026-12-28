// Google asked through a person's own computer. Google goes by where a request comes from, and it doesn't serve every place, so what
// Hetu's server asks may be refused where the same thing asked from their desk is not. Here one of their computers asks it for them.
//
// What this must never become is a way out to the web, or a way to pay twice:
//   - A computer gets one of seven named things to do, never an address, a header or a method. It makes the request itself, and only to Google.
//   - Only a card's own request comes here: out() is given to the Picture, Video and AI cards, each with the few things that one may do.
//   - The key goes along locked for that one computer, that job and that very request (lock). It's locked when the job is handed over, so it
//     never waits in a line, the database or a log. A computer gets it only after a yes with Touch ID, for a public half whose code they compared.
//   - A computer says when it begins (clients.js). Until then nothing was asked, and another may try. After that nothing is asked again.
// The messages both ends agreed on: ../client/CONTRACT.md.
import crypto from 'node:crypto';
import { elsewhere } from '../../desk/agents/minds.js';
import { ClientTrouble } from '../system/clients.js';
import { makeLine } from '../agents/lending.js';
import { NO_TRAIL } from '../system/trail.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const NAME = /^(?!.*\.\.)[\w.-]{1,100}$/,
  OF = /^(?!.*\.\.)[\w.-]{1,300}$/;
const MAX_BODY = 14_000_000; // characters in one request: six pictures of 1.5 MB, as base64
const SMALL = 256 * 1024; // characters of a request that needn't wait in the line
const PAID = ['write', 'picture', 'clip'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RAW = Buffer.from('302a300506032b656e032100', 'hex'); // what stands before the 32 bytes of an X25519 public half in DER
const sha = (...x) => {
  const h = crypto.createHash('sha256');
  for (const b of x) h.update(b);
  return h.digest();
};
const b64 = (b) => Buffer.from(b).toString('base64url');

/** The code for a computer's public half, shown here and there to compare: 60 bits of its hash, so nobody finds another half with the same one. */
export function codeOf(half) {
  let bits =
      BigInt(`0x${sha('hetu google code v1\n', Buffer.from(half, 'base64url')).subarray(0, 8).toString('hex')}`) >> 4n,
    text = '';
  for (let i = 0; i < 12; i++) {
    text = LETTERS[Number(bits & 31n)] + text;
    bits >>= 5n;
  }
  return text.match(/.{4}/g).join('-');
}
/** The key, for one computer, one job and one request: nothing else opens it. half: that computer's public half. */
export function lock(key, half, { computer, job, what }) {
  const theirs = Buffer.from(half, 'base64url'),
    mine = crypto.generateKeyPairSync('x25519'),
    pub = mine.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const shared = crypto.diffieHellman({
    privateKey: mine.privateKey,
    publicKey: crypto.createPublicKey({ key: Buffer.concat([RAW, theirs]), format: 'der', type: 'spki' }),
  });
  const secret = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.concat([pub, theirs]), 'hetu google key v1', 32));
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', secret, iv);
  c.setAAD(Buffer.from(boundTo({ computer, job, what })));
  return { pub: b64(pub), iv: b64(iv), box: b64(Buffer.concat([c.update(key, 'utf8'), c.final(), c.getAuthTag()])) };
}
/** What a lock is tied to. A body is text, or the same as pieces of its bytes. */
export const boundTo = ({ computer, job, what }) =>
  [
    'hetu google v1',
    computer,
    job,
    what.do,
    what.model ?? what.of ?? '',
    sha(...[what.body ?? ''].flat()).toString('hex'),
  ].join('\n');

/** Which of the seven a request is, { do, model or of }, or null for any other. post: what a post to /interactions is for the card that asks. */
export function whatIs(url, method, post) {
  if (!String(url).startsWith(BASE)) return null;
  const at = String(url).slice(BASE.length),
    is = (re) => re.exec(at)?.[1];
  const name = (v) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return '';
    }
  };
  let v;
  if (method === 'POST') {
    if (at === 'interactions') return post ? { do: post } : null;
    if ((v = is(/^models\/([^/?]+):streamGenerateContent\?alt=sse$/)) && NAME.test(name(v)))
      return { do: 'write', model: name(v) };
    if ((v = is(/^interactions\/([^/?]+)\/cancel$/)) && OF.test(name(v))) return { do: 'cancel', of: name(v) };
  } else if (method === 'GET') {
    if (at === 'models?pageSize=200') return { do: 'models' };
    if ((v = is(/^interactions\/([^/?]+)$/)) && OF.test(name(v))) return { do: 'look', of: name(v) };
  }
  return null;
}
/** A request's body as the pieces it came in: never put together here, since each copy of so much would stay in memory for a while. */
async function whole(body) {
  if (typeof body === 'string') return [Buffer.from(body)];
  const all = [];
  let size = 0;
  for await (const x of body) {
    size += x.length;
    if (size > MAX_BODY) throw trouble('Those pictures are too big together to go through your computer.', true);
    all.push(x);
  }
  return all;
}
/** offline: for sure nothing was asked, so nothing was spent. */
const trouble = (message, offline) => Object.assign(new ClientTrouble(message, offline), { byComputer: true });

/**
 * clients: clients.js. isOwner(email): only their own cards go this way. keyFor, whyNot: as ai.js has them, for check().
 * out(email, card, may): what a card asks Google with instead of fetch, or null when that is to come from this server, as before.
 */
export function makeGoogle({
  db,
  clients,
  isOwner,
  keyFor,
  trail = NO_TRAIL,
  fetchImpl = fetch,
  now = Date.now,
  changed = () => {},
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_google_halves (computer TEXT PRIMARY KEY, email TEXT NOT NULL, half TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS desk_google_from (email TEXT PRIMARY KEY, way TEXT NOT NULL)`);
  const q = {
    half: db.prepare('SELECT half FROM desk_google_halves WHERE computer = ? AND email = ?'),
    agree: db.prepare(
      'INSERT INTO desk_google_halves (computer, email, half, at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET email = excluded.email, half = excluded.half, at = excluded.at',
    ),
    drop: db.prepare('DELETE FROM desk_google_halves WHERE computer = ? AND email = ?'),
    way: db.prepare('SELECT way FROM desk_google_from WHERE email = ?'),
    setWay: db.prepare(
      'INSERT INTO desk_google_from (email, way) VALUES (?, ?) ON CONFLICT DO UPDATE SET way = excluded.way',
    ),
  };
  // Large requests go one at a time, whichever cards they're for. Each keeps its turn, and its pictures in memory, until the computer begins or it's over.
  const line = makeLine();
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error });
  const agreed = (e, c) => !!c.half && q.half.get(c.id, e)?.half === c.half;
  const through = (email) => isOwner(email) && q.way.get(who(email))?.way === 'computers';
  /** The computers that can ask now: the one with the least to do first, and of those the one that did it last. */
  const ready = (e) =>
    clients
      .googles(e)
      .filter((c) => c.on && agreed(e, c))
      .sort((a, b) => a.busy - b.busy || b.used - a.used);

  /** Why Google can't be asked just now, for the card, or ''. */
  function missing(email) {
    const e = who(email);
    if (!through(e) || ready(e).length) return '';
    if (clients.googles(e).some((c) => c.on && !agreed(e, c)))
      return 'Google is asked through your computers, and the one that’s on still needs your yes. Give it in API keys, under Google Gemini.';
    return 'Google is asked through your computers, and none of them is on. Open the Hetu app on your Mac, then press again.';
  }

  /** Have one thing done. to: for a clip's file, where it goes. Answers { status, body: a stream }, or for a file that's there { size }. */
  async function have(e, card, key, what, { signal, to, onBegins } = {}) {
    let last = null;
    for (const c of ready(e)) {
      // Locked when it's handed over, and never before. A line taken down for the paid ones: with take() it says whose key went where.
      const request = (job) => {
        if (PAID.includes(what.do))
          trail.act({
            do: 'google-by-computer',
            who: e,
            computer: c.id,
            what: what.do,
            ...(card ? { card: String(card) } : {}),
          });
        return { ...what, key: lock(key, c.half, { computer: c.id, job, what }) };
      };
      try {
        return await clients.google(e, c.id, request, { signal, card, to, onBegins });
      } catch (err) {
        if (!signal?.aborted && !(err instanceof ClientTrouble)) {
          console.error('google by computer:', String(err.message || err));
          throw trouble(err.unwritten ? err.message : 'Hetu couldn’t hand that to your computer.', true);
        }
        if (signal?.aborted || !err.offline) throw Object.assign(err, { byComputer: true });
        last = err; // nothing was asked there, so another may
      }
    }
    throw trouble(last?.message || missing(e) || 'None of your computers can ask Google just now.', true);
  }

  /** may: the things to do that this card's requests can be, of which one is what a post to /interactions means: 'picture' or 'clip'. */
  function out(email, card, may) {
    const e = who(email);
    if (!through(e)) return null;
    return async (url, { method = 'GET', headers = {}, body, signal } = {}) => {
      const what = whatIs(
          url,
          method,
          may.find((x) => x === 'picture' || x === 'clip'),
        ),
        key = headers['x-goog-api-key'];
      if (!what || !may.includes(what.do) || !key) {
        await body?.return?.();
        throw trouble('Your computer doesn’t ask Google for that.', true);
      }
      if (typeof body === 'string' && body.length > MAX_BODY)
        throw trouble('That’s too much to go through your computer.', true);
      let done = () => {};
      if (body && what.do !== 'cancel' && !(typeof body === 'string' && body.length < SMALL))
        done = await line(signal || new AbortController().signal).catch(async () => {
          await body.return?.();
          throw trouble('Too many pictures were waiting to go through your computer. Try again.', true);
        });
      try {
        if (what.do !== 'cancel' && body !== undefined) what.body = await whole(body);
        const r = await have(e, card, key, what, {
          signal,
          onBegins: () => {
            delete what.body;
            done();
          },
        });
        return new Response(r.body, { status: r.status });
      } finally {
        done();
      }
    };
  }
  /** A finished clip, to this path: { size }, or { state } while Google isn't ready with it. Null when this isn't the way. */
  async function file(email, card, key, of, to, signal) {
    const e = who(email);
    if (!through(e)) return null;
    if (!OF.test(of)) throw new Error('no address for the clip');
    const r = await have(e, card, key, { do: 'file', of }, { signal, to });
    if (r.size !== undefined) return { size: r.size };
    try {
      return { state: JSON.parse(await new Response(r.body).text())?.state || String(r.status) };
    } catch {
      return { state: String(r.status) };
    }
  }

  // ---------- the setting ----------
  /** For API keys: { from: 'computers' or 'server', computers: [{ id, name, on, code, agreed, changed }] }. changed: it had a yes, for another public half. */
  const state = (email) => {
    const e = who(email);
    return {
      from: through(e) ? 'computers' : 'server',
      computers: clients.googles(e).map((c) => ({
        id: c.id,
        name: c.name,
        on: c.on,
        code: codeOf(c.half),
        agreed: agreed(e, c),
        ...(q.half.get(c.id, e) && !agreed(e, c) ? { changed: true } : {}),
      })),
    };
  };
  /** The yes for a computer, by the code that was compared: it's for the public half that has that code, and no other. The first one turns the setting on. */
  function agree(email, computer, code) {
    const e = who(email),
      c = clients.googles(e).find((x) => x.id === computer);
    if (!isOwner(e) || !c) return no(404, 'That computer doesn’t offer this any more.');
    if (codeOf(c.half) !== code) return no(409, 'The code changed just now. Compare it again.');
    const first = !clients.googles(e).some((x) => agreed(e, x));
    q.agree.run(c.id, e, c.half, now());
    if (first) q.setWay.run(e, 'computers');
    changed(e);
    return { status: 200 };
  }
  function refuse(email, computer) {
    q.drop.run(String(computer), who(email));
    changed(who(email));
    return { status: 200 };
  }
  function setFrom(email, way) {
    const e = who(email);
    if (!['computers', 'server'].includes(way)) return no(400, 'Choose your computers or Hetu’s server.');
    if (way === 'computers' && !clients.googles(e).some((c) => agreed(e, c)))
      return no(409, 'None of your computers may ask Google yet.');
    q.setWay.run(e, way);
    changed(e);
    return { status: 200 };
  }
  /** Whether Google answers this server by now: { answers, place: it was refused for where this is }. It's asked for its list of models, which is free. */
  async function check(email) {
    let key = '';
    try {
      key = keyFor(who(email), 'gemini', { models: true });
    } catch {
      return no(503, 'Hetu can’t note down that your key is used, so it didn’t ask.');
    }
    if (!key) return no(409, 'There’s no Google key to ask with.');
    try {
      const r = await fetchImpl(`${BASE}models?pageSize=1`, {
        headers: { 'x-goog-api-key': key },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      const said = r.ok ? '' : (await r.text()).slice(0, 5000);
      await r.body?.cancel().catch(() => {});
      return { status: 200, answers: r.ok, ...(elsewhere(said) ? { place: true } : {}) };
    } catch {
      return no(502, 'Google can’t be reached just now.');
    }
  }
  return {
    out,
    file,
    missing,
    state,
    agree,
    refuse,
    setFrom,
    check,
    saysOf: (row) => {
      const c = clients.googles(row.email).find((x) => x.id === row.id);
      return c && { google: agreed(row.email, c) ? 'agreed' : 'asks' };
    },
  };
}
