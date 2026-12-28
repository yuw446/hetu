// Boards made of a repo, and maps of code.
import { RUN_PATH } from '../../custom/code-run.js';
import { Http, MAX_INTO, readBody, json, NEXT } from '../../system/web.js';

export function makeReposAndMaps(hetu) {
  const { auth, maps, repos } = hetu;
  return async (req, res, url, p, email) => {
    // A map's parts, for the cards of a board made from one (map.js), and the Repo card (repo.js), which is for an owner.
    const map = /^\/desk\/api\/maps\/(m[a-f0-9]{10})$/.exec(p);
    if (maps && map && req.method === 'GET') {
      const { status, ...rest } = maps.get(email, map[1]);
      return json(res, status, rest);
    }
    const code = /^\/desk\/api\/maps\/(m[a-f0-9]{10})\/(\d{1,2})\/code$/.exec(p);
    if (code && req.method === 'GET') {
      if (!repos || !auth.isOwner(email)) throw new Http(404, 'The Repo card is for Fran.');
      const { status, ...rest } = await repos.code(
        email,
        code[1],
        Number(code[2]),
        String(url.searchParams.get('file') ?? ''),
      );
      return json(res, status, status === 200 ? { ...rest, runner: RUN_PATH } : rest);
    }
    const into = /^\/desk\/api\/maps\/(m[a-f0-9]{10})\/(\d{1,2})\/inside$/.exec(p);
    if (into && req.method === 'POST') {
      if (!repos || !auth.isOwner(email)) throw new Http(404, 'The Repo card is for Fran.');
      const { status, ...rest } = await repos.inside(
        email,
        into[1],
        Number(into[2]),
        (await readBody(req, MAX_INTO)) || {},
      );
      return json(res, status, rest);
    }
    const repo = /^\/desk\/api\/repo\/([a-z0-9][a-z0-9-]{0,39})(\/board)?$/.exec(p);
    if (repo) {
      if (!repos || !auth.isOwner(email)) throw new Http(404, 'The Repo card is for Fran.');
      const { status, ...rest } =
        req.method === 'GET' && !repo[2]
          ? repos.state(email, repo[1])
          : req.method !== 'POST'
            ? { status: 405, error: 'Not that way.' }
            : repo[2]
              ? repos.make(
                  email,
                  repo[1],
                  await readBody(req).then((b) => ({
                    ask: b?.ask === true,
                    board: String(b?.board ?? '').slice(0, 40),
                  })),
                )
              : repos.look(email, repo[1], (await readBody(req))?.repo);
      return json(res, status, rest);
    }
    // A repo's board: whether the repo has moved on (?again: they asked), what an update would do, and doing it.
    const renew = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/repo(\/plan|\/update)?$/.exec(p);
    if (renew) {
      if (!repos || !auth.isOwner(email)) throw new Http(404, 'The Repo card is for Fran.');
      const [, id, what] = renew,
        get = req.method === 'GET';
      if (!get && req.method !== 'POST') throw new Http(405, 'Not that way.');
      const { status, ...rest } =
        !what && get
          ? await repos.moved(email, id, url.searchParams.has('again'))
          : what === '/plan'
            ? get
              ? repos.plan(email, id)
              : repos.renew(email, id)
            : what && !get
              ? repos.update(email, id)
              : { status: 404, error: 'Not found' };
      return json(res, status, rest);
    }
    return NEXT;
  };
}
