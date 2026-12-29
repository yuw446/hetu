// Which profile is open here, opening the other one, and what the desk begins with in Work (../../people/profiles.js).
import { markOf } from '../../people/profiles.js';
import { Http, readBody, json, jsonSmall, NEXT } from '../../system/web.js';

export function makeProfile(hetu) {
  const { auth, sure, trail, desk, made, talks, clients, shutFor, keysFor, notesFor, aiFor, liveFor, talksRev } = hetu;
  return async (req, res, url, p, space) => {
    const at = auth.profiles.inside(req);
    if (p === '/desk/api/profile') {
      // A program that shows the desk has a pass and no session, and stays in Personal.
      const s = auth.anySession(req);
      if (!auth.profiles.may(s?.email)) throw new Http(404, 'Not found');
      if (req.method === 'GET') return json(res, 200, { open: at?.name ?? 'personal' });
      if (req.method !== 'PUT') throw new Http(405, 'Method not allowed');
      const { open, keep } = (await readBody(req)) || {},
        CLEAR = { 'Clear-Site-Data': '"cache"' }; // pages of Personal's cards that the browser may still have
      // Keeping this browser in Work, or no longer (../../people/keep.js). Beginning asks nothing, as it only takes away.
      if (keep === true) {
        if (auth.check.way(s.email) !== 'passkey')
          throw new Http(409, 'Add a passkey first, in Settings. It’s what opens Personal here again.');
        const cookie = auth.keep.keep(req, s, res);
        auth.profiles.open(req, 'work');
        auth.check.end(s.id);
        trail.tell({ do: 'browser-kept', who: s.email }, 'door');
        return json(res, 200, { open: 'work', kept: true }, { 'Set-Cookie': cookie, ...CLEAR });
      }
      const leaves = keep === false ? 'unkeep' : open === 'personal' && auth.keep.holds(s) ? 'visit' : '';
      if (leaves) {
        if (!auth.keep.kept(s)) throw new Http(409, 'This browser isn’t kept in Work.');
        if (auth.check.way(s.email) !== 'passkey')
          throw new Http(409, 'This takes a passkey, and you have none. Add one in another browser.');
        trail.act(
          { do: leaves === 'visit' ? 'browser-visit' : 'browser-freed', who: s.email, ...sure(req, leaves) },
          'grant',
        );
        if (leaves === 'unkeep') {
          auth.keep.free(req, s);
          auth.profiles.open(req, at?.name ?? 'personal'); // it stays as it is
          return json(res, 200, { open: at?.name ?? 'personal', kept: false });
        }
        auth.keep.visit(s);
      }
      if (open === 'work' && auth.keep.kept(s) && !auth.keep.holds(s)) {
        auth.profiles.open(req, open);
        auth.keep.close(s, res);
        auth.check.end(s.id);
        return json(res, 200, { open }, CLEAR);
      }
      if (!auth.profiles.open(req, open)) throw new Http(400, 'Send { "open": "work" } or "personal".');
      return json(res, 200, { open });
    }
    // Said on its own, and not as Personal's with parts left out: what's added there later doesn't come along by itself.
    // email is what the page keeps its copies under, so it's the space. person is who's signed in.
    if (at && p === '/desk/api/state' && req.method === 'GET') {
      const s = auth.anySession(req),
        mark = auth.keep.again(req, s);
      if (mark) res.setHeader('Set-Cookie', mark);
      if (auth.keep.over(s)) res.setHeader('Clear-Site-Data', '"cache"');
      return jsonSmall(req, res, 200, {
        email: space,
        whose: markOf(space),
        person: at.person,
        profile: at.name,
        worked: true,
        apps: [],
        boards: desk.look(space),
        shut: shutFor(space),
        makers: {},
        settings: { ...desk.settings(space), canDev: false }, // Developer mode is Work's own; what it opens for an owner goes by canDev
        made: made?.list(space) || [],
        keys: keysFor(space),
        notes: notesFor(space),
        ai: aiFor(space),
        makes: auth.profiles.makes(space),
        library: null,
        packages: null,
        connectors: auth.connectorsFor(space),
        ...(talks && clients ? { chats: true, talks: talksRev(space) } : {}), // of its cards, and a computer of Work's to answer there
        ...(liveFor(space) ? { ais: true } : {}),
        ...(auth.keep.kept(s) ? { kept: true } : {}),
      });
    }
    return NEXT;
  };
}
