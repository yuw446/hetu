// Routines (agents/routines.js): what there is, one list of suggested changes, and the owner's presses, and the security check beside them. Only the desk's page comes here, in Personal.
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeRoutinesApi(hetu) {
  const { auth, routines, safety, sure } = hetu;
  return async (req, res, url, p, email) => {
    // The security check (agents/security-check.js). No fresh check: it only looks, and what can be ended only allows less.
    if (p === '/desk/api/security-check') {
      if (!safety || !auth.isOwner(email)) throw new Http(404, 'Not found');
      if (req.method === 'GET') return json(res, 200, { check: safety.state(email) });
      if (req.method !== 'POST') throw new Http(405, 'Not that way.');
      const { status, ...rest } = await safety.act(email, (await readBody(req)) || {});
      return json(res, status, rest);
    }
    const at = /^\/desk\/api\/routines(?:\/([a-f0-9]{24}))?$/.exec(p);
    if (!at) return NEXT;
    if (!routines || !auth.isOwner(email)) throw new Http(404, 'Not found');
    if (req.method === 'GET') {
      const got = at[1] ? routines.set(email, at[1]) : routines.state(email);
      if (!got) throw new Http(404, 'That list is gone.');
      return json(res, 200, got);
    }
    if (at[1] || req.method !== 'POST') throw new Http(405, 'Not that way.');
    const b = (await readBody(req)) || {};
    if (routines.asks(email, b)) sure(req, 'routine', String(b.id));
    const { status, ...rest } = routines.act(email, b);
    return json(res, status, rest);
  };
}
