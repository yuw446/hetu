// The desk's API (/desk/api/): who asks, and whether it comes from the desk itself. Then each file in api/ in turn, until one answers.
import { Http, json, NEXT } from '../system/web.js';
import { another, answersInWork } from '../people/profiles.js';
import { makeProfile } from './api/profile.js';
import { makeToWork } from './api/to-work.js';
import { makeOwnDesk } from './api/own.js';
import { makeAis } from './api/ais.js';
import { makeAllowedList } from './api/allowed.js';
import { makeLinked } from './api/linked.js';
import { makeAppPagesApi } from './api/app-pages.js';
import { makeNotes } from './api/notes.js';
import { makeAiCards } from './api/ai.js';
import { makeOutlets } from './api/outlets.js';
import { makeFriendsApi } from './api/friends.js';
import { makeChanges } from './api/changes.js';
import { makeAgents } from './api/agents.js';
import { makeRoutinesApi } from './api/routines.js';
import { makeCards } from './api/cards.js';
import { makeCustom } from './api/made.js';
import { makeKeysAndSites } from './api/keys.js';
import { makeBoardSitesApi } from './api/board-sites.js';
import { makeComputers } from './api/computers.js';
import { makeTravelApi } from './api/travel.js';
import { makeLendingApi } from './api/lending.js';
import { makeVouchesApi } from './api/vouches.js';
import { makeSharing } from './api/sharing.js';
import { makeReposAndMaps } from './api/repos.js';
import { makeBoards } from './api/boards.js';

/** Where the desk sends a yes or a no to something that waits. */
const ANSWERS = new Set(
  [
    'ais/boards',
    'ais/answer',
    'ais/asked',
    'ais/more',
    'ais/access',
    'ais/sent',
    'linked/answer',
    'ai/decide',
    'uses/press',
    'tour',
    'looks',
    'visitor-wishes',
  ].map((x) => `/desk/api/${x}`),
);

export function makeApi(hetu) {
  const { auth, desk, atDesk, pings } = hetu;
  const all = [
    makeProfile,
    makeToWork,
    makeOwnDesk,
    makeAis,
    makeAllowedList,
    makeLinked,
    makeAppPagesApi,
    makeNotes,
    makeAiCards,
    makeOutlets,
    makeFriendsApi,
    makeChanges,
    makeAgents,
    makeRoutinesApi,
    makeCards,
    makeCustom,
    makeBoardSitesApi,
    makeKeysAndSites,
    makeComputers,
    makeTravelApi,
    makeLendingApi,
    makeVouchesApi,
    makeSharing,
    makeReposAndMaps,
    makeBoards,
  ].map((make) => make(hetu));
  return async (req, res, url, p) => {
    if (!(desk && p.startsWith('/desk/api/'))) return NEXT;
    const email = atDesk(req); // the space whose things these are. Whoever needs the person asks auth.sessionEmail
    if (!email) throw new Http(401, 'Sign in first.');
    // Changes come only from the desk page itself: fetch sends Origin on PUT and DELETE.
    if (req.method !== 'GET' && String(req.headers.origin || '').toLowerCase() !== auth.baseOrigin)
      throw new Http(403, 'That has to come from Hetu itself.');
    // Before anything is read or changed: a tab may still have the boards of the profile that was open before (desk/shared/whose.js).
    if (another(req, url, email))
      return json(res, 409, { error: 'Another profile is open now. Reload the page.' }, { 'X-Hetu-Whose': 'another' });
    if (auth.profiles.inside(req) && !answersInWork(req.method, p)) throw new Http(404, 'Not found');
    const session = auth.anySession?.(req);
    if (session) auth.keep.during(session.id, res); // so that keeping this browser in Work ends what it still hears of Personal
    for (const answer of all)
      if ((await answer(req, res, url, p, email)) !== NEXT) {
        if (req.method === 'POST' && res.statusCode === 200 && ANSWERS.has(p)) pings?.answered(email);
        return;
      }
  };
}
