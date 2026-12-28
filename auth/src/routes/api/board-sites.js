// The sites of one board (custom/board-sites.js), under /desk/api/sites/boards/<id>. For whoever has custom cards, as the other sites (keys.js).
// Whatever lets a board's cards ask more needs a fresh check for just that. What only takes away needs none.
import { WAYS, strictness } from '../../../desk/custom/board-sites.js';
import { siteIn } from '../../custom/sites.js';
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeBoardSitesApi(hetu) {
  const { auth, sites, trail, sure } = hetu;
  const boardSites = sites?.boards;
  return async (req, res, url, p, email) => {
    if (!p.startsWith('/desk/api/sites/boards/')) return NEXT;
    const at = /^\/desk\/api\/sites\/boards\/([a-z0-9-]{1,40})\/(way|open|blocked)(?:\/([a-z0-9.-]{4,253}))?$/.exec(p);
    if (!boardSites || !at || !auth.profiles.makes(email)) throw new Http(404, 'Not found');
    const [, board, what, host] = at,
      note = { who: email, board },
      answer = ({ status, ...rest }) => json(res, status, rest);
    if (what === 'way' && !host && req.method === 'PUT') {
      const { way, open = [] } = (await readBody(req)) || {};
      if (!WAYS.includes(way)) throw new Http(400, 'Choose one of the three.');
      if (!Array.isArray(open) || open.length > 200 || !open.every((x) => typeof x === 'string'))
        throw new Http(400, 'open is a list of sites.');
      const hosts = [...new Set(open.map((x) => siteIn(x) || x))].sort(),
        had = boardSites.said(email, board).open,
        more = hosts.filter((x) => !had.includes(x)),
        opens = more.length > 0 || boardSites.looser(email, board, way);
      return answer(
        await trail.around(
          {
            do: 'board-sites-way',
            ...note,
            way,
            ...(opens ? sure(req, 'sites', `board ${board} ${strictness(way)} ${more.join(' ')}`) : {}),
            ...(more.length ? { sites: more.join(' ').slice(0, 1000) } : {}),
          },
          () => boardSites.setWay(email, board, way, hosts),
          { kind: 'grant', safer: !opens },
        ),
      );
    }
    if (what !== 'way' && !host && req.method === 'POST') {
      const { host: typed } = (await readBody(req)) || {},
        site = siteIn(typed);
      return answer(
        await trail.around(
          {
            do: `board-site-${what}`,
            ...note,
            ...(what === 'open' ? sure(req, 'sites', `board ${board} open ${site || typed}`) : {}),
            ...(site ? { site } : {}),
          },
          () => boardSites.add(email, board, typed, what),
          { kind: 'grant', safer: what === 'blocked' },
        ),
      );
    }
    if (what !== 'way' && host && req.method === 'DELETE')
      return answer(
        await trail.around(
          {
            do: `board-site-${what}-off`,
            ...note,
            ...(what === 'blocked' ? sure(req, 'sites', `board ${board} unblock ${host}`) : {}),
            site: host,
          },
          () => boardSites.remove(email, board, what, host),
          { kind: 'grant', safer: what === 'open' },
        ),
      );
    throw new Http(404, 'Not found');
  };
}
