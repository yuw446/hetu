// Lending the owner's computers to friends (../../system/loans.js): the owner's part of it, and the friend's yes. No tool of an agent's reaches these.
import { NOT_THERE, Http, readBody, json, NEXT } from '../../system/web.js';
import { checkFor } from '../../system/loans.js';

export function makeLendingApi(hetu) {
  const { auth, clients, clientsFor, sure } = hetu;
  return async (req, res, url, p, email) => {
    const answer = ({ status, ...rest }) => json(res, status, rest);
    // A friend agrees that whoever lends it can see what goes there. It counts from their own page only.
    const yes = /^\/desk\/api\/lent\/(ln-[0-9a-f]{16})$/.exec(p)?.[1];
    if (yes && req.method === 'POST') {
      if (!clients?.loans) throw new Http(404, 'Not found');
      if (auth.rooms?.of(req)) throw new Http(403, NOT_THERE);
      return answer(clients.loans.agree(email, yes, (await readBody(req))?.words));
    }
    if (p !== '/desk/api/lending' && !p.startsWith('/desk/api/lending/')) return NEXT;
    if (!clientsFor(email)) throw new Http(404, 'Computers are for Fran.');
    const { loans } = clients;
    if (p === '/desk/api/lending') {
      if (req.method === 'GET')
        return json(res, 200, { ...loans.state(email), people: loans.whom(auth.sharing.tree().map((m) => m.email)) });
      if (req.method === 'POST') {
        const b = (await readBody(req)) || {},
          l = loans.wanted(email, b);
        return answer(l.error ? l : loans.lend(email, b, sure(req, 'lend', checkFor(l.to, l.computer))));
      }
      if (req.method === 'DELETE') return answer(loans.stop(email));
    }
    const [, id, picture] = /^\/desk\/api\/lending\/(ln-[0-9a-f]{16})(\/picture)?$/.exec(p) ?? [];
    if (id && req.method === 'DELETE') return answer(picture ? loans.stopPicture(email, id) : loans.stop(email, id));
    throw new Http(404, 'Not found');
  };
}
