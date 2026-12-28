// Packages, copying and moving cards, the library, and boards as files.
import { Http, MAX_BODY, readBody, readRaw, json, NEXT } from '../../system/web.js';

export function makeSharing(hetu) {
  const {
    asCode,
    auth,
    ai,
    copies,
    linked,
    pastes,
    files,
    judge,
    library,
    moves,
    packages,
    trail,
    packagesFor,
    sure,
    sensitiveFor,
  } = hetu;
  return async (req, res, url, p, email) => {
    /** New cards for the page to place. Some may be sensitive, as the ones they were made from: it's in the log, and the page hears of it. */
    const put = ({ status, marked = [], ...rest }) => {
      if (marked.length) trail.tell({ do: 'sensitive-on', who: email, cards: marked, count: marked.length }, 'grant');
      return json(res, status, { ...rest, ...(marked.length ? { sensitive: sensitiveFor(req, email) } : {}) });
    };
    // Packages (packages.js): new types of card, and the one item each such card was given. Only from the desk: no tool comes here.
    const pack = /^\/desk\/api\/packages(?:\/(file\/)?([a-f0-9]{32}|[a-f0-9]{64}))?$/.exec(p),
      thing = /^\/desk\/api\/things(?:\/(cards|items)\/([a-z0-9-]{1,40}))?$/.exec(p);
    if (pack || thing) {
      if (!packagesFor(email)) throw new Http(404, 'Packages are for whoever this Hetu belongs to.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        get = req.method === 'GET',
        post = req.method === 'POST';
      const noted = (what, fn) => trail.around({ who: email, ...what }, fn, { kind: 'grant' });
      if (pack) {
        const [, file, id] = pack;
        if (!id && get) return answer(packages.list(email));
        if (id && file && get) return answer(await packages.open(email, id));
        if (id && !file && get) return answer(packages.get(email, id));
        if (id && post) {
          const seen = file ? String((await readBody(req))?.hash ?? '') : id;
          return answer(
            await noted({ do: 'package-added', version: seen.slice(0, 16) }, () =>
              packages.install(email, file ? { file: id, seen } : { hash: id }),
            ),
          );
        }
        if (id && !file && req.method === 'DELETE') {
          const r = packages.remove(email, id);
          if (r.status === 200) trail.tell({ do: 'package-removed', who: email, version: id.slice(0, 16) }, 'grant');
          return answer(r);
        }
      } else {
        const [, what, id] = thing;
        if (!id && get)
          return answer(
            await packages.things(
              email,
              String(url.searchParams.get('cards') || '')
                .split(',')
                .filter(Boolean),
            ),
          );
        if (what === 'items' && get) return answer(packages.facts(email, id));
        if (what === 'cards' && req.method === 'PUT') {
          const b = await readBody(req);
          return answer(
            await noted({ do: b?.item ? 'item-given' : 'item-taken-back', card: id }, () =>
              packages.hand(email, id, b),
            ),
          );
        }
      }
      throw new Http(404, 'Not found');
    }
    // Duplicate cards of a board (copies.js): new ones, for the page to place.
    if (p === '/desk/api/copy' && copies) {
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const b = await readBody(req);
      return put(b?.linked && linked ? linked.make(email, b, copies) : copies.copy(email, b));
    }
    // Stacks that follow another one (linked.js): which there are, and what's done with one.
    if (linked && p.startsWith('/desk/api/linked-stacks')) {
      if (p === '/desk/api/linked-stacks' && req.method === 'GET')
        return json(res, 200, { linked: linked.list(email) });
      const does = { update: linked.update, clear: linked.clear, 'hand-up': linked.handUp, stop: linked.stop },
        act = p.slice('/desk/api/linked-stacks/'.length);
      if (!Object.hasOwn(does, act)) throw new Http(404, 'Not found');
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const { status, ...rest } = does[act](email, (await readBody(req)) || {});
      return json(res, status, { ...rest, linked: linked.list(email) });
    }
    // Settings of a custom card into others (made-paste.js): what would come along, doing it, and taking it back.
    if (pastes && p.startsWith('/desk/api/settings/')) {
      const does = { look: pastes.look, paste: pastes.paste, undo: pastes.undo }[p.slice('/desk/api/settings/'.length)];
      if (!does) throw new Http(404, 'Not found');
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const { status, ...rest } = does(email, await readBody(req));
      return json(res, status, rest);
    }
    // Move cards to another board, or a new one (moves.js).
    if (p === '/desk/api/move' && moves) {
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const b = (await readBody(req)) || {},
        id = String(b.board ?? '');
      for (const x of [id, b.to])
        if (x !== undefined && judge?.rules(email, { board: String(x) })) sure(req, 'judge', judge.its(email));
      if (ai?.looping(email, id))
        throw new Http(409, 'A loop is running on this board. Stop it, or let it end, first.');
      const { status, ...rest } = moves.move(email, b);
      return json(res, status, rest);
    }
    // The library (library.js): cards kept to use again. look says what saving would change, and add makes new cards for the page to place.
    const shelf = /^\/desk\/api\/library(?:\/(look|s[a-f0-9]{16})(\/add)?)?$/.exec(p);
    if (shelf) {
      if (!library || !auth.isOwner(email)) throw new Http(404, 'The library is for whoever this Hetu belongs to.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        [, id, add] = shelf;
      if (!id && req.method === 'POST') return answer(library.save(email, await readBody(req)));
      if (id === 'look' && !add && req.method === 'POST') return answer(library.look(email, await readBody(req)));
      if (id && id !== 'look' && add && req.method === 'POST') return put(await library.take(email, id));
      if (id && id !== 'look' && !add && req.method === 'PUT')
        return answer(library.rename(email, id, (await readBody(req))?.name));
      if (id && id !== 'look' && !add && req.method === 'DELETE') return answer(library.remove(email, id));
      throw new Http(404, 'Not found');
    }
    // A board as a file (boardfile.js): what would go in one, and the file. Then the other way: a file someone gave them, in
    // pieces, since nginx lets 64 KB through here; what's in it; and putting it on the desk. Giving one is for an owner. Anyone
    // signed in may install one, on their own desk.
    const share = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/file$/.exec(p),
      given = /^\/desk\/api\/files\/([a-f0-9]{32})(\/install)?$/.exec(p);
    if (share || given) {
      if (!files) throw new Http(404, 'Board files aren’t set up here.');
      if (share && !auth.isOwner(email))
        throw new Http(404, 'Saving a board as a file is for whoever this Hetu belongs to.');
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (share && req.method === 'GET') return answer(files.look(email, share[1]));
      if (share && req.method === 'POST') return answer(files.make(email, share[1], await readBody(req)));
      if (given && !given[2] && req.method === 'PUT')
        return answer(
          files.piece(
            email,
            given[1],
            Number(url.searchParams.get('piece')),
            Number(url.searchParams.get('of')),
            await readRaw(req, MAX_BODY),
          ),
        );
      if (given && !given[2] && req.method === 'GET') return answer(await files.open(email, given[1]));
      if (given?.[2] && req.method === 'POST') return put(await files.install(email, given[1], await readBody(req)));
      throw new Http(404, 'Not found');
    }
    // A stack as a folder of code (as-code.js): what would go in it, and the zip. Only for an owner, by a press on the desk: no tool comes here.
    const code = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/stacks\/([a-z0-9-]{1,40})\/code$/.exec(p);
    if (code) {
      if (!asCode || !auth.isOwner(email))
        throw new Http(404, 'Translating a stack is for whoever this Hetu belongs to.');
      const [, board, stack] = code;
      if (req.method === 'GET') {
        const { status, ...rest } = await asCode.look(email, board, stack);
        return json(res, status, rest);
      }
      if (req.method !== 'POST') throw new Http(405, 'Method not allowed');
      const r = await asCode.make(email, board, stack, String((await readBody(req))?.stamp ?? ''));
      if (r.error) return json(res, r.status, { error: r.error });
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${r.file}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(r.zip);
    }
    return NEXT;
  };
}
