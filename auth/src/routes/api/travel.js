// Travel mode (../../system/travel.js): how it is, numbers to sign, what was signed, and turning it off. The owner's own page alone.
import { NOT_THERE, Http, readBody, json, NEXT } from '../../system/web.js';

export function makeTravelApi(hetu) {
  const { auth, clientsFor, browsers } = hetu,
    travel = browsers?.travel;
  return async (req, res, url, p, email) => {
    if (p !== '/desk/api/travel' && !p.startsWith('/desk/api/travel/')) return NEXT;
    if (!travel || !clientsFor(email)) throw new Http(404, 'Not found');
    if (auth.rooms?.of(req)) throw new Http(403, NOT_THERE);
    const answer = ({ status, ...rest }) => json(res, status, rest);
    if (p === '/desk/api/travel' && req.method === 'GET') return json(res, 200, travel.state(email));
    if (p === '/desk/api/travel' && req.method === 'DELETE') return answer(travel.off(email));
    if (p === '/desk/api/travel/numbers' && req.method === 'POST')
      return answer(await travel.numbers(email, await readBody(req)));
    if (p === '/desk/api/travel/signed' && req.method === 'POST')
      return answer(await travel.signed(email, await readBody(req)));
    throw new Http(405, 'Not that way.');
  };
}
