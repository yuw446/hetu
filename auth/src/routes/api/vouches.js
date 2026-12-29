// Vouching (../../people/vouches.js), for the page in Settings. Only for someone who's signed in themselves, in Personal: not a program with a pass,
// an owner, or the copy on a computer. The address is always in the body, so that no server's log of addresses gets one.
import { NOT_THERE, Http, readBody, json, NEXT } from '../../system/web.js';

export function makeVouchesApi(hetu) {
  const { auth, home } = hetu;
  return async (req, res, url, p, email) => {
    if (p !== '/desk/api/vouches') return NEXT;
    if (home || auth.isOwner(email) || auth.sessionEmail(req) !== email) throw new Http(404, 'Not found');
    if (auth.rooms?.of(req)) throw new Http(403, NOT_THERE);
    const { vouches } = auth.sharing,
      here = auth.maySignIn;
    if (req.method === 'POST') {
      const b = (await readBody(req, 4 * 1024)) || {},
        does = {
          ask: () => vouches.ask(email, b.email),
          yes: () => vouches.answer(email, b.email, true, here),
          no: () => vouches.answer(email, b.email, false, here),
          end: () => vouches.end(email, b.email),
          'end-for': () => vouches.endFor(email, b.email),
        };
      if (!Object.hasOwn(does, b.do)) throw new Http(400, 'Send { "do", "email" }.');
      const r = does[b.do]();
      if (r.error) throw new Http(r.status, r.error);
    } else if (req.method !== 'GET') throw new Http(405, 'Method not allowed');
    return json(res, 200, vouches.mine(email, here));
  };
}
