// The boards themselves: saving, closed cards, versions, and signatures.
import { Http, readBody, json } from '../../system/web.js';

export function makeBoards(hetu) {
  const { ai, auth, boardStorage, checked, desk, gate, home, judge, keys, made, trail, ours, keysFor, sure } = hetu;
  return async (req, res, url, p, email) => {
    // Who runs the AI on a board (ai.js). Only this page asks for it: no tool of an agent's can.
    const runs = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/ai$/.exec(p);
    if (runs && req.method === 'PUT' && ai) {
      if (judge?.rules(email, { board: runs[1] })) sure(req, 'judge', judge.its(email));
      const { status, ...rest } = await ai.setBoard(email, runs[1], await readBody(req));
      return json(res, status, rest);
    }
    // What was closed on a board (closed.js): the list, and taking some out of it for good. Bringing one back is saving the board with it. No tool of an agent's comes here.
    const shut = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/closed(\/forget)?$/.exec(p);
    if (shut && req.method === (shut[2] ? 'POST' : 'GET')) {
      if (!desk.stamps(email).some((x) => x.id === shut[1])) throw new Http(404, 'There’s no board by that id.');
      if (shut[2]) {
        const { cards } = (await readBody(req)) || {};
        if (!Array.isArray(cards) || cards.length > 200 || !cards.every((x) => typeof x === 'string'))
          throw new Http(400, 'cards is a list of ids.');
        const marked = new Set(desk.locks.list(email)),
          no = cards.some((x) => marked.has(x)) && desk.locks.need(shut[1]);
        if (no) {
          const { status, ...rest } = no;
          return json(res, status, rest);
        }
        const gone = desk.closed.forget(email, shut[1], cards);
        made?.dropOlder(email, gone);
      }
      return json(res, 200, { cards: desk.closed.shown(email, shut[1]) });
    }
    // How much a board keeps, card by card, or with ?card one of its cards (storage.js): sizes and counts only.
    const keeps = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/storage$/.exec(p);
    if (keeps && req.method === 'GET' && boardStorage) {
      const card = url.searchParams.get('card'),
        r = await (card === null ? boardStorage.of(email, keeps[1]) : boardStorage.card(email, keeps[1], card));
      if (!r) throw new Http(404, card === null ? 'There’s no board by that id.' : 'That card isn’t here any more.');
      return json(res, 200, r);
    }
    // When a board ran slow (slow-log.js): the page says so, shows it and empties it. For an owner only, like the tool that reads it.
    const slow = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/slow$/.exec(p)?.[1];
    const slowLog = slow && boardStorage?.slow;
    if (slowLog && auth.isOwner(email) && ['GET', 'POST', 'DELETE'].includes(req.method)) {
      if (req.method === 'GET') {
        const lines = slowLog.list(email, slow);
        if (!lines) throw new Http(404, 'There’s no board by that id.');
        return json(res, 200, { lines });
      }
      const { status, ...rest } =
        req.method === 'POST' ? slowLog.add(email, slow, await readBody(req, 16 * 1024)) : slowLog.clear(email, slow);
      return json(res, status, rest);
    }
    // What its cards said was wrong, and what became of it (notices.js). For an owner only.
    const said = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/notices$/.exec(p)?.[1],
      notices = said && boardStorage?.notices;
    if (notices && auth.isOwner(email) && ['GET', 'POST'].includes(req.method)) {
      if (req.method === 'GET') {
        const all = notices.list(email, said);
        if (!all) throw new Http(404, 'There’s no board by that id.');
        return json(res, 200, { notices: all });
      }
      const { status, ...rest } = notices.say(email, said, (await readBody(req, 64 * 1024))?.notices);
      return json(res, status, rest);
    }
    // A board's versions (history.js): the list, what one changed, blanking one and going back to it.
    const v = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/versions(?:\/(\d{1,9})(\/blank|\/back)?)?$/.exec(p);
    if (v && (v[3] ? req.method === 'POST' : req.method === 'GET')) {
      if (v[3] === '/back') {
        if (judge?.rules(email, { board: v[1] })) sure(req, 'judge', judge.its(email));
        const waits = () =>
            new Set(
              (desk.list(email).find((x) => x.id === v[1])?.layout.panes || []).filter((x) => x.wait).map((x) => x.id),
            ),
          was = waits();
        const { status, ...rest } = desk.goBack(email, v[1], Number(v[2]));
        // An older version's cards that had been started may run again, with the prompts of then.
        const now = waits(),
          freed =
            status === 200
              ? (rest.board?.layout.panes || []).filter((x) => was.has(x.id) && !now.has(x.id)).map((x) => x.id)
              : [];
        if (freed.length)
          trail.tell({
            do: 'start',
            board: v[1],
            cards: freed,
            count: freed.length,
            back: Number(v[2]),
            by: 'person',
            who: email,
          });
        if (status === 200) ai?.stop(email, v[1]); // what was running worked from the board before
        return json(res, status, rest);
      }
      const { status, ...rest } = v[3]
        ? desk.locks.whole(email, v[1]) ||
          desk.history.blank(email, v[1], Number(v[2]), (await readBody(req))?.all === true)
        : v[2]
          ? desk.history.look(email, v[1], Number(v[2]))
          : desk.history.list(email, v[1], Number(url.searchParams.get('before')) || 0);
      return json(res, status, rest);
    }
    // Whether they're as they were signed (checked.js), and the proof of it as a file.
    const signed = /^\/desk\/api\/boards\/([a-z0-9-]{1,40})\/(check|proof)$/.exec(p);
    if (signed && (req.method === 'GET' || (req.method === 'POST' && signed[2] === 'proof'))) {
      if (!checked) throw new Http(404, 'Versions aren’t signed here.');
      const also = req.method === 'POST' ? (await readBody(req))?.also : []; // what an older proof had, to compare it with
      const { status, proof, ...rest } = await checked[signed[2]](
        email,
        signed[1],
        Array.isArray(also) ? also.filter((x) => typeof x === 'string') : [],
      );
      return json(res, status, proof || rest);
    }
    const m = /^\/desk\/api\/boards\/([^/]+)$/.exec(p);
    if (m && req.method === 'PUT') {
      const id = decodeURIComponent(m[1]),
        b = await readBody(req),
        put = gate && keysFor(email) ? (...a) => gate.put(...a, keys.hostOf) : desk.put;
      if (b?.layout && judge?.rules(email, { board: id, layout: b.layout })) sure(req, 'judge', judge.its(email));
      // Start was pressed: what an agent set up may run from now on, so that's written down first.
      const started = desk.starts(email, id, b);
      if (started.length)
        try {
          trail.act({ do: 'start', board: id, cards: started, count: started.length, by: 'person', who: email });
        } catch (err) {
          if (err.unwritten) return json(res, 503, { error: err.message });
          throw err;
        }
      const out = put(email, id, b);
      return json(
        res,
        out.status,
        out.board ? { board: out.board, ...(out.nots ? { nots: out.nots } : {}) } : { error: out.error },
      );
    }
    if (m && req.method === 'DELETE') {
      const id = decodeURIComponent(m[1]),
        kept = home ? null : ours?.close(email, id); // one of Hetu's own is kept, to bring back
      if (kept) {
        const { status, ...rest } = kept;
        return json(res, status, status === 200 ? { ok: true, ...rest } : { error: rest.error });
      }
      const out = desk.remove(email, id);
      return json(res, out.status, out.status === 200 ? { ok: true } : { error: out.error });
    }
    throw new Http(404, 'Not found');
  };
}
