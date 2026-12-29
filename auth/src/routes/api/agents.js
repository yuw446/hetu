// Working with agents: chats, wishes, X-ray, the picked card, tours, and what they may do.
import { Http, readBody, json, NEXT } from '../../system/web.js';
import { makeOrderTalk } from '../../agents/order-talk.js';
import { makeWishStart } from '../../agents/wish-start.js';
import { plainWish } from '../../agents/own-wishes.js';
import { chatsFor, refusedInWork } from '../../agents/work-agent.js';
import { isSpace } from '../../people/profiles.js';

export function makeAgents(hetu) {
  const {
    auth,
    caller,
    agent,
    desk,
    judge,
    live,
    made,
    picked,
    agentSteps,
    view,
    cordValues,
    sentOnce,
    talkFiles,
    talks,
    story,
    tour,
    looks,
    visitorWishes,
    trail,
    tryouts,
    uses,
    undoing,
    liveFor,
    wishes,
    xray,
    around,
    pageSource,
    boardGate,
    talksRev,
    sure,
    mayTouch,
    atDesk,
  } = hetu;
  const orderTalk = wishes && desk && makeOrderTalk({ desk, wishes });
  const startWish = wishes && agent && talks && made && makeWishStart({ desk, made, talks, wishes, agent, trail });
  /** Whose Claude Code a wish can start: { maker: { on: the computer's name, there } }, or nothing when it isn't switched on. */
  const maker = (email) => {
    const at = agent?.standing(email);
    return at?.on ? { maker: { on: at.on, there: at.there } } : {};
  };
  /** A planted wish goes by its board's level (spots.js). */
  const withSpots = (levels, email) => {
    for (const s of wishes?.spots.all(email) ?? []) if (levels[s.board]) levels[s.id] = levels[s.board];
    return levels;
  };
  const chats = chatsFor(auth);
  /** What isn't there in Work's chats, said as an error. */
  const inWork = (email, b) => {
    const no = refusedInWork(desk, email, b);
    if (no) throw new Http(no.status, no.error);
  };
  return async (req, res, url, p, email) => {
    // The chats of the cards (talks.js).
    if (talks && p === '/desk/api/talks') {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) throw new Http(404, 'Not found');
      const b = req.method === 'GET' ? null : await readBody(req),
        key = req.method === 'POST' ? b?.key : undefined;
      inWork(email, b);
      if (key !== undefined && (!sentOnce.fits(key) || sentOnce.other(email, b)))
        throw new Http(400, 'That isn’t this message’s key.');
      /** It was kept already: the page asks again when no answer came, and another tab may have. Then it hears how the chats stand, and nothing is written. */
      const kept = () => key !== undefined && sentOnce.has(email, b);
      const much = { card: url.searchParams.get('card'), last: Number(url.searchParams.get('last')) || 0 }; // more of an open chat
      const files = b?.files !== undefined && !(Array.isArray(b.files) && !b.files.length);
      let held = { status: 200, files: [] },
        sent = null;
      if (req.method === 'POST' && !kept()) {
        if (files)
          held = talkFiles ? await talkFiles.hold(email, b.files) : { status: 404, error: 'Files can’t be kept here.' };
        if (held.status !== 200 && !kept()) return json(res, held.status, { error: held.error });
        sent = agent && !isSpace(email) && !kept() ? await agent.along.take(email, b) : null;
        if (sent && sent.status !== 200 && !kept()) return json(res, sent.status, { error: sent.error });
      }
      // From here to the write nothing waits, so of two of the same only one is kept.
      const again = kept();
      const { status, ...rest } =
        req.method === 'GET' || again
          ? { status: 200, ...talks.list(email, much) }
          : talks.act(email, req.method, b, held.files, much);
      if (status === 200 && !again) {
        sent?.put();
        if (key !== undefined)
          sentOnce.put(
            email,
            b,
            talks.said(email, b.card).findLast((m) => m.text !== undefined),
          );
      }
      if (req.method === 'DELETE') agent?.along.settle();
      if (agent && status === 200 && b) {
        if (req.method === 'DELETE' && b.all === true) agent.cleared(email, b.card);
        agent.look(email);
      }
      if (req.method === 'DELETE')
        talkFiles?.settle(email).catch((e) => console.error('files in chats', String(e.message || e)));
      return json(res, status, {
        ...rest,
        ...(status === 200 ? { rev: talksRev(email) } : {}),
        ...(live ? { connected: live.state(email).connections.length > 0 } : {}),
        ...(caller?.standing(email) ? { calls: caller.standing(email) } : {}),
        ...(agent?.standing(email) ? { agent: agent.standing(email) } : {}),
        ...(agent?.notes
          ? { notes: agent.notes.list(email), nexts: agent.nexts.list(email), saves: agent.saves.list(email) }
          : {}),
        ...(agent?.passOn ? { passed: agent.passOn.list(email) } : {}),
        ...(agent?.offers
          ? {
              boards: agent.offers.list(email),
              auto: agent.offers.auto(email),
              plans: agent.offers.plans.list(email),
              edits: agent.offers.notes.list(email),
              prompts: agent.offers.prompts?.seen.list(email.toLowerCase()) ?? {},
            }
          : {}),
        ...(boardGate ? { levels: withSpots(boardGate.users.chatLevels(email), email) } : {}),
        ...(agent ? { along: agent.along.list(email), shares: agent.shares.list(email) } : {}),
        keys: sentOnce.keys(email),
        ...((x) => (x?.length ? { canHear: x } : {}))(visitorWishes?.canHear(email)),
        ...(story ? { story: story.list(email) } : {}),
        ...(made ? { oldest: made.oldest(email), tries: made.saving.list(email) } : {}),
      });
    }
    // What a message that isn't sent yet names of other boards, and what of that Claude Code can't read (elsewhere.js).
    if (agent && p === '/desk/api/talks/shut' && req.method === 'GET') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const card = String(url.searchParams.get('card') || '');
      return json(res, 200, { elsewhere: agent.along.elsewhere.shut(email, card, url.searchParams.getAll('of')) });
    }
    // What the Claude Code in a card's chat does, as it does it (run-steps.js). Open while it works and that chat is open.
    if (agent && p === '/desk/api/agent/watch' && req.method === 'GET') {
      // Asked again with every write: signing out ends it.
      const still = () => atDesk(req) === email && chats(email);
      if (!still()) throw new Http(403, 'Not for you.');
      let stop = null,
        beat = null;
      const tell = (x) => {
        if (res.destroyed) return;
        if (!res.headersSent)
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no',
            'X-Content-Type-Options': 'nosniff',
          });
        if (!still() || res.writableLength > 1e6) return res.destroy();
        res.write(x ? `data: ${JSON.stringify(x)}\n\n` : ': still here\n\n');
        if (x?.over) return res.end();
        // Safari's engine can keep the end of a message back until more comes, so a little more comes right after.
        if (x) setTimeout(() => tell(null), 30).unref();
      };
      res.on('error', () => {});
      res.on('close', () => {
        clearInterval(beat);
        stop?.();
      });
      if (!(stop = agent.watch(email, url.searchParams.get('card'), tell)))
        throw new Http(404, 'Nothing is at work on that card.');
      beat = setInterval(() => tell(null), 20_000);
      beat.unref();
      return;
    }
    // What the owner presses for the Claude Code in a chat, and the entries of a card's Story.
    if (
      (agent && p === '/desk/api/agent' && req.method === 'POST') ||
      (story && p === '/desk/api/story' && ['POST', 'PUT', 'DELETE'].includes(req.method))
    ) {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      const b = await readBody(req);
      if (p.endsWith('/agent')) inWork(email, b);
      // Letting changes to the boards through without a press (board-offers.js). Only here: no tool reaches it.
      if (p.endsWith('/agent') && b?.do === 'auto' && agent.offers) {
        const on = b.on === true;
        const { status, ...said } = agent.allow(email, on, on ? sure(req, 'auto') : {}, b.card);
        return json(res, status, said);
      }
      const { status, ...rest } = p.endsWith('/agent') ? await agent.act(email, b) : story.act(email, req.method, b);
      if (status === 200 && p.endsWith('/agent') && b?.do === 'go') agent.look(email); // the plan is a message in the board's chat now
      return json(res, status, rest);
    }
    // The last pieces of work agents did to custom cards, and undoing one (undoing.js).
    if (undoing && p === '/desk/api/jobs') {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      if (!['GET', 'POST'].includes(req.method)) throw new Http(404, 'Not found');
      if (req.method === 'GET') return json(res, 200, { jobs: undoing.list(email) });
      const { status, ...rest } = await undoing.undo(email, (await readBody(req)) || {});
      return json(res, status, rest);
    }
    // The Claude that Hetu calls for them (caller.js). Its token is never in an answer.
    if (caller && (p === '/desk/api/caller' || p === '/desk/api/caller/again')) {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const answer = ({ status, ...rest }) =>
        json(res, status, { ...rest, ...(status === 200 ? { connector: auth.answersAt() } : {}) });
      if (p.endsWith('/again') && req.method === 'POST')
        return answer(caller.again(email, String((await readBody(req))?.id ?? '')));
      if (p.endsWith('/again')) throw new Http(404, 'Not found');
      if (req.method === 'GET') return answer({ status: 200, ...caller.about(email) });
      if (req.method === 'POST') {
        const b = (await readBody(req)) || {};
        return answer(
          await trail.around(
            { do: 'caller-set', who: email, ...sure(req, 'key', 'caller') },
            () => caller.set(email, b),
            {
              kind: 'grant',
            },
          ),
        );
      }
      if (req.method === 'PUT') {
        const b = (await readBody(req)) || {},
          broken = b.problems !== undefined,
          on = (broken ? b.problems : b.on) === true;
        return answer(
          await trail.around(
            { do: `caller-${broken ? 'problems-' : ''}${on ? 'on' : 'off'}`, who: email },
            () => (broken ? caller.forProblems(email, on) : caller.turnTo(email, on)),
            { safer: !on, kind: 'grant' },
          ),
        );
      }
      if (req.method === 'DELETE')
        return answer(
          await trail.around({ do: 'caller-removed', who: email }, () => caller.remove(email), {
            safer: true,
            kind: 'grant',
          }),
        );
      throw new Http(404, 'Not found');
    }
    // What's around a card, for X-ray's map (around.js). It only looks, and no AI hears of it. With ai: what would go along with a question about these cards.
    if (around && p === '/desk/api/xray/around') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      if (req.method !== 'GET') throw new Http(404, 'Not found');
      const board = url.searchParams.get('board'),
        { status, ...rest } = url.searchParams.has('ai')
          ? await around.forAi(email, board, url.searchParams.getAll('card').slice(0, 12))
          : await around.look(email, board, url.searchParams.get('card'));
      return json(res, status, rest);
    }
    // Where each part of a website's page comes from (page-source.js). It only looks, and no AI hears of it.
    if (pageSource && p === '/desk/api/xray/page') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      if (req.method !== 'GET') throw new Http(404, 'Not found');
      const { status, ...rest } = await pageSource.look(
        email,
        url.searchParams.get('board'),
        url.searchParams.get('card'),
      );
      return json(res, status, rest);
    }
    // X-ray gives work to a card's chat, on the owner's press (xray-hand.js).
    if (xray && p === '/desk/api/xray/hand') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      if (req.method !== 'POST') throw new Http(404, 'Not found');
      const { status, ...rest } = xray.hand(email, await readBody(req));
      if (status === 200) agent?.look(email);
      return json(res, status, rest);
    }
    // X-ray (xray.js): who can answer about a board, a card's parts, and a question, whose answer comes as it's written. Nothing of the talk is kept.
    if (xray && (p === '/desk/api/xray' || p === '/desk/api/xray/open')) {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const answer = ({ status, ...rest }) => json(res, status, rest);
      if (p === '/desk/api/xray' && req.method === 'GET')
        return answer(xray.state(email, url.searchParams.get('board')));
      if (req.method !== 'POST') throw new Http(404, 'Not found');
      const body = (await readBody(req)) || {};
      if (p === '/desk/api/xray/open') return answer(await xray.open(email, body));
      const gone = new AbortController(),
        tell = (x) => {
          if (!res.destroyed) res.write(`data: ${JSON.stringify(x)}\n\n`);
        };
      let beat = null;
      res.on('error', () => {});
      res.on('close', () => {
        clearInterval(beat);
        gone.abort();
      }); // they pressed Stop, or closed the page
      const r = await xray.ask(email, body, {
        signal: gone.signal,
        tell,
        begin: () => {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no',
            'X-Content-Type-Options': 'nosniff',
          });
          beat = setInterval(() => {
            if (auth.isOwner(email) && res.writableLength < 1e6) res.write(': still here\n\n');
            else res.destroy();
          }, 20_000);
          beat.unref();
        },
      });
      if (!res.headersSent) return res.destroyed ? undefined : answer(r);
      clearInterval(beat);
      return void res.end();
    }
    // What Fran presses on a wish: plant it for Claude Code, and what comes of that (wish-start.js).
    if (startWish && p === '/desk/api/wishes/start' && req.method === 'POST') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = await startWish(email, await readBody(req));
      return json(res, status, { ...rest, ...maker(email) });
    }
    // A comment on a work order that waits (order-talk.js). Whoever has wishes on their own boards may leave one there.
    if (orderTalk && p === '/desk/api/wishes/comments') {
      const owner = auth.isOwner(email);
      if (!owner && !liveFor(email)) throw new Http(403, 'Not for you.');
      if (!['POST', 'DELETE'].includes(req.method)) throw new Http(404, 'Not found');
      const { status, message: _, ...rest } = orderTalk.act(email, req.method, await readBody(req));
      return json(res, status, { ...rest, ...(owner ? maker(email) : {}) });
    }
    // What Fran wishes for on a board (wishes.js).
    if (wishes && p === '/desk/api/wishes') {
      const owner = auth.isOwner(email);
      if (!owner && !liveFor(email)) throw new Http(403, 'Not for you.');
      if (req.method === 'GET') return json(res, 200, { ...wishes.list(email), ...(owner ? maker(email) : {}) });
      if (!['POST', 'PUT', 'DELETE'].includes(req.method)) throw new Http(404, 'Not found');
      if (!owner) {
        const { body, error } = plainWish(req.method, await readBody(req));
        if (error) throw new Http(400, error);
        const { status, ...rest } = wishes.act(email, req.method, body);
        if (status === 200 && chats(email)) agent?.look(email); // in Work, a message in a card's chat that was taken back or off
        return json(res, status, rest);
      }
      const { status, ...rest } = wishes.act(email, req.method, await readBody(req));
      if (status === 200) agent?.look(email); // one that was taken back is stopped at once
      if (req.method === 'DELETE')
        talkFiles?.settle(email).catch((e) => console.error('files in chats', String(e.message || e)));
      return json(res, status, { ...rest, ...maker(email) });
    }
    // A card an agent tests on this page (tryout.js): the page takes it, and says how it went. Or a picture it made smaller for one (shrinks.js):
    // at the same address, the one where nginx lets as much through.
    if (tryouts && p === '/desk/api/tryouts' && req.method === 'POST') {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      const b = await readBody(req, 3 * 1024 * 1024);
      const { status, ...rest } = (b?.shrink ? tryouts.shrinks : tryouts).tell(email, b);
      return json(res, status, rest);
    }
    // Which card is selected, for an agent they ask about it (picked.js).
    if (picked && p === '/desk/api/picked' && req.method === 'POST') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = picked.tell(email, await readBody(req));
      return json(res, status, rest);
    }
    // What's in view on the desk, for an agent that asked, or as they turned away (view.js).
    if (view && p === '/desk/api/view' && req.method === 'POST') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = view.tell(email, await readBody(req, 128 * 1024));
      return json(res, status, rest);
    }
    // What some cords carry, for the Claude Code that asked (cord-values.js).
    if (cordValues && p === '/desk/api/cord-values' && req.method === 'POST') {
      if (!chats(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = cordValues.tell(email, await readBody(req, 512 * 1024));
      return json(res, status, rest);
    }
    // An agent guides the view (tour.js): what they pressed, and the page that moves waiting for its next step.
    if (tour && (p === '/desk/api/tour' || p === '/desk/api/tour/next') && req.method === 'POST') {
      const { status, ...rest } = await (p === '/desk/api/tour' ? tour.press : tour.next)(email, await readBody(req));
      return json(res, status, rest);
    }
    // Someone asked Fran to come and look at something (looks.js): Go or Not now.
    if (looks && p === '/desk/api/looks' && req.method === 'POST') {
      if (!auth.isOwner(email)) throw new Http(403, 'Not for you.');
      const { status, ...rest } = looks.press(email, await readBody(req));
      return json(res, status, rest);
    }
    // Cards an agent may use (uses.js): which can be, switching one on or off, and the open page doing the work.
    if (uses && auth.isOwner(email) && (p === '/desk/api/uses' || p.startsWith('/desk/api/uses/'))) {
      const hungUp = new AbortController();
      res.on('close', () => hungUp.abort());
      const card = /^\/desk\/api\/uses\/cards\/([a-z0-9-]{1,40})$/.exec(p)?.[1];
      const { status, ...rest } =
        p === '/desk/api/uses' && req.method === 'GET'
          ? uses.state(email, url.searchParams.get('board'))
          : card && req.method === 'PUT'
            ? await readBody(req).then((b) => {
                if (b?.on !== false) mayTouch(desk.locks.card(email, card));
                return uses.set(email, card, b);
              })
            : p === '/desk/api/uses/next' && req.method === 'POST'
              ? await uses.next(email, await readBody(req, 512 * 1024), hungUp.signal)
              : p === '/desk/api/uses/press' && req.method === 'POST'
                ? await readBody(req).then((b) => {
                    // Something Live: a yes wants the fresh check, bound to that question as it stands.
                    if (b?.yes === true && uses.fresh(email, b.id)) sure(req, 'ask', String(b.id));
                    return uses.press(email, b);
                  })
                : { status: 404, error: 'Not found' };
      return json(res, status, rest);
    }
    // The board that decides which uses go through (judge.js).
    if (judge && auth.isOwner(email) && /^\/desk\/api\/judge(\/mark|\/again)?$/.test(p)) {
      const { status, ...rest } =
        req.method === 'GET'
          ? judge.state(email)
          : req.method !== 'POST'
            ? { status: 405, error: 'Not that way.' }
            : p.endsWith('/mark')
              ? judge.mark(email, await readBody(req))
              : p.endsWith('/again')
                ? await judge.again(email)
                : await readBody(req).then((b) =>
                    trail.around(
                      {
                        do: 'board-decides',
                        who: email,
                        ...(b?.mode === 'off' ? {} : sure(req, 'judge', judge.its(email))),
                        mode: String(b?.mode ?? '').slice(0, 12),
                        always: Array.isArray(b?.always) ? b.always.map(String) : undefined,
                      },
                      () => judge.set(email, b),
                      { safer: b?.mode === 'off', kind: 'grant' },
                    ),
                  );
      return json(res, status, rest);
    }
    // The board that says how agents work (process.js). It allows nothing, so turning it on needs no fresh check.
    if (agentSteps && auth.isOwner(email) && p === '/desk/api/steps') {
      if (!['GET', 'POST'].includes(req.method)) throw new Http(404, 'Not found');
      const b = req.method === 'POST' ? await readBody(req) : null,
        about = url.searchParams.get('told'), // what the agent of this board is told (instructions.js)
        { status, ...rest } = !b
          ? about === null
            ? agentSteps.state(email)
            : agentSteps.told.shown(email, about)
          : typeof b.on === 'boolean'
            ? await trail.around(
                { do: `agent-steps-${b.on ? 'on' : 'off'}`, who: email },
                () => agentSteps.set(email, { on: b.on }),
                {
                  safer: !b.on,
                },
              )
            : typeof b.stop?.on === 'boolean'
              ? await trail.around(
                  { do: `agent-stops-${b.stop.on ? 'on' : 'off'}`, who: email },
                  () => agentSteps.set(email, { stop: b.stop }),
                  { safer: b.stop.on },
                )
              : agentSteps.set(
                  email,
                  b.told ? { told: ['new', 'door', 'door-new'].includes(b.told) ? b.told : true } : { again: b.again },
                );
      return json(res, status, rest);
    }
    return NEXT;
  };
}
