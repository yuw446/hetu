// What Fran allowed that still counts, and taking one of them back (src/agents/allowed.js). Neither wants a fresh check, since nothing is allowed here.
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeAllowedList(hetu) {
  const { allowed } = hetu;
  return async (req, res, url, p, email) => {
    if (p !== '/desk/api/allowed' && p !== '/desk/api/allowed/back') return NEXT;
    if (!allowed) throw new Http(404, 'Not found');
    if (p === '/desk/api/allowed' && req.method === 'GET') return json(res, 200, await allowed.list(email));
    if (p === '/desk/api/allowed/back' && req.method === 'POST') {
      const { status, ...rest } = await allowed.back(email, await readBody(req));
      return json(res, status, rest);
    }
    throw new Http(405, 'Not that way.');
  };
}
