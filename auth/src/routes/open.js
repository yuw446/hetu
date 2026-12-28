// Addresses that need no sign-in, as what opens them is in the address itself: webhooks, pictures and clips, pages for guests, websites.
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import path from 'node:path';
import { sentText } from '../agents/ai.js';
import { HEADERS as FLYER, PICTURE_HEADERS } from '../cards/flyers.js';
import { FONTS } from '../../desk/cards/flyer-look.js';
import { NAME as SITE_NAME, SITES_HEADERS, nameFrom as siteNameFrom } from '../cards/site.js';
import { parkingPage } from '../site/parking.js';
import { noStore } from '../cards/site-preview.js';
import { BODY as LETTER_BODY, letterRules } from '../cards/site-letters.js';
import { DOOR } from '../cards/note-doors.js';
import { GIVEN } from '../agents/given-files.js';
import { SENT_TO } from '../boards/sent.js';
import { Http, MAX_BODY, readBody, readRaw, json, html, giveFile, NEXT } from '../system/web.js';
import { DESK_DIR } from '../system/desk-files.js';

export function makeOpen(hetu) {
  const { auth, ai, flyers, sent, shots, site, trail, attached, doors, given, own, ipOf } = hetu;
  return async (req, res, url, p) => {
    // An AI on its person's own boards (own.js), where OWN_BOARDS is on. The second address is where the first one's 401 sends it, and the third where some look first.
    if (['/boards/mcp', '/boards/mcp/about', '/.well-known/oauth-protected-resource/boards/mcp'].includes(p)) {
      const about = own && auth.ownMeta();
      if (!about) throw new Http(404, 'Not found');
      if (p !== '/boards/mcp') return json(res, 200, about, { 'Access-Control-Allow-Origin': '*' });
      const who = auth.callerOf(req),
        had = !!req.headers.authorization;
      if (!who) {
        if (had) trail.refused('own', { ip: ipOf(req) });
        return json(res, 401, { error: 'Sign in to use your boards.' }, { 'WWW-Authenticate': auth.ownChallenge(had) });
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'POST JSON-RPC here.' }, { Allow: 'POST' });
      const out = await own.handle(await readBody(req), who, {
        says: String(req.headers['user-agent'] || '').slice(0, 120),
        ip: ipOf(req),
      });
      if (!out) {
        res.writeHead(202);
        return res.end();
      }
      return json(res, 200, out);
    }

    // A webhook card's own address (ai.js): no sign-in, since the address itself is the secret. A GET starts nothing, so a
    // link preview can't either.
    if (p.startsWith('/hook/')) {
      const token = /^\/hook\/([a-f0-9]{48})$/.exec(p)?.[1];
      if (!ai || !token) throw new Http(404, 'Nothing listens here.');
      if (req.method !== 'POST') return json(res, 405, { error: 'Send something here with POST.' }, { Allow: 'POST' });
      const { status, ...rest } = ai.called(
        token,
        sentText(req.headers['content-type'], (await readRaw(req, MAX_BODY)).toString('utf8')),
      );
      return json(res, status, rest);
    }

    // Pictures an agent sends for a Video card it filled in (shots.js): the address is the secret, for one card and half an hour, and only puts pictures on.
    if (p.startsWith('/shot-pictures/')) {
      const [, token, n] = /^\/shot-pictures\/([a-f0-9]{48})\/([0-5])$/.exec(p) || [],
        k = (x) => Number(url.searchParams.get(x) ?? NaN);
      if (!shots || !token) throw new Http(404, 'Nothing listens here.');
      if (req.method !== 'POST')
        return json(res, 405, { error: 'Send a piece of a picture here with POST.' }, { Allow: 'POST' });
      const { status, ...rest } = shots.sentIn(
        token,
        Number(n),
        k('from'),
        k('of'),
        await readRaw(req, MAX_BODY, 'Send at most 64 KB at once.'),
      );
      return json(res, status, rest);
    }

    // A file an agent sends for a note (note-doors.js): the address is the secret, for that one file and half an hour, and only takes it in.
    if (p.startsWith(DOOR)) {
      const token = /^[0-9a-f]{48}$/.exec(p.slice(DOOR.length))?.[0],
        { status, ...rest } = !token
          ? { status: 404, error: 'Nothing listens here.' }
          : req.method !== 'PUT'
            ? { status: 405, error: 'Send the file here with PUT.' }
            : await doors.part(req, res, token, url.searchParams.get('at'));
      if (res.destroyed) return;
      req.resume(); // read what's still coming, so the answer gets through
      return attached.say(res, status, rest);
    }

    // A file an agent fetches from a card or a note (given-files.js): the address is the secret, for one download within a quarter of an hour.
    if (p.startsWith(GIVEN)) {
      if (!given) throw new Http(404, 'Nothing listens here.');
      return given.give(req, res, /^[0-9a-f]{48}$/.exec(p.slice(GIVEN.length))?.[0]);
    }

    // A board an agent sends (sent.js): the address is the secret, for that one file and half an hour, and only takes it in.
    if (p.startsWith(SENT_TO)) {
      const token = /^[0-9a-f]{48}$/.exec(p.slice(SENT_TO.length))?.[0];
      if (!sent || !token) throw new Http(404, 'Nothing listens here.');
      if (req.method !== 'PUT') return json(res, 405, { error: 'Send the file here with PUT.' }, { Allow: 'PUT' });
      const { status, message, ...rest } = await sent.put(token, (most) =>
        readRaw(req, most, 'A board file can have 1 MB at most.'),
      );
      return json(res, status, status === 200 ? { ...rest, message } : { error: message });
    }

    // A clip that an agent fetches from a Video card it filled in: the address is the secret, for that one clip and half an hour.
    if (p.startsWith('/shot-clips/')) {
      const token = /^\/shot-clips\/([a-f0-9]{48})$/.exec(p)?.[1];
      if (!shots || !token) throw new Http(404, 'Nothing listens here.');
      if (req.method !== 'GET') return json(res, 405, { error: 'Fetch the clip with GET.' }, { Allow: 'GET' });
      return giveFile(req, res, shots.taken(token));
    }

    // A page that the owner put online for a guest (flyers.js): the address is the secret. No sign-in, and no scripts.
    if (p.startsWith('/i/')) {
      if (!['GET', 'HEAD'].includes(req.method)) throw new Http(405, 'This page can only be opened.');
      const font = /^\/i\/fonts\/([a-z]+)\.woff2$/.exec(p)?.[1],
        [, token, pic] = /^\/i\/([0-9a-f]{32})(\/picture)?$/.exec(p) || [],
        send = (kind, size, file, headers) => {
          res.writeHead(200, { ...headers, 'Content-Type': kind, 'Content-Length': size });
          if (req.method === 'HEAD') return void res.end();
          pipeline(fs.createReadStream(file), res, () => {});
        };
      if (font && Object.hasOwn(FONTS, font)) {
        const file = path.join(DESK_DIR, 'fonts', `${font}.woff2`);
        return send('font/woff2', fs.statSync(file).size, file, {
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
      }
      if (flyers && token && pic) {
        const f = flyers.picture(token);
        if (f) return send(f.kind, f.size, f.path, PICTURE_HEADERS);
      }
      const page = flyers && token && !pic ? flyers.page(token) : null;
      if (page === null)
        return html(
          res,
          404,
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not here</title><body style="font: 18px/1.5 system-ui, sans-serif; max-width: 26em; margin: 20vh auto; padding: 0 24px"><p>This page isn’t online any more. Ask whoever sent you the link.</p></body></html>',
          { 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' },
        );
      res.writeHead(200, FLYER);
      return void res.end(req.method === 'HEAD' ? '' : page);
    }

    // The public websites (site.js), which nginx asks for here (deploy/nginx-sites.conf, nginx-alias.conf). They run cards' code, so they never go out without their sandbox.
    if (p.startsWith('/site/seen/')) {
      // nginx says that a page was opened (site-seen.js). Anybody else gets what an address that isn't there gives.
      const told = req.method === 'GET' && !!site && site.seen.hear(p.slice(11), req.headers);
      res.writeHead(told ? 204 : 404, { 'Cache-Control': 'no-store' });
      return void res.end();
    }
    if (p.startsWith('/site/preview/')) {
      // One before it goes online (site-preview.js). Whoever has its key may see it, for half an hour.
      const page = req.method === 'GET' && site ? await site.previews.at(p.slice(14)) : null;
      res.writeHead(page ? 200 : 404, noStore(SITES_HEADERS));
      return void res.end(page || parkingPage({ name: 'This preview is over' }));
    }
    if (p.startsWith('/site/letter/')) {
      // The message box on one (site-letters.js), a page of its own in a frame there: by the website's name, or its second address. Only nginx says which.
      const at = p.slice(13),
        alias = at.startsWith('at/') ? at.slice(3) : '',
        name = !site ? '' : alias ? site.nameAt(alias) : SITE_NAME.test(at) ? at : '',
        letters = name && !url.search ? site.letters : null, // what stands after a "?" could be a card's, so nothing's there then
        sent = {
          ...noStore(SITES_HEADERS),
          'Content-Security-Policy': letterRules(alias || (name ? `${name}.${site.host}` : 'nothing.invalid')),
        };
      if (req.method === 'POST') {
        const { status, stamp = '' } = letters
          ? letters.take(name, (await readRaw(req, LETTER_BODY)).toString('utf8'), ipOf(req))
          : { status: 404 };
        // The frame has no address, so only "anyone" lets it read this. No sign-in comes along or counts.
        res.writeHead(status, {
          ...sent,
          'Content-Type': 'text/plain; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        });
        return void res.end(stamp);
      }
      if (req.method !== 'GET') throw new Http(405, 'This page can only be opened.');
      const page = letters?.page(name);
      res.writeHead(page ? 200 : 404, sent);
      return void res.end(page || '');
    }
    if (p.startsWith('/site/')) {
      const alias = p.startsWith('/site/at/') ? p.slice(9) : '', // a second address (site-alias.js), whole
        name = p.slice(6),
        SENT = SITES_HEADERS;
      if (!['GET', 'HEAD'].includes(req.method)) throw new Http(405, 'This page can only be opened.');
      const now = alias ? site?.pageAt(alias) : SITE_NAME.test(name) ? site?.page(name) : null,
        tag = now && `"${now.hash}"`;
      if (!now) {
        res.writeHead(404, SENT);
        const host = site?.host;
        return void res.end(
          req.method === 'HEAD'
            ? ''
            : alias
              ? parkingPage({ name: site?.isAlias(alias) ? alias : 'Not here' })
              : /^[a-z0-9-]{2,32}$/.test(name) // what nginx lets through, some of it no name a page can have
                ? parkingPage({ name, host, hint: !!host && siteNameFrom(name) === name })
                : parkingPage({ name: 'Not here' }),
        );
      }
      if (req.headers['if-none-match']?.replace(/^W\//, '') === tag) {
        res.writeHead(304, { ...SENT, ETag: tag });
        return void res.end();
      }
      res.writeHead(200, { ...SENT, ETag: tag });
      return void res.end(req.method === 'HEAD' ? '' : now.page);
    }
    return NEXT;
  };
}
