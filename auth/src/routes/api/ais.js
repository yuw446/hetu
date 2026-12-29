// The AIs that are connected, and what they ask for.
import { safely, deviceOf } from '../../agents/live.js';
import { isSpace } from '../../people/profiles.js';
import { Http, readBody, json, NEXT } from '../../system/web.js';

export function makeAis(hetu) {
  const {
    auth,
    boardGate,
    boardPeople,
    desk,
    friends,
    halt,
    harmless,
    live,
    more,
    outs,
    rules,
    sent,
    asks,
    liveFor,
    atDesk,
    sure,
    askedOf,
    letsIn,
  } = hetu;
  // Their open pages hear of each save on the line below, and then ask for what they don't have (desk/boards/hearing.js).
  desk?.onChange((email) => live?.saved(email, () => desk.stamps(email)), 'acts');
  return async (req, res, url, p, email) => {
    // Notes: passed on to the pieces service as they are, with who is asking. It checks that it's Fran.
    // Changes to boards that they suggest (board-gate.js): an answer to one, and who has to suggest at all.
    if (p === '/desk/api/ais/boards' && ['POST', 'PUT'].includes(req.method) && boardGate) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const b = (await readBody(req)) || {},
        { status, ...rest } =
          req.method === 'POST'
            ? await boardGate.answer(email, b)
            : boardGate.set(email, b, boardGate.loosens(b) ? sure(req, 'gate', String(b.conn ?? 'all')) : {});
      return json(res, status, status === 200 ? live.state(email) : rest);
    }
    // Harmless controls that agents press (harmless.js): a page takes one and says how it went, and the switch for all of it.
    if (p === '/desk/api/ais/presses' && ['POST', 'PUT'].includes(req.method) && harmless) {
      if (!liveFor(email) || !auth.isOwner(email)) throw new Http(404, 'No AI can be connected here.');
      const b = (await readBody(req)) || {};
      if (req.method === 'POST') {
        const { status, ...rest } = harmless.answer(email, b);
        return json(res, status, rest);
      }
      const { status, ...rest } = harmless.set(email, b, harmless.loosens(b) ? sure(req, 'harmless') : {});
      return json(res, status, status === 200 ? live.state(email) : rest);
    }
    // Whether they may read Hetu's own code (code-reading.js). Turning it on again wants a fresh check, as after a pause.
    if (p === '/desk/api/ais/code' && req.method === 'PUT' && rules?.code) {
      if (!liveFor(email) || !auth.isOwner(email)) throw new Http(404, 'No AI can be connected here.');
      const b = (await readBody(req)) || {},
        { status, ...rest } = rules.code.set(email, b, b.on === true ? sure(req, 'ai', 'code') : {});
      return json(res, status, status === 200 ? live.state(email) : rest);
    }
    // What each user of a board may do there (board-users.js). Allowing more takes a check for just that, each time.
    if (p === '/desk/api/ais/users' && ['GET', 'PUT'].includes(req.method) && boardGate) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const showsPeople = !!friends && !!boardPeople && auth.isOwner(email),
        b = req.method === 'PUT' ? (await readBody(req)) || {} : { board: url.searchParams.get('board') },
        { users } = boardGate,
        { readers } = users,
        set = showsPeople && boardPeople.takes(b.who) ? boardPeople : users;
      if (req.method === 'PUT') {
        const { status, ...rest } =
          b.reads !== undefined // whether it may read the board's chat (chat-readers.js)
            ? readers.set(
                email,
                { board: b.board, conn: b.who, on: b.reads === true },
                b.reads === true ? sure(req, 'reads', `${b.board} ${b.who}`) : {},
              )
            : set.set(email, b, set.loosens(email, b) ? sure(req, 'users', set.ofCheck(b)) : {});
        if (status !== 200) return json(res, status, rest);
      }
      const agents = live.state(email).connections.filter((c) => !c.ended && /^c-/.test(c.conn)),
        is = users.state(
          email,
          String(b.board),
          agents.map((c) => c.conn),
        );
      if (!is) throw new Http(404, 'That board isn’t here any more.');
      return json(res, 200, {
        ...is,
        ...(showsPeople ? { people: boardPeople.state(email, String(b.board)) } : {}),
        agents: is.agents.map((a, i) => {
          const { name, label, kind, paused } = agents[i];
          return {
            ...a,
            ...(readers.can(email, b.board) ? { reads: readers.may(email, a.conn, b.board) } : {}),
            name: label || name,
            kind,
            ...(paused ? { paused } : {}),
          };
        }),
      });
    }
    // Pausing one of them, its limit, and its name.
    const one = /^\/desk\/api\/ais\/([a-z0-9-]{3,20})$/.exec(p);
    if (one && req.method === 'PUT' && rules) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const b = await readBody(req),
        { status, ...rest } = rules.set(
          email,
          one[1],
          b,
          rules.loosens(email, one[1], b) ? sure(req, 'ai', one[1]) : {},
        );
      return json(res, status, status === 200 ? live.state(email) : rest);
    }
    // Stop everything that agents do, or let it go on (halt.js). Letting them do more again wants a fresh check, as after a pause.
    if (p === '/desk/api/halt' && req.method === 'POST' && halt) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const go = (await readBody(req))?.on === false;
      if (go && isSpace(email)) throw new Http(409, 'Do that in Personal'); // stopping is for both profiles, and going on is Personal's
      if (!go) auth.check?.endShared(email); // so letting it go on always asks
      const { status, ...rest } = go ? halt.letGo(email, sure(req, 'ai', 'all')) : halt.stop(email);
      return json(res, status, status === 200 ? { ...live.state(email), ...rest } : rest);
    }
    // Their yes or no to what a Connected AIs card would set off.
    if (p === '/desk/api/ais/answer' && req.method === 'POST' && outs) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const { status, ...rest } = await outs.answer(email, await readBody(req));
      return json(res, status, status === 200 ? live.state(email) : rest);
    }
    // Their yes or no to someone an AI wants to let in (asked.js).
    if (p === '/desk/api/ais/asked' && req.method === 'POST') {
      const b = (await readBody(req)) || {},
        f = askedOf(req, b.id);
      if (liveFor(email) && b.again) {
        auth.asked.hear(email, String(b.again));
        return json(res, 200, live.state(email));
      }
      if (!liveFor(email) || !f) throw new Http(404, 'That isn’t waiting any more.');
      if (b.yes !== true) {
        auth.asked.refuse(email, f.id);
        return json(res, 200, { ...live.state(email), said: '' });
      }
      const { status, message } = await letsIn(req, '/asked', f, {
        ...sure(req, 'invite', f.id),
        ...(f.conn ? { asked: f.conn } : {}),
      });
      return json(res, status, status === 200 ? { ...live.state(email), said: message } : { error: message });
    }
    // Their yes or no to a few more of what agents may do so many times a day (more.js).
    if (p === '/desk/api/ais/more' && req.method === 'POST' && more) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const { status, said = '', ...rest } = more.answer(email, (await readBody(req)) || {});
      return json(res, status, status === 200 ? { ...live.state(email), said } : rest);
    }
    // Their yes or no to something an agent asked for (asks.js). Some kinds want a fresh check for a yes.
    if (p === '/desk/api/ais/access' && req.method === 'POST' && asks) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const b = (await readBody(req)) || {},
        checked = b.yes === true && asks.fresh(email, b.id) ? !!sure(req, 'ask', String(b.id)) : false,
        { status, said = '', ...rest } = asks.answer(email, b, checked);
      return json(res, status, status === 200 ? { ...live.state(email), said } : rest);
    }
    // "No thanks" to a board an agent sent (sent.js). Putting it on the desk is /desk/api/files/<id>/install, as for any board file.
    if (p === '/desk/api/ais/sent' && req.method === 'POST' && sent) {
      if (!liveFor(email)) throw new Http(404, 'No AI can be connected here.');
      const { status, ...rest } = sent.refuse(email, String((await readBody(req))?.id ?? ''));
      return json(res, status, status === 200 ? { ...live.state(email), said: '' } : rest);
    }
    if (p === '/desk/api/ais' && req.method === 'GET') {
      // Held open while the page is in view. It's asked again, with its cookie, who is there: a session that ended hears nothing more.
      const still = () => atDesk(req) === email && liveFor(email);
      if (!still()) throw new Http(404, 'No AI can be connected here.');
      let stop = null;
      const first = [];
      /** kind: what else it's about than the AIs, a page that's older than this passing it by. */
      const tell = (x, kind = '') => {
        if (!res.headersSent) first.push([x, kind]);
        else if (still() && res.writableLength < 1e6)
          res.write(`${kind && `event: ${kind}\n`}data: ${JSON.stringify(x)}\n\n`);
        else res.destroy();
      };
      if (!(stop = live.watch(email, tell, deviceOf(req.headers['user-agent']))))
        throw new Http(429, 'Too many pages are watching.');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
      });
      for (const x of first) tell(...x);
      const beat = setInterval(() => safely(() => stop.again()), 20_000); // also so that the hour's count goes down
      beat.unref();
      res.on('error', () => {});
      res.on('close', () => {
        clearInterval(beat);
        stop();
      });
      return;
    }
    return NEXT;
  };
}
