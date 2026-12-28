// API keys, and the sites that cards may ask.
import { FOR_ALL, SEARCH } from '../../people/keys.js';
import { MODES, siteIn } from '../../custom/sites.js';
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeKeysAndSites(hetu) {
  const { auth, ai, calls, way, desk, gate, keys, sites, trail, uses, keysFor, sure, asSeen, mayTouch, visitors } =
    hetu;
  /** What a card sends out waits while a friend's words that reach it are unread (friends/visitors.js). */
  const sends = (email, b, go) => {
    const error = visitors?.stop(email, String(b?.card ?? ''));
    return error ? { status: 409, error } : go(b);
  };
  return async (req, res, url, p, email) => {
    // API keys (keys.js): what's saved (never a key itself), adding and removing one, which cards may use it, and a card's request.
    if (p === '/desk/api/keys' || p.startsWith('/desk/api/keys/')) {
      if (!keysFor(email)) throw new Http(404, 'API keys aren’t set up here.');
      const owner = auth.profiles.makes(email);
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/api/keys' && req.method === 'GET') {
        const since = url.searchParams.get('since'),
          at = Number(since);
        return json(res, 200, {
          keys: keys.list(email, since !== null && at > 0 && Number.isSafeInteger(at) ? at : null),
          ...gate?.state(email),
          left: keys.leftOnly(email),
          open: uses && owner ? uses.opened(email) : [],
        });
      }
      // Key cards (keycards.js): pause one, allow a card whose cord has no yes yet, and let a key work only where it's plugged in.
      // The switch of a service whose key is gone: it can only be turned off.
      if (p === '/desk/api/keys/left' && gate && req.method === 'PUT') {
        const { place } = (await readBody(req)) || {};
        if (!keys.leftOnly(email).some((x) => x.place === place)) throw new Http(404, 'That’s off already.');
        sure(req, 'open-key', String(place));
        return answer(gate.setOnly(email, place, false));
      }
      const via = /^\/desk\/api\/keys\/(?:(paused|cords)\/([a-z0-9][a-z0-9-]{0,39})|(key-[a-f0-9]{12})\/only)$/.exec(p);
      if (via && gate && req.method === 'PUT') {
        const b = (await readBody(req)) || {};
        if (via[1] === 'paused') {
          if (b.on !== true) mayTouch(desk.locks.card(email, via[2]));
          return answer(gate.setPaused(email, via[2], b.on === true));
        }
        if (via[1] === 'cords') {
          mayTouch(desk.locks.card(email, via[2]));
          mayTouch(desk.locks.card(email, String(b.card)));
          asSeen(email, { card: String(b.card) }, b);
          return answer(gate.allow(email, String(b.board), { ...b, via: via[2] }, keys.hostOf(email, String(b.key))));
        }
        const place = keys.placeOf(email, via[3]);
        if (!place) throw new Http(404, 'That key is gone.');
        if (b.on !== true) sure(req, 'open-key', place);
        return answer(gate.setOnly(email, place, b.on === true));
      }
      if (p === '/desk/api/keys' && req.method === 'POST') {
        const b = (await readBody(req)) || {};
        if (!owner && ![...FOR_ALL, SEARCH].includes(b.service))
          throw new Http(403, 'Only whoever this Hetu belongs to can add a key for that service.');
        return answer(
          await trail.around(
            {
              do: 'key-added',
              who: email,
              ...sure(req, 'key', String(b.service ?? '')),
              service: String(b.service ?? '').slice(0, 20),
            },
            () => keys.add(email, b),
            { kind: 'grant' },
          ),
        );
      }
      const k = /^\/desk\/api\/keys\/(key-[a-f0-9]{12})(?:\/(send)|\/cards\/([a-z0-9-]{1,40}))?$/.exec(p);
      if (k && !k[2] && !k[3] && req.method === 'DELETE')
        return answer(
          await trail.around({ do: 'key-removed', who: email, key: k[1] }, () => keys.remove(email, k[1]), {
            safer: true,
            kind: 'grant',
          }),
        );
      if (k && !owner) throw new Http(404, 'Not found'); // the rest is for custom cards, which are an owner's
      if (k?.[2] && req.method === 'POST')
        return answer(await sends(email, await readBody(req), (b) => keys.send(email, k[1], b)));
      if (k?.[3] && req.method === 'PUT') {
        const b = (await readBody(req)) || {};
        mayTouch(desk.locks.card(email, k[3]));
        asSeen(email, { card: k[3] }, b);
        return answer(
          await trail.around(
            { do: 'key-on', who: email, key: k[1], card: k[3], version: String(b.stamp ?? '').slice(0, 16) },
            () => keys.allow(email, k[1], k[3], b),
            { kind: 'grant' },
          ),
        );
      }
      if (k?.[3] && req.method === 'DELETE')
        return answer(
          await trail.around(
            { do: 'key-off', who: email, key: k[1], card: k[3] },
            () => keys.refuse(email, k[1], k[3]),
            { safer: true, kind: 'grant' },
          ),
        );
      throw new Http(404, 'Not found');
    }
    // Sites a custom card may ask without a key (sites.js), and those requests. For owners, like the cards.
    if (p === '/desk/api/sites' || p.startsWith('/desk/api/sites/')) {
      if (!sites || !auth.profiles.makes(email)) throw new Http(404, 'Not found');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        note = { who: email };
      if (p === '/desk/api/sites' && req.method === 'GET')
        return json(res, 200, {
          ...sites.state(email),
          boards: sites.boards?.state(email) ?? {},
          paused: !!way?.paused(email),
          calls: (auth.isOwner(email) && calls?.yeses(email)) || [],
          waiting: (auth.isOwner(email) && ai?.waiting(email)) || [],
        });
      // The one switch for all that cards ask on the internet (system/gate.js), and an API call card's yes, taken back (cards/api-calls.js).
      if (p === '/desk/api/sites/paused' && way && req.method === 'PUT') {
        const on = ((await readBody(req)) || {}).on === true;
        if (!on) sure(req, 'sites', 'go on');
        return answer(way.pause(email, on));
      }
      const call = /^\/desk\/api\/sites\/calls\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p)?.[1];
      if (call && calls && req.method === 'DELETE') return answer(calls.takeBack(email, call));
      if (p === '/desk/api/sites/send' && req.method === 'POST')
        return answer(await sends(email, await readBody(req), (b) => sites.send(email, b)));
      if (p === '/desk/api/sites/mode' && req.method === 'PUT') {
        const { mode } = (await readBody(req)) || {};
        return answer(
          await trail.around(
            {
              do: 'site-mode',
              ...note,
              ...(mode === 'each' ? {} : sure(req, 'sites', `mode ${mode}`)),
              ...(MODES.includes(mode) ? { mode } : {}),
            },
            () => sites.setMode(email, mode),
            { kind: 'grant', safer: mode === 'each' },
          ),
        );
      }
      const list = /^\/desk\/api\/sites\/(open|blocked)$/.exec(p)?.[1];
      if (list && req.method === 'POST') {
        const { host } = (await readBody(req)) || {},
          site = siteIn(host);
        return answer(
          await trail.around(
            {
              do: `site-${list}`,
              ...note,
              ...(list === 'open' ? sure(req, 'sites', `open ${site || host}`) : {}),
              ...(site ? { site } : {}),
            },
            () => sites.add(email, host, list),
            { kind: 'grant', safer: list === 'blocked' },
          ),
        );
      }
      const one = /^\/desk\/api\/sites\/(?:(open|blocked)|cards\/([a-z0-9][a-z0-9-]{0,39}))\/([a-z0-9.-]{4,253})$/.exec(
        p,
      );
      if (one?.[1] && req.method === 'DELETE')
        return answer(
          await trail.around(
            {
              do: `site-${one[1]}-off`,
              ...note,
              ...(one[1] === 'blocked' ? sure(req, 'sites', `unblock ${one[3]}`) : {}),
              site: one[3],
            },
            () => sites.remove(email, one[1], one[3]),
            { kind: 'grant', safer: one[1] === 'open' },
          ),
        );
      if (one?.[2] && req.method === 'PUT') {
        const b = (await readBody(req)) || {},
          { stamp } = b;
        mayTouch(desk.locks.card(email, one[2]));
        asSeen(email, { card: one[2] }, b);
        return answer(
          await trail.around(
            { do: 'site-on', ...note, site: one[3], card: one[2], version: String(stamp ?? '').slice(0, 16) },
            () => sites.allow(email, one[2], one[3], stamp),
            { kind: 'grant' },
          ),
        );
      }
      if (one?.[2] && req.method === 'DELETE')
        return answer(
          await trail.around(
            { do: 'site-off', ...note, site: one[3], card: one[2] },
            () => sites.refuse(email, one[2], one[3]),
            { kind: 'grant', safer: true },
          ),
        );
      throw new Http(404, 'Not found');
    }
    return NEXT;
  };
}
