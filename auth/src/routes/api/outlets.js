// Cards that reach out of Hetu: clips, invite pages, websites, Gmail, web pages, lights.
import { NAME as SITE_NAME } from '../../cards/site.js';
import { Http, MAX_BODY, readBody, readRaw, json, giveFile, NEXT } from '../../system/web.js';

export function makeOutlets(hetu) {
  /** A light does nothing new while a friend's words that reach its card are unread (friends/visitors.js). Turning it off always works. */
  const lights = (email, card, b, act) => {
    const error = ['start', 'light', 'colours'].includes(b?.do) && hetu.visitors?.stop(email, card);
    return error ? { status: 409, error } : act(email, card, b);
  };
  const {
    auth,
    atDesk,
    browsers,
    drawn,
    desk,
    flyers,
    gmail,
    lamps,
    pages,
    shots,
    site,
    strip,
    trail,
    siteFor,
    flyersFor,
    gmailFor,
    shotsFor,
    browserFor,
    sure,
    mayTouch,
  } = hetu;
  return async (req, res, url, p, email) => {
    // Video cards (shots.js): what's on one, its pictures, and its clips. Only an owner has them, and only this page's own buttons make one.
    if (p.startsWith('/desk/api/shots/')) {
      if (!shotsFor(email)) throw new Http(404, 'Video cards aren’t set up for you here.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        f = /^\/desk\/api\/shots\/file\/([0-9a-f]{32})$/.exec(p);
      if (f && req.method === 'GET') return giveFile(req, res, shots.file(email, f[1]));
      if (p === '/desk/api/shots/limit' && req.method === 'PUT') {
        const { limit } = (await readBody(req)) || {};
        if (shots.raises(email, limit)) sure(req, 'clips', 'limit');
        return answer(shots.setLimit(email, limit));
      }
      // Leave for an agent to press Make (leave.js). Only here: no tool reaches it.
      if (p === '/desk/api/shots/leave' && req.method === 'POST') {
        const b = await readBody(req);
        return answer(shots.leave.give(email, b, sure(req, 'clips', 'leave')));
      }
      if (p === '/desk/api/shots/leave' && req.method === 'DELETE') return answer(shots.leave.end(email));
      const [, card, what = '', id = ''] =
        /^\/desk\/api\/shots\/cards\/([a-z0-9][a-z0-9-]{0,39})(?:\/(refs|clips|make|stop|again)(?:\/([0-9a-f]{32}))?)?$/.exec(
          p,
        ) || [];
      if (!card) throw new Http(404, 'Not found');
      if (!what && req.method === 'GET') return answer(shots.state(email, card));
      const to = `${req.method} ${what}${id ? ' id' : ''}`;
      if (['PUT ', 'PUT refs id', 'DELETE refs id', 'DELETE clips id', 'POST make'].includes(to))
        mayTouch(desk.locks.card(email, card));
      const n = (k) => Number(url.searchParams.get(k) ?? NaN);
      if (to === 'PUT ') return answer(shots.save(email, card, await readBody(req)));
      if (to === 'PUT refs id')
        return answer(shots.addRef(email, card, id, n('from'), n('of'), await readRaw(req, MAX_BODY)));
      if (to === 'DELETE refs id') return answer(shots.dropRef(email, card, id));
      if (to === 'DELETE clips id') return answer(shots.remove(email, card, id));
      if (to === 'POST make') return answer(shots.make(email, card, (await readBody(req))?.seen ?? {}));
      if (to === 'POST stop') return answer(await shots.stop(email, card));
      if (to === 'POST again id') return answer(shots.again(email, card, id));
      throw new Http(405, 'Not that way.');
    }
    // Invite pages (flyers.js): what's on the card, and the owner's own press that puts it online or takes it off. No tool reaches these.
    const flyer = /^\/desk\/api\/flyers\/([a-z0-9][a-z0-9-]{0,39})(\/online)?$/.exec(p);
    if (flyer) {
      if (!flyersFor(email)) throw new Http(404, 'Invite pages are for whoever this Hetu belongs to.');
      const [, card, live] = flyer,
        answer = ({ status, ...rest }) => json(res, status, rest);
      if (!live && req.method === 'GET') return answer(flyers.state(email, card));
      if (live && req.method === 'DELETE')
        return answer(
          await trail.around({ do: 'page-offline', who: email, card }, () => flyers.offline(email, card), {
            safer: true,
          }),
        );
      if (live ? req.method !== 'POST' : req.method !== 'PUT') throw new Http(405, 'Not that way.');
      mayTouch(desk.locks.card(email, card));
      const b = await readBody(req, MAX_BODY);
      return answer(
        live
          ? await trail.around({ do: 'page-online', who: email, card }, () => flyers.online(email, card, b), {
              kind: 'grant',
            })
          : flyers.save(email, card, b),
      );
    }
    // Public websites (site.js): what a card or its chain would put online, and the owner's own press, with a check for exactly that page. No tool reaches these.
    if (
      [
        '/desk/api/site',
        '/desk/api/site/names',
        '/desk/api/site/letters',
        '/desk/api/site/board',
        '/desk/api/site/preview',
        '/desk/api/site/preview/link',
        '/desk/api/site/online',
        '/desk/api/site/story',
        '/desk/api/site/story/back',
      ].includes(p)
    ) {
      if (!siteFor(email)) throw new Http(404, 'Websites are for whoever this Hetu belongs to.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        siteName = (n) => {
          if (!SITE_NAME.test(String(n ?? ''))) throw new Http(400, 'Which website?');
          return String(n);
        },
        // A card's id, or a board with the cards ticked and what the page is called (site-board.js).
        ids = (v) => (Array.isArray(v) ? v.slice(0, 200).map((x) => String(x).slice(0, 40)) : null),
        text = (v) => (typeof v === 'string' ? v.slice(0, 200) : null),
        siteOf = (b) => {
          if (!b?.board) return String(b?.card ?? '').slice(0, 40);
          const all = {
            board: String(b.board).slice(0, 40),
            behind: text(b.behind),
            cards: ids(b.cards),
            saved:
              b.saved && typeof b.saved === 'object'
                ? Object.fromEntries(
                    Object.entries(b.saved)
                      .slice(0, 200)
                      .map(([k, v]) => [k.slice(0, 40), v === true]),
                  )
                : null,
            title: text(b.title),
            by: text(b.by),
            spread: typeof b.spread === 'boolean' ? b.spread : null,
          };
          return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
        };
      if (p === '/desk/api/site/board' && req.method === 'POST') {
        // Only a look, like the GET below: what's ticked is too long for an address.
        const b = (await readBody(req)) || {};
        if (!b.board) throw new Http(400, 'Which board?');
        return answer(
          await site.look(email, siteOf(b), text(b.name)?.slice(0, 80) ?? null, text(b.also)?.slice(0, 80) ?? null),
        );
      }
      if (p === '/desk/api/site/names' && req.method === 'GET') return answer(site.names(email));
      // What visitors of a website wrote (site-letters.js). Its owner's own desk page asks, and nothing else ever does.
      if (p === '/desk/api/site/letters') {
        const e = email.toLowerCase();
        if (req.method === 'GET') return answer(site.letters.list(e, siteName(url.searchParams.get('name'))));
        if (req.method !== 'POST') throw new Http(405, 'Not that way.');
        const b = (await readBody(req)) || {},
          name = siteName(b.name),
          go = () => site.letters.change(e, name, b.do, Number(b.id) || 0);
        if (b.do === 'seen') return answer(go());
        if (!['on', 'off', 'mail', 'no-mail', 'delete', 'empty'].includes(b.do)) throw new Http(400, 'Not that way.');
        return answer(
          await trail.around({ do: `site-letters-${b.do}`, who: email, site: name }, go, { safer: b.do === 'off' }),
        );
      }
      if (p === '/desk/api/site' && req.method === 'GET')
        return answer(
          await site.look(
            email,
            url.searchParams.get('card') || '',
            url.searchParams.get('name')?.slice(0, 80) ?? null,
            url.searchParams.get('also')?.slice(0, 80) ?? null,
          ),
        );
      if (p === '/desk/api/site/online' && req.method === 'DELETE')
        return answer(
          await trail.around(
            { do: 'site-page-offline', who: email, site: siteName(url.searchParams.get('name')) },
            () => site.offline(siteName(url.searchParams.get('name'))),
            { safer: true },
          ),
        );
      // The pages that were online before (site-story.js).
      if (p.startsWith('/desk/api/site/story')) {
        const b = req.method === 'POST' ? (await readBody(req)) || {} : null,
          given = (k) => (b ? b[k] : url.searchParams.get(k)),
          numbered = () => {
            const n = Number(given('n'));
            if (!Number.isInteger(n) || n < 1) throw new Http(400, 'Which page?');
            return n;
          };
        if (p.endsWith('/back')) {
          if (!b) throw new Http(405, 'Not that way.');
          const name = siteName(b.name),
            n = numbered(),
            hash = String(b.hash ?? '');
          if (!/^[0-9a-f]{64}$/.test(hash)) throw new Http(400, 'Look at the page first.');
          return answer(
            await trail.around(
              { do: 'site-page-online', who: email, site: name, back: n, page: hash, ...sure(req, 'publish', hash) },
              () => site.story.back(email, name, n, hash),
              { kind: 'grant' },
            ),
          );
        }
        if (req.method === 'DELETE') {
          const name = siteName(given('name')),
            n = numbered();
          return answer(
            await trail.around({ do: 'site-page-forgotten', who: email, site: name, n }, () =>
              site.story.forget(email, name, n),
            ),
          );
        }
        if (req.method !== 'GET') throw new Http(405, 'Not that way.');
        if (given('n')) return answer(site.story.one(email, siteName(given('name')), numbered()));
        return answer(
          site.story.list(
            email,
            given('name') ? { name: siteName(given('name')) } : { card: String(given('card') ?? '').slice(0, 60) },
          ),
        );
      }
      // The address of a preview for a tab or a phone, made at the press that asks for it.
      if (p === '/desk/api/site/preview/link' && req.method === 'POST') {
        const made = await site.previews.link(email, String((await readBody(req))?.key ?? ''));
        return answer(made ? { status: 200, ...made } : { status: 404, error: 'This preview is over. Open it again.' });
      }
      const showing = p === '/desk/api/site/preview'; // for its owner to look at first (site-preview.js): nothing goes online
      if ((p !== '/desk/api/site/online' && !showing) || req.method !== 'POST') throw new Http(405, 'Not that way.');
      const b = (await readBody(req, 400 * 1024)) || {}, // it may bring a picture of the page (site-picture.js)
        what = siteOf(b),
        name = siteName(b.name),
        also = text(b.also)?.slice(0, 80) ?? '', // its second address (site-alias.js), which the hash covers too
        hash = String(b.hash ?? '');
      if (!/^[0-9a-f]{64}$/.test(hash)) throw new Http(400, 'Look at the page first.');
      if (showing)
        return answer(
          await site.show(email, what, name, hash, also, {
            on: b.on === 'card' ? 'card' : 'window',
            check: b.check === true,
          }),
        );
      return answer(
        await trail.around(
          {
            do: 'site-page-online',
            who: email,
            site: name,
            ...(also ? { also } : {}),
            card: what.board || what,
            page: hash,
            ...sure(req, 'publish', hash),
          },
          () => site.online(email, what, name, hash, b.picture, also),
          { kind: 'grant' },
        ),
      );
    }
    // Gmail cards (gmail.js): the connection, what's on the card, and the owner's own press that makes the drafts. No tool reaches these.
    if (p === '/desk/api/gmail' || p.startsWith('/desk/api/gmail/')) {
      if (!gmailFor(email)) throw new Http(404, 'Gmail cards are for whoever this Hetu belongs to.');
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/api/gmail' && req.method === 'DELETE')
        return answer(
          await trail.around({ do: 'gmail-disconnected', who: email }, () => gmail.disconnect(email), {
            safer: true,
            kind: 'grant',
          }),
        );
      if (p === '/desk/api/gmail/connect' && req.method === 'POST') {
        sure(req, 'gmail');
        return answer(gmail.begin(email, auth.sessionOf(req)?.id));
      }
      const [, card, drafts] = /^\/desk\/api\/gmail\/cards\/([a-z0-9][a-z0-9-]{0,39})(\/drafts)?$/.exec(p) || [];
      if (!card) throw new Http(404, 'Not found');
      if (!drafts && req.method === 'GET') return answer(gmail.state(email, card));
      if (drafts ? req.method !== 'POST' : req.method !== 'PUT') throw new Http(405, 'Not that way.');
      mayTouch(desk.locks.card(email, card));
      const b = (await readBody(req, drafts ? 1024 * 1024 : MAX_BODY)) || {};
      return answer(drafts ? await gmail.make(email, card, b.mails, b.account) : gmail.save(email, card, b));
    }
    // A web page in a Browser card (pages.js): whether its site lets it be shown.
    if (pages && p === '/desk/api/page' && req.method === 'POST') {
      const { status, ...rest } = await pages.check(email, (await readBody(req))?.url);
      // Where it can open instead: in the browser of the owner's own computer.
      const far =
        (rest.shows === null || ['refuses', 'http'].includes(rest.why)) && browserFor(email)
          ? browsers.where(email)
          : null;
      return json(res, status, { ...rest, ...(far ? { far } : {}) });
    }
    // A Browser card (browsers.js): its page as it changes, and what's pressed there.
    const web = /^\/desk\/api\/browser\/([a-z0-9][a-z0-9-]{0,39})(\/live|\/taken)?$/.exec(p);
    if (web) {
      if (!browserFor(email)) throw new Http(404, 'Browser cards aren’t set up here.');
      const still = () => atDesk(req) === email; // signed out, or cut off: the page closes
      if (web[2] === '/taken' && req.method === 'GET')
        return json(res, 200, { taken: browsers.taken.whole(email, web[1]) });
      if (web[2] === '/live' && req.method === 'GET')
        return browsers.watch(email, web[1], res, url.searchParams.get('by') || '', still);
      if (!web[2] && req.method === 'POST') {
        const { status, ...rest } = await browsers.act(email, web[1], await readBody(req), still);
        return json(res, status, rest);
      }
      throw new Http(404, 'Not found');
    }
    // A heavy card that a computer of the owner's draws for this screen (drawn.js). Only for a sign-in, never for a program's pass or in Work.
    if (p === '/desk/api/draw') {
      const s = auth.sessionOf(req);
      if (!drawn || !s || s.email !== email || !auth.isOwner(email) || auth.profiles.inside(req))
        throw new Http(404, 'Not found');
      if (req.method === 'GET') return json(res, 200, { places: drawn.places(email) });
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const { status, ...rest } = await drawn.act(email, s.id, await readBody(req));
      return json(res, status, rest);
    }
    // A Lights card with real lamps (lights.js), on a computer of the owner's.
    const lit = /^\/desk\/api\/lights\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
    if (lit && req.method === 'POST') {
      if (!lamps || !auth.isOwner(email)) throw new Http(404, 'Lamps aren’t set up here.');
      const { status, ...rest } = lights(email, lit[1], await readBody(req), lamps.act);
      return json(res, status, rest);
    }
    // A Real light card with a strip at home (strip.js), through a computer of the owner's.
    const strips = /^\/desk\/api\/strip\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
    if (strips && req.method === 'POST') {
      if (!strip || !auth.isOwner(email)) throw new Http(404, 'Strips aren’t set up here.');
      const { status, ...rest } = lights(email, strips[1], await readBody(req), strip.act);
      return json(res, status, rest);
    }
    return NEXT;
  };
}
