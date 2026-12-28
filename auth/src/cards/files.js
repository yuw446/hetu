// The files in notes, on their way between the desk and the pieces service, which keeps them (pieces/src/files.js). Nothing
// is held here: a part of a file goes straight through, and so does a video being watched. The door is server.js's.
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const PART = 4 * 1024 * 1024;
const QUICK = 10_000,
  SLOW = 120_000;
/** What the pieces service is told of how many bytes this person may still add. */
export const ROOM = 'x-room';
/** On every answer about a file, whatever the pieces service says: nothing in it can run, be guessed at, or be used by another site. */
export const GUARD = {
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
};
// What may be shown in a page. Anything else is a download, whoever asks.
const SHOWN = /^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|wav|ogg|flac))$/;

/** How a file is served: shown in a page only if it's a picture, a video or a sound of a kind above. */
export const shownAs = (type, name) =>
  SHOWN.test(type || '')
    ? { 'Content-Type': type, 'Content-Disposition': name || 'attachment' }
    : {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': (name || 'attachment').replace(/^\w+/, 'attachment'),
      };

/** elsewhere(req, res, email, id): answers for a file whose bytes aren't on the server any more (homes.js).
 *  left(email): how many bytes that person may still add to what they keep here (allowance.js). */
export function noteFiles(
  pieces,
  fetchImpl = fetch,
  { slow = SLOW, left = async () => Infinity, elsewhere = null } = {},
) {
  const say = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...GUARD });
    res.end(JSON.stringify(data));
  };
  /** Asks the pieces service. The time runs while nothing moves, so a slow connection gets there as long as it keeps going,
   *  and it stops when the answer begins: a long video then takes as long as it takes. */
  async function ask(res, email, path, { wait = QUICK, headers = {}, body, ...opts } = {}) {
    const stop = new AbortController();
    let timer;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), wait);
    };
    res.on('close', () => stop.abort());
    const passing =
      body &&
      new Transform({
        transform(c, _, next) {
          again();
          next(null, c);
        },
      });
    if (passing) pipeline(body, passing).catch(() => {}); // fetch hears of it too, and answers null
    again();
    try {
      return await fetchImpl(`${pieces.url}/desk/files${path}`, {
        ...opts,
        ...(passing ? { body: Readable.toWeb(passing), duplex: 'half' } : {}),
        headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': email, ...headers },
        signal: stop.signal,
      });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      timer = null;
    }
  }
  /** Goes along whenever a file is begun, whoever sends it: without it the pieces service knows no limit for the person. */
  const roomFor = async (email) => {
    const room = await left(email);
    return room < Infinity ? { [ROOM]: String(room) } : {};
  };
  const heard = async (r) => {
    const gone = { error: 'Notes can’t be reached just now.' };
    return r ? { ...(await r.json().catch(() => gone)), status: r.status } : { ...gone, status: 502 };
  };
  return {
    /** Adding a file. rest: '' to begin, or /uploads/<id> for its parts, how far it is, or to stop. */
    async upload(req, res, email, rest, at) {
      const part = /^\/uploads\/[0-9a-f]{32}$/.test(rest),
        begin = rest === '' && req.method === 'POST';
      if (!begin && !(part && ['GET', 'PUT', 'DELETE'].includes(req.method))) {
        req.resume();
        return say(res, 404, { error: 'Not found' });
      }
      const size = Number(req.headers['content-length'] ?? NaN),
        puts = req.method === 'PUT';
      if ((begin || puts) && !(size > 0 && size <= (puts ? PART : 4096))) {
        req.resume();
        return say(res, size > 0 ? 413 : 411, { error: 'That part of the file has the wrong size.' });
      }
      if (puts && !/^\d{1,15}$/.test(at || '')) {
        req.resume();
        return say(res, 400, { error: 'Say where that part goes.' });
      }
      const r = await ask(res, email, `${rest}${puts ? `?at=${at}` : ''}`, {
        method: req.method,
        wait: slow,
        ...(begin || puts
          ? {
              body: req,
              headers: puts
                ? { 'content-type': 'application/octet-stream', 'x-part-size': String(size) }
                : { 'content-type': 'application/json', ...(await roomFor(email)) },
            }
          : {}),
      });
      if (res.destroyed) return;
      const { status, ...data } = await heard(r);
      return say(res, status, data);
    },
    /** The same two steps for a file an agent sends (note-doors.js), answering { status, ... } to go on with. */
    async begin(res, email, what) {
      return heard(
        await ask(res, email, '', {
          method: 'POST',
          body: Readable.from([Buffer.from(JSON.stringify(what))]),
          headers: { 'content-type': 'application/json', ...(await roomFor(email)) },
        }),
      );
    },
    async part(req, res, email, id, at) {
      const size = Number(req.headers['content-length'] ?? NaN);
      if (!(size > 0 && size <= PART))
        return size > 0
          ? { status: 413, error: 'Send at most 4 MB at once.' }
          : { status: 411, error: 'Send the file’s bytes, with their length (Content-Length).' };
      if (!/^\d{1,15}$/.test(at)) return { status: 400, error: 'Say where that part goes.' };
      return heard(
        await ask(res, email, `/uploads/${id}?at=${at}`, {
          method: 'PUT',
          wait: slow,
          body: req,
          headers: { 'content-type': 'application/octet-stream', 'x-part-size': String(size) },
        }),
      );
    },
    say,
    /** Showing one, or a stretch of one (Safari asks for a video that way). */
    async give(req, res, email, id) {
      const want = Object.fromEntries(
        ['range', 'if-none-match'].filter((k) => req.headers[k]).map((k) => [k, req.headers[k]]),
      );
      const r = await ask(res, email, `/${id}`, { headers: want });
      if (res.destroyed) return;
      if (!r) return say(res, 502, { error: 'Notes can’t be reached just now.' });
      if (r.status === 404 && elsewhere && (await r.json().catch(() => null))?.missing)
        return elsewhere(req, res, email, id);
      if (![200, 206, 304, 416].includes(r.status))
        return say(res, r.status, {
          error: r.status === 404 ? 'That file is gone.' : 'That file can’t be opened just now.',
        });
      const type = r.headers.get('content-type') || '',
        headers = { 'Cache-Control': 'private, no-cache', ...GUARD };
      for (const k of ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag'])
        if (r.headers.get(k)) headers[k] = r.headers.get(k);
      if (r.status < 300) {
        Object.assign(headers, shownAs(type, r.headers.get('content-disposition')));
      }
      res.writeHead(r.status, headers);
      if (!r.body) return res.end();
      await pipeline(Readable.fromWeb(r.body), res).catch(() => {}); // they stopped watching
    },
  };
}
