// The page a friend opens (friends/shows.js), at an address of its own: nginx (deploy/nginx-friends.conf) passes https://FRIENDS_HOST/… here as /friends/…, with the cookie of a
// share and no other, and hetu.home.test answers 404 for it. A sign-in to Hetu is never looked at here, and there's nothing else at that address.
import { ICONS } from '../../desk/shared/icons.js';
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import { headersOf } from '../custom/made.js';
import { PLAYER, ROUTE, LOOK, STYLE, inlined } from '../cards/site-board.js';
import { inScript } from '../site/text.js';
import { Http, NEXT, json, readBody } from '../system/web.js';
import { rangeOf } from '../cards/shots.js';
import { roomFile, roomHeaders, roomPage } from '../friends/room.js';

/** What the desk and this page draw pointers with. */
const POINTERS = inlined(fs.readFileSync(new URL('../../desk/friends/pointers.js', import.meta.url), 'utf8')),
  HOLDS = inlined(fs.readFileSync(new URL('../../desk/friends/holds.js', import.meta.url), 'utf8')),
  POINTERS_CSS = ['pointers.css', 'holds.css']
    .map((x) => fs.readFileSync(new URL(`../../desk/friends/${x}`, import.meta.url), 'utf8'))
    .join('\n');
/** Light and touches along a cord of a friend's copy are made safe as on the desk. */
const SIGNALS = inlined(fs.readFileSync(new URL('../../desk/cords/signals.js', import.meta.url), 'utf8'));
const read = (name) => fs.readFileSync(new URL(`../friends/${name}`, import.meta.url), 'utf8');
/** How the desk is moved around, for friends/moves.js: each module in a scope of its own. What pinch.js imports from camera.js it gets from the one before. */
const desk = (name) => fs.readFileSync(new URL(`../../desk/boards/${name}`, import.meta.url), 'utf8');
const MOVES = `const camera = (() => {\n${inlined(desk('camera.js'))}\nreturn { fit, pinched, screenToWorld, zoomAt };\n})();
const wheels = (() => {\n${inlined(desk('wheel.js'))}\nreturn { makeWheel, scrollsIn };\n})();
const pinches = (() => {\n${inlined(desk('pinch.js').replace("import { pinched, zoomAt } from './camera.js';", 'const { pinched, zoomAt } = camera;'))}\nreturn { wirePinch };\n})();
${read('moves.js')}`;
const PAGE = read('page.html'),
  CSS = `${LOOK}\n${STYLE}\n${read('page.css')}\n${read('point.css')}\n${POINTERS_CSS}`,
  FRAME = fs.readFileSync(new URL('../site/frame.js', import.meta.url), 'utf8');
const FILES = {
  'enter.js': ['text/javascript', read('enter.js')],
  'follow.js': [
    'text/javascript',
    `const { placeAmong, makePointers } = (() => {\n${POINTERS}\nreturn { placeAmong, makePointers };\n})();\nconst { makeHolds } = (() => {\n${HOLDS}\nreturn { makeHolds };\n})();\n${['meet.js', 'reading.js', 'came.js', 'write.js', 'follow.js'].map(read).join('\n')}\nconst POINT_ICONS = ${JSON.stringify({ look: ICONS.eye, wish: ICONS.mail, talk: ICONS.chat, send: ICONS.send })};\n${read('point.js')}`,
  ],
  'page.css': ['text/css', CSS],
};
const COOKIE = 'hetu_show';
const cookieOf = (req) =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(String(req.headers.cookie || ''))?.[1] || '';

/** What every answer has. origin: where the page is open. The page may frame only the cards' own pages, so that a card can't take what it holds to another address by going there. */
export const headersAt = (origin) => ({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), midi=(), display-capture=(), payment=(), usb=(), publickey-credentials-get=(), publickey-credentials-create=()',
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; frame-src ${origin}/card/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
});

/** One of these files, or the part that's asked for: a video's page asks for it piece by piece. It goes out bit by bit from the disk. Opened by itself it's nothing but that file. */
function sendFile(req, res, f, head) {
  const some = rangeOf(req.headers.range, f.size),
    all = {
      ...head,
      'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
      'Content-Disposition': 'inline',
      'Accept-Ranges': 'bytes',
    };
  if (some === false) {
    res.writeHead(416, { ...all, 'Content-Range': `bytes */${f.size}` });
    return res.end();
  }
  const { from, to } = some || { from: 0, to: f.size - 1 };
  res.writeHead(some ? 206 : 200, {
    ...all,
    'Content-Type': f.kind,
    'Content-Length': to - from + 1,
    ...(some ? { 'Content-Range': `bytes ${from}-${to}/${f.size}` } : {}),
  });
  pipeline(fs.createReadStream(f.path, { start: from, end: to }), res, () => {});
}

export function makeFriendsPage(hetu) {
  const { friends, trail, ipOf, terms, auth } = hetu;
  if (!friends)
    return async (req, res, url, p) => {
      if (p === '/friends' || p.startsWith('/friends/')) throw new Http(404, 'Not found');
      return NEXT;
    };
  // Whoever comes by a key has no account to find the privacy notice in. It's Hetu's own page, in a tab of its own.
  const notice = terms?.ready ? `${auth.baseOrigin}/privacy` : '',
    link = notice && `<a class="privacy" href="${notice}" target="_blank" rel="noopener noreferrer">Privacy</a>`,
    whole = PAGE.replace('<form id="door">', (x) => `${link}${x}`);
  const HEAD = headersAt(friends.origin),
    home = new URL(friends.origin),
    set = (value, age) => ({
      'Set-Cookie': `${COOKIE}=${value}; Path=${home.pathname.replace(/\/$/, '') || '/'}; HttpOnly; SameSite=Strict; Max-Age=${age}${home.protocol === 'https:' ? '; Secure' : ''}`,
    });
  /** A browser has one cookie, so opening another board that's shared leaves the page of the first behind. It names which it is (`show`), and never does something on the other. */
  const another = (me, show) => !!show && show !== me.s.id;
  const ANOTHER = {
    status: 409,
    error: 'You opened another board in this browser since. Open this one again from Shared with me.',
  };
  const say = (res, { status, cookie, id, who, ...rest }, more = {}) => json(res, status, rest, { ...HEAD, ...more });
  return async (req, res, url, p) => {
    if (!p.startsWith('/friends/')) return NEXT;
    const at = p.slice('/friends/'.length);
    if (req.method === 'POST') {
      if (String(req.headers.origin || '').toLowerCase() !== home.origin)
        throw new Http(403, 'That has to come from the page itself.');
      // A friend who's in points at a card, for its owner to come and look, or leaves a request on it (friends/pointing.js).
      if (at === 'point' || at === 'wish') {
        const me = friends.of(cookieOf(req));
        if (!me) throw new Http(401, 'Open the link from your email again.');
        const b = (await readBody(req, 1024)) || {};
        return say(res, another(me, b.show) ? ANOTHER : friends[at](me, b));
      }
      // A friend who's in writes in a note they may write in (friends/writing.js).
      if (at === 'write') {
        const me = friends.of(cookieOf(req));
        if (!me) throw new Http(401, 'Open the link from your email again.');
        const b = (await readBody(req, 64 * 1024)) || {};
        return say(res, another(me, b.show) ? ANOTHER : await friends.write(me, b));
      }
      // A friend who works together on the board does something there (friends/doing.js).
      if (at === 'do') {
        const me = friends.of(cookieOf(req));
        if (!me) throw new Http(401, 'Open the link from your email again.');
        const b = (await readBody(req, 64 * 1024)) || {};
        return say(res, another(me, b.show) ? ANOTHER : await friends.act(me, b));
      }
      // Where someone who follows points. It's in no log, and comes often.
      if (at === 'hand') {
        const me = friends.of(cookieOf(req));
        if (!me) throw new Http(401, 'Open the link from your email again.');
        const b = (await readBody(req, 512)) || {};
        return say(res, another(me, b.show) ? ANOTHER : friends.hand(me, b));
      }
      if (at !== 'knock' && at !== 'enter') throw new Http(404, 'Not found');
      const b = (await readBody(req, 1024)) || {},
        token = String(b.token ?? '').slice(0, 60),
        r =
          at === 'enter'
            ? friends.enter(token, String(b.code ?? '').slice(0, 20))
            : 'key' in b
              ? friends.unlock(String(b.key).slice(0, 60))
              : await friends.knock(token);
      if (r.status === 403 || r.status === 404) trail.refused('show', { ip: ipOf(req) });
      if (r.cookie) trail.tell({ do: 'show-opened', show: r.id, whom: r.who }, 'door');
      return say(res, r, r.cookie ? set(r.cookie, 24 * 3600) : {});
    }
    if (req.method !== 'GET') throw new Http(405, 'Not that way.');
    if (!at) {
      res.writeHead(200, { ...HEAD, 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(whole);
    }
    if (Object.hasOwn(FILES, at)) {
      const [type, body] = FILES[at];
      res.writeHead(200, { ...HEAD, 'Content-Type': `${type}; charset=utf-8` });
      return res.end(body);
    }
    // The desk's own files, for the page of who works together: only those that friends/room.js names.
    const ours = at.startsWith('desk/') && roomFile(at);
    if (ours) return ours(req, res);
    let me = friends.of(cookieOf(req));
    if (at === 'me')
      return say(
        res,
        me
          ? { status: 200, in: true, full: friends.canWatch(me), together: friends.together(me), show: me.s.id }
          : { status: 200, in: false },
      );
    // A note may have gone to the bin while nobody watched, and what's shown may end while it's read.
    if (me && ['board.js', 'live', 'room'].includes(at)) {
      await friends.fresh(me);
      me = friends.of(cookieOf(req));
    }
    if (!me) throw new Http(401, 'Open your link again.');
    if (at === 'with') {
      if (!friends.together(me)) {
        res.writeHead(303, { ...HEAD, Location: `${friends.origin}/` });
        return res.end();
      }
      res.writeHead(200, { ...HEAD, ...roomHeaders(friends.origin), 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(roomPage(notice));
    }
    if (at === 'room') {
      const room = friends.room(me);
      return say(res, room ? { status: 200, ...room } : { status: 404, error: 'Not found' });
    }
    // The website's player, with the cards of this board.
    if (at === 'board.js') {
      const { cards, cords, ...about } = friends.board(me);
      res.writeHead(200, { ...HEAD, 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(
        `const ABOUT = ${inScript(about)}, CARDS = ${inScript(cards)}, CORDS = ${inScript(cords)}, STARTS = [];\nconst { safeLight, safeTouch } = (() => {\n${SIGNALS}\nreturn { safeLight, safeTouch };\n})();\n${ROUTE}\n${PLAYER}\n${MOVES}`,
      );
    }
    const card = /^card\/(c\d{1,3})$/.exec(at)?.[1],
      page = card && friends.cardPage(me, card);
    if (page) {
      // As sealed as on the desk: no address of its own, and none it reaches.
      res.writeHead(200, { ...HEAD, ...headersOf(page), 'Cache-Control': 'no-store' });
      if (friends.together(me)) return res.end(page); // the desk speaks with a card's page as it is
      return res.end(page.replace('<meta charset="utf-8">', (x) => `${x}<script>${FRAME}</script>`));
    }
    // The picture, video or sound of a card (friends/results.js). The page adds which one it has after the address, so that it asks again for another.
    const file = card && friends.cardFile(me, card);
    if (file) return sendFile(req, res, file, HEAD);
    if (at === 'live') {
      res.setHeader('X-Accel-Buffering', 'no');
      if (another(me, url.searchParams.get('show'))) return say(res, ANOTHER);
      const no = friends.canWatch(me);
      if (no) return say(res, { status: 429, error: no });
      res.writeHead(200, { ...HEAD, 'Content-Type': 'text/event-stream; charset=utf-8' });
      return friends.watch(me, res);
    }
    throw new Http(404, 'Not found');
  };
}
