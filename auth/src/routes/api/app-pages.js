// Cards that show a page of a connected app (agents/app-cards.js): what's on one, a look at it now, and choosing its page. Only the owner's desk, and no tool.
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeAppPagesApi(hetu) {
  const { apps, auth, desk, mayTouch } = hetu;
  return async (req, res, url, p, email) => {
    const [, card, step = ''] = /^\/desk\/api\/app-pages\/([a-z0-9][a-z0-9-]{0,39})(?:\/(look|find))?$/.exec(p) || [];
    if (!card) return NEXT;
    if (!apps || !auth.isOwner(email)) throw new Http(404, 'Connected apps are for whoever this Hetu belongs to.');
    const answer = ({ status, ...rest }) => json(res, status, rest),
      to = `${req.method} ${step}`.trim();
    if (to === 'GET') return answer(await apps.cards.shown(email, card));
    const b = (await readBody(req)) || {};
    if (to === 'POST look') return answer(await apps.cards.look(email, card, b.now === true));
    if (to === 'POST find') return answer(await apps.cards.find(email, card, String(b.app), String(b.words ?? '')));
    if (to === 'PUT') {
      mayTouch(desk.locks.card(email, card));
      return answer(await apps.cards.choose(email, card, String(b.app), String(b.what ?? '')));
    }
    throw new Http(405, 'Not that way.');
  };
}
