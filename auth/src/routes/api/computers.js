// Storage, performance, apps with a pass, paired computers, and feedback.
import fs from 'node:fs';
import path from 'node:path';
import { clientFile, clientVersion, CLIENT_FILES } from '../../system/client-files.js';
import { chatsFor } from '../../agents/work-agent.js';
import { isSpace } from '../../people/profiles.js';
import { FILES_IN_WORK, withAgents } from '../../system/work-computers.js';
import { NOT_THERE, Http, readBody, json, NEXT } from '../../system/web.js';

export function makeComputers(hetu) {
  const {
    auth,
    ai,
    allowance,
    clients,
    farGoogle,
    feedback,
    homes,
    takers,
    judge,
    kept,
    live,
    performance,
    planUse,
    trail,
    clientsFor,
    sure,
  } = hetu;
  const paired = chatsFor(auth); // who may pair a computer: in Work, for the chats alone
  return async (req, res, url, p, email) => {
    // How much of what they may keep here this person uses, and for what (allowance.js): their own sizes and counts only.
    if (p === '/desk/api/storage' && req.method === 'GET') {
      if (!allowance) throw new Http(404, 'Not found');
      return json(res, 200, {
        ...(await allowance.details(email)),
        home: (await homes?.details(email)) ?? null,
        takers: clientsFor(email) ? (takers?.computers(email) ?? []) : [],
      });
    }
    // A computer of theirs that keeps copies of the large files: letting one is behind the check, like pairing it.
    const keeper = homes && /^\/desk\/api\/storage\/home\/(pc-[a-f0-9]{8})$/.exec(p)?.[1];
    if (keeper && ['PUT', 'DELETE'].includes(req.method)) {
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (!clientsFor(email)) throw new Http(404, 'Computers are for Fran.');
      if (req.method === 'PUT')
        return answer(
          await trail.around(
            { do: 'files-home', who: email, computer: keeper, ...sure(req, 'files', keeper) },
            () => homes.set(email, keeper, true),
            { kind: 'grant' },
          ),
        );
      return answer(
        await trail.around(
          { do: 'files-home-off', who: email, computer: keeper },
          () => homes.set(email, keeper, false),
          { safer: true, kind: 'grant' },
        ),
      );
    }
    // One that takes files for the AIs that work there (agents/takers.js), the same way.
    const taker = takers && /^\/desk\/api\/storage\/taker\/(pc-[a-f0-9]{8})$/.exec(p)?.[1];
    if (taker && ['PUT', 'DELETE'].includes(req.method)) {
      if (!clientsFor(email)) throw new Http(404, 'Computers are for Fran.');
      const on = req.method === 'PUT',
        { status, ...rest } = await trail.around(
          {
            do: on ? 'files-taker' : 'files-taker-off',
            who: email,
            computer: taker,
            ...(on ? sure(req, 'takes', taker) : {}),
          },
          () => takers.set(email, taker, on),
          { kind: 'grant', ...(on ? {} : { safer: true }) },
        );
      return json(res, status, rest);
    }
    // How the server and the computers are doing (performance.js): sizes and counts, for the owner alone.
    if (p === '/desk/api/performance' || p.startsWith('/desk/api/performance/')) {
      if (!performance || !auth.isOwner(email) || req.method !== 'GET') throw new Http(404, 'Not found');
      if (p === '/desk/api/performance') return json(res, 200, performance.machines());
      if (p === '/desk/api/performance/server')
        return json(res, 200, await performance.details({ mailed: !!auth.mail }));
      const [, of, more] = /^\/desk\/api\/performance\/(server|pc-[0-9a-f]{8})(\/history)?$/.exec(p) ?? [],
        theirs = of && of !== 'server' ? performance.computer(of) : null;
      if (theirs && !more) return json(res, 200, theirs);
      const past =
        more && (of === 'server' || theirs) && performance.history(url.searchParams.get('span') || 'week', of);
      if (past) return json(res, 200, past);
      throw new Http(404, 'Not found');
    }
    // How much of the owner's AI plans is used (plan-use.js).
    if (p === '/desk/api/plan-use' && req.method === 'GET') {
      if (!planUse || !auth.isOwner(email)) throw new Http(404, 'Not found');
      return json(res, 200, planUse.shown(email));
    }
    // Programs that show this desk outside a browser (rooms.js): which are signed in, and taking one's pass away.
    if (auth.rooms && p === '/desk/api/apps' && req.method === 'GET')
      return json(res, 200, { apps: auth.rooms.list(email) });
    const room = auth.rooms && /^\/desk\/api\/apps\/(app-[a-f0-9]{8})$/.exec(p)?.[1];
    if (room && req.method === 'DELETE') {
      const { status, ...rest } = auth.rooms.end(email, room);
      return json(res, status, rest);
    }
    // Computers paired with the Hetu client (clients.js): what each shares, a code to add one, removing one, trying a model, and the client itself.
    if (p === '/desk/api/computers' || p.startsWith('/desk/api/computers/')) {
      if (!clients || !paired(email)) throw new Http(404, 'Computers are for Fran.');
      const answer = ({ status, ...rest }) => json(res, status, rest),
        inWork = isSpace(email), // only what's in IN_WORK (../../people/profiles.js) comes this far there
        has = (f) => (!inWork || FILES_IN_WORK.includes(f)) && clientFile(f);
      // Work's computers, all taken away from Personal, which hears how many there were and no name.
      if (p === '/desk/api/computers/work' && req.method === 'DELETE' && !inWork) {
        const all = auth.profiles
          .together(email)
          .slice(1)
          .flatMap((space) => clients.computers(space).map(({ id }) => [space, id]));
        return answer(
          await trail.around(
            { do: 'computer-off', who: email, count: all.length },
            () => {
              for (const x of all) clients.remove(...x);
              return { status: 200, gone: all.length };
            },
            { safer: true, kind: 'grant' },
          ),
        );
      }
      if (p === '/desk/api/computers' && req.method === 'GET')
        return json(res, 200, {
          computers: inWork ? withAgents(clients, email) : clients.computers(email),
          latest: clientVersion(),
          files: CLIENT_FILES.filter(has),
        });
      if (p === '/desk/api/computers/code' && req.method === 'POST') {
        sure(req, 'computer', 'new');
        return answer(clients.code(email));
      }
      const lets = /^\/desk\/api\/computers\/(pc-[a-f0-9]{8})\/code$/.exec(p)?.[1];
      if (lets && req.method === 'POST') {
        sure(req, 'computer', lets);
        return answer(clients.code(email, lets));
      }
      if (p === '/desk/api/computers/cancel' && req.method === 'POST')
        return answer(clients.cancel(email, (await readBody(req))?.job));
      if (p === '/desk/api/computers/try' && req.method === 'POST')
        return answer(await clients.tryOut(email, (await readBody(req))?.model));
      const file =
        req.method === 'GET' &&
        p.startsWith('/desk/api/computers/files/') &&
        has(p.slice('/desk/api/computers/files/'.length));
      if (file) {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': fs.statSync(file).size,
          'Content-Disposition': `attachment; filename="${path.basename(file)}"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        fs.createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res);
        return;
      }
      // Google asked through these computers (google.js): which may, by the code that was compared, and whether they do. The key itself never comes here.
      if (farGoogle && p === '/desk/api/computers/google' && req.method === 'GET')
        return json(res, 200, farGoogle.state(email));
      if (farGoogle && p === '/desk/api/computers/google' && req.method === 'PUT')
        return answer(farGoogle.setFrom(email, (await readBody(req))?.from));
      if (farGoogle && p === '/desk/api/computers/google/check' && req.method === 'POST')
        return answer(await farGoogle.check(email));
      const asks = farGoogle && /^\/desk\/api\/computers\/(pc-[a-f0-9]{8})\/google$/.exec(p)?.[1];
      if (asks && req.method === 'PUT') {
        const { code } = (await readBody(req)) || {};
        return answer(
          await trail.around(
            { do: 'google-computer', who: email, computer: asks, ...sure(req, 'google', asks) },
            () => farGoogle.agree(email, asks, code),
            { kind: 'grant' },
          ),
        );
      }
      if (asks && req.method === 'DELETE')
        return answer(
          await trail.around(
            { do: 'google-computer-off', who: email, computer: asks },
            () => farGoogle.refuse(email, asks),
            { safer: true, kind: 'grant' },
          ),
        );
      const pc = /^\/desk\/api\/computers\/(pc-[a-f0-9]{8})$/.exec(p)?.[1];
      if (pc && req.method === 'DELETE')
        return answer(
          await trail.around(
            { do: 'computer-off', who: email, computer: pc },
            () => {
              const r = clients.remove(email, pc);
              kept?.back?.tidy(email);
              return r;
            },
            { safer: true, kind: 'grant' },
          ),
        );
      // What was changed there without internet (back.js): what bringing it in would do, doing that, and leaving it out. The owner's press alone.
      const back = kept?.back && /^\/desk\/api\/computers\/(pc-[a-f0-9]{8})\/back\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
      if (back && auth.rooms?.of(req)) throw new Http(403, NOT_THERE);
      if (back && req.method === 'GET') return answer(kept.back.look(email, back[1], back[2]));
      if (back && ['POST', 'DELETE'].includes(req.method)) {
        const mark = String((await readBody(req))?.mark),
          r =
            req.method === 'DELETE'
              ? kept.back.leave(email, back[1], back[2], mark)
              : kept.back.bring(email, back[1], back[2], mark, (board, layout) => {
                  if (judge?.rules(email, { board, layout })) sure(req, 'judge', judge.its(email));
                });
        if (r.status === 200)
          trail.tell({
            do: req.method === 'POST' ? 'changes-in' : 'changes-out',
            who: email,
            computer: back[1],
            board: back[2],
            ...(r.sum ? { sum: r.sum, cards: r.cards, runs: r.ran } : {}),
          });
        live?.poke(email);
        const { sum, cards, ran, ...rest } = r;
        return answer(rest);
      }
      const keep = kept && /^\/desk\/api\/computers\/(pc-[a-f0-9]{8})\/boards\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
      if (keep && ['PUT', 'DELETE'].includes(req.method))
        return answer(kept.set(email, keep[1], keep[2], req.method === 'PUT'));
      throw new Http(404, 'Not found');
    }
    // Feedback on Hetu (feedback.js): anyone signed in sends some and sees their own; an owner sees and moves everyone's.
    if (feedback && (p === '/desk/api/feedback' || p.startsWith('/desk/api/feedback/'))) {
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/api/feedback' && req.method === 'GET') {
        // sorting: a chain is at work on it. asking: it waits for a yes.
        const busy = ai?.sorted() || new Map();
        return json(res, 200, {
          tickets: feedback
            .list(email)
            .map((t) => ('sorted' in t ? { ...t, sorting: busy.has(t.id), asking: !!busy.get(t.id) } : t)),
        });
      }
      if (p === '/desk/api/feedback' && req.method === 'POST')
        return answer(feedback.send(email, await readBody(req), req.headers['user-agent']));
      const id = /^\/desk\/api\/feedback\/(fb-[a-f0-9]{12})$/.exec(p)?.[1];
      if (id && req.method === 'PUT') {
        const b = (await readBody(req)) || {};
        if (b.again === true)
          return answer(
            ai?.sorted().has(id) ? { status: 409, error: 'It’s being sorted already.' } : feedback.sortAgain(email, id),
          );
        const r = feedback.move(email, id, b.state);
        if (r.status === 200) ai?.letGo(id, b.state);
        return answer(r);
      }
      if (id && req.method === 'DELETE') {
        const r = feedback.remove(email, id);
        if (r.status === 200) ai?.letGo(id);
        return answer(r);
      }
      throw new Http(404, 'Not found');
    }
    return NEXT;
  };
}
