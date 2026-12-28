// Copying a board from Personal to Work (../../boards/work-copy.js): what would go, and doing it. Only for the person themselves, with Personal open. In Work
// this address isn't there (IN_WORK in ../../people/profiles.js).
import { makeWorkCopy } from '../../boards/work-copy.js';
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeToWork(hetu) {
  const { auth, desk, made, files, trail, sites } = hetu,
    copies =
      files && made
        ? makeWorkCopy({ desk, made, files, workOf: auth.profiles.workOf, boardSites: sites?.boards })
        : null;
  return async (req, res, url, p, email) => {
    const m = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/work$/.exec(p);
    if (!m) return NEXT;
    // A program that shows the desk has a pass and no session, so it can't.
    if (!copies || auth.sessionEmail(req) !== email || !auth.profiles.workOf(email)) throw new Http(404, 'Not found');
    if (req.method === 'GET') {
      const { status, ...rest } = copies.look(email, m[1]);
      return json(res, status, rest);
    }
    if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
    const { status, ...rest } = await copies.copy(email, m[1], await readBody(req));
    if (status === 200) trail.tell({ do: 'copied-to-work', who: email, board: m[1], count: rest.count }, 'grant');
    return json(res, status, rest);
  };
}
