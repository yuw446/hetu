// The Hetu client on someone’s own computer, which comes with a token of its own.
import { pipeline, Readable } from 'node:stream';
import { MAX_PACKED } from '../boards/back.js';
import { PART as SAVED_PART } from '../cards/opened.js';
import { clientUpdate, updateFor } from '../system/client-files.js';
import { MAX_SHOWN, MAX_PART } from '../system/clients.js';
import { isWork, mayAskFrom } from '../system/work-computers.js';
import { makeOpenUpdate } from '../system/open-update.js';
import { zip, Http, readBody, readRaw, json, NEXT } from '../system/web.js';

export function makeClient(hetu) {
  const {
      agent,
      browsers,
      clients,
      drawn,
      farGoogle,
      given,
      homes,
      kept,
      live,
      opened,
      performance,
      planUse,
      trail,
      xray,
      routines,
      saving,
      showing,
      ipOf,
    } = hetu,
    travel = browsers?.travel;
  const unpaired = makeOpenUpdate();
  return async (req, res, url, p) => {
    // The Hetu client on someone's computer (clients.js). It has a token of its own and no cookie, and these are all it may reach.
    if (clients && p.startsWith('/desk/client/')) {
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/client/pair' && req.method === 'POST') {
        const r = clients.pair(await readBody(req));
        if (r.status === 200) trail.tell({ do: 'computer-on', computer: r.id }, 'grant');
        else trail.refused('pairing', { ip: ipOf(req) });
        return answer(r);
      }
      // Claude Code at work on one card (agent.js), on a question of X-ray's (xray-agent.js) or on a routine (routine-run.js), calls Hetu at its own run's address, with that run's pass. The computer asks there, with its own token, whether to go on.
      const atWork = /^\/desk\/client\/live\/agent\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (atWork && /^Bearer hetu_run_/.test(String(req.headers.authorization))) {
        const at = [agent, xray?.agent, routines?.agent].find((x) => x?.from(atWork, req.headers.authorization)),
          r = at?.from(atWork, req.headers.authorization);
        if (!r) throw new Http(401, 'This run is over.');
        if (req.method !== 'POST') {
          res.writeHead(405, { Allow: 'POST' });
          return res.end();
        }
        const back = await at.handle(r, await readBody(req, 500 * 1024), res);
        if (!back) {
          res.writeHead(202);
          return res.end();
        }
        return json(res, 200, back);
      }
      // The app of someone without an account asks for its update with no token at all.
      if (!req.headers.authorization && req.method === 'GET' && p === '/desk/client/update') {
        const u = unpaired.about();
        return json(res, u ? 200 : 404, u || { error: 'There’s no signed update here.' });
      }
      if (!req.headers.authorization && req.method === 'GET' && p === '/desk/client/update/file') {
        const no = unpaired.send(ipOf(req), res);
        return no ? answer(no) : undefined;
      }
      const row = clients.from(req.headers.authorization);
      if (!row) throw new Http(401, 'This computer isn’t paired with Hetu.');
      if (!mayAskFrom(row.email, req.method, p)) throw new Http(404, 'Not found');
      // It may do more from now on, by a code made for this very computer.
      if (p === '/desk/client/renew' && req.method === 'POST') {
        const r = clients.renew(row, await readBody(req));
        if (r.status === 200)
          trail.tell({ do: 'computer-more', who: row.email, computer: row.id, may: r.may }, 'grant');
        else trail.refused('pairing', { ip: ipOf(req) });
        return answer(r);
      }
      if (p === '/desk/client/jobs' && req.method === 'GET')
        return clients.open(row, res, String(url.searchParams.get('run')).slice(0, 40));
      if (p === '/desk/client/offer' && req.method === 'POST') {
        const said = await readBody(req),
          r = clients.offer(row, said);
        return answer(
          isWork(row.email) ? r : { ...r, ...farGoogle?.saysOf(row), ...travel?.offered(row, said?.travel) },
        );
      }
      // What a computer answers about travel mode (../system/travel.js).
      if (travel && p === '/desk/client/travel' && req.method === 'POST')
        return answer(travel.heard(row, await readBody(req)));
      if (agent && atWork && req.method === 'GET') {
        clients.hears(row.id);
        return answer(
          agent.goesOn(row, atWork) || xray?.agent?.goesOn(row, atWork) || routines?.agent.goesOn(row, atWork)
            ? { status: 200 }
            : { status: 404, error: 'That run is over.' },
        );
      }
      if (agent && p === '/desk/client/live/agent/forgot' && req.method === 'POST')
        return answer(agent.forgot(row, await readBody(req)));
      if (p === '/desk/client/say' && req.method === 'POST') return answer(clients.say(row, await readBody(req)));
      // How that computer is doing (performance.js): five figures, if someone switched that on there.
      if (performance && p === '/desk/client/figures' && req.method === 'POST')
        return answer(performance.take(row, await readBody(req)));
      // And how much of the AI plans signed in there is used (plan-use.js), the same way.
      if (planUse && p === '/desk/client/plans' && req.method === 'POST')
        return answer(planUse.take(row, await readBody(req)));
      // A newer app for that computer's system: what GitHub signed, and the file itself.
      if (p === '/desk/client/update' && req.method === 'GET') {
        const u = clientUpdate(undefined, updateFor(row.system));
        return json(res, u ? 200 : 404, u || { error: 'There’s no signed update here.' });
      }
      if (p === '/desk/client/update/file' && req.method === 'GET') {
        const no = clients.sendUpdate(row, res);
        return no ? answer(no) : undefined;
      }
      // One picture of something held open there, such as a browser. One at a time for each, and none is read that nobody waits for.
      const shown = req.method === 'POST' && /^\/desk\/client\/live\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (shown) {
        const stopAt = (status, error) => {
          res.setHeader('Connection', 'close');
          return answer({ status, error });
        };
        if (!clients.holds(row, shown)) return stopAt(404, 'Nobody waits for that any more.');
        if (showing.has(shown)) return stopAt(429, 'One picture at a time.');
        showing.add(shown);
        try {
          return answer(clients.picture(row, shown, await readRaw(req, MAX_SHOWN, 'That picture is too big.')));
        } finally {
          showing.delete(shown);
        }
      }
      // The page of a card this computer was asked to draw for another screen, once (drawn.js).
      const draws = drawn && req.method === 'GET' && /^\/desk\/client\/draw\/([0-9a-f]{64})$/.exec(p)?.[1];
      if (draws) {
        const page = drawn.pageFor(row, draws);
        if (!page) return answer({ status: 404, error: 'Nobody asked for that.' });
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': Buffer.byteLength(page),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        return res.end(page);
      }
      // What was changed in a copy of a board there while it was away (back.js): it waits for a yes on the desk. DELETE: it was dropped there.
      const changed = kept?.back && /^\/desk\/client\/file\/board\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p)?.[1];
      if (changed && ['PUT', 'DELETE'].includes(req.method)) {
        const { changed: news, ...r } =
          req.method === 'PUT'
            ? await kept.take(row, changed, await readRaw(req, MAX_PACKED, 'Too much was changed to send it at once.'))
            : kept.back.dropped(row, changed);
        if (news) live?.poke(row.email);
        return answer(r);
      }
      // A part of what Google answered a card by way of this computer (google.js). One at a time for each, and none is read that nobody waits for.
      const said = req.method === 'PUT' && /^\/desk\/client\/file\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (said && clients.asking(row, said)) {
        if (saving.size >= 2 || saving.has(said)) {
          res.setHeader('Connection', 'close');
          return answer({ status: 429, error: 'One part at a time.' });
        }
        saving.add(said);
        try {
          return answer(
            clients.part(
              row,
              said,
              Number(url.searchParams.get('at') || NaN),
              await readRaw(req, MAX_PART, 'That part is too big.'),
            ),
          );
        } finally {
          saving.delete(said);
        }
      }
      // A large file on its way to a computer that keeps a copy, handed over once, or a part of one on its way back (homes.js). Whether it's awaited, and
      // how big it is, is known before any of it is read.
      const held = homes && /^\/desk\/client\/file\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (held && clients.keeping(row, held)) {
        if (req.method === 'GET') {
          const gone = new AbortController();
          res.on('close', () => gone.abort());
          const got = await homes.hand(row, held, gone.signal);
          if (!(got instanceof Response)) return answer(got);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': got.headers.get('content-length'),
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          return void pipeline(Readable.fromWeb(got.body), res, () => {});
        }
        const size = req.method === 'PUT' && clients.brings(row, held, req);
        if (!size) {
          res.setHeader('Connection', 'close');
          return answer({ status: 404, error: 'Nobody waits for that any more.' });
        }
        return answer(clients.brought(row, held, await readRaw(req, size, 'That part is too big.')));
      }
      // A file for an AI that works there (agents/takers.js), handed over once.
      const forAi = given && /^\/desk\/client\/file\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (forAi && given.isFor(row, forAi)) return given.toComputer(req, res, row, forAi);
      // The file of a File card that is open in a program there (opened.js): handed over once, and its saves back in parts.
      const handed = opened && /^\/desk\/client\/file\/([a-f0-9]{24})$/.exec(p)?.[1];
      if (handed && req.method === 'GET') {
        const got = await opened.give(row, handed);
        if (!(got instanceof Response)) return answer(got);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': got.headers.get('content-length'),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        return void pipeline(Readable.fromWeb(got.body), res, () => {});
      }
      if (handed && req.method === 'DELETE') return answer(opened.ended(row, handed, url.searchParams.get('why')));
      if (handed && req.method === 'PUT') {
        const stopAt = (status, error) => {
          res.setHeader('Connection', 'close');
          return answer({ status, error });
        };
        const not = opened.awaits(row, handed);
        if (not) return stopAt(not.status, not.error);
        if (saving.size >= 2 || saving.has(handed)) return stopAt(429, 'One part at a time.'); // each is held in memory, and there's little
        saving.add(handed);
        const n = (k) => Number(url.searchParams.get(k) || NaN);
        try {
          return answer(
            await opened.take(
              row,
              handed,
              { at: n('at'), size: n('size'), sha: url.searchParams.get('sha') },
              await readRaw(req, SAVED_PART, 'That part is too big.'),
            ),
          );
        } finally {
          saving.delete(handed);
        }
      }
      // The boards this computer keeps (kept.js), and one of them.
      if (kept && p === '/desk/client/boards' && req.method === 'GET')
        return json(res, 200, { boards: kept.list(row) });
      const mine = /^\/desk\/client\/boards\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p),
        copy = kept && mine && req.method === 'GET' ? kept.fetchOne(row, mine[1]) : null;
      if (copy?.status) return answer(copy);
      if (copy) {
        const packs = /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')),
          body = packs ? await zip(copy.text, { level: 4 }) : Buffer.from(copy.text);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          ...(packs ? { 'Content-Encoding': 'gzip' } : {}),
        });
        return res.end(body);
      }
      throw new Http(404, 'Not found');
    }
    return NEXT;
  };
}
