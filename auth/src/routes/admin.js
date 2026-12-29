// What the graph asks with the admin token: the people, the desk’s tools for agents, and what they saw.
import crypto from 'node:crypto';
import { graphView } from '../boards/graph.js';
import { FOR_AGENTS as WISH_TOOLS } from '../agents/wishes.js';
import { NOTE_TOOL } from '../agents/order-notes.js';
import { makeOrderTalk } from '../agents/order-talk.js';
import { PLANT_TOOL, makeWishPlant } from '../agents/wish-plant.js';
import { FOR_AGENTS as TALK_TOOLS } from '../agents/talks.js';
import { TERMS_TOOL } from '../agents/own-terms.js';
import { AT_DOOR, TOOL as START_TOOL } from '../agents/front-door.js';
import { TOOL as PLAN_TOOL } from '../agents/process.js';
import { FOR_CALLED } from '../agents/caller.js';
import { makeBoardPictures } from '../agents/board-pictures.js';
import { withLinks } from '../agents/links.js';
import { FOR_AGENTS } from '../cards/feedback.js';
import { fromGraph, callOf } from '../system/trail-calls.js';
import { makeComputersNow } from '../system/computers-now.js';
import { NOTES } from '../agents/app-after.js';
import { CANT_WAIT, asksItself } from '../agents/step-leads.js';
import { makePageReads } from '../agents/page-reads.js';
import { safely } from '../agents/live.js';
import { TOOL as DOING_TOOL } from '../agents/doing.js';
import { makeSeen } from '../agents/place.js';
import { closedTo } from '../agents/xray.js';
import { Http, readBody, json, sameSecret, NEXT } from '../system/web.js';

/** The tools an agent works on a card or a board with: what Fran left there comes with their answers. */
const AT_WORK = [
  'board_get',
  'artifact_get',
  'artifact_test',
  'artifact_update',
  'board_set_card',
  'card_working',
  'card_howto',
];

/** What a person set for an AI, and for its changes to the notes on their boards, to other apps and to people: those go past the desk's own tools, so this is where they're stopped. */
const withNotes = (rules, call, users, apps) => ({
  enter(email, conn, tool) {
    const r = rules.enter(email, conn, tool),
      ask = (kind) => (apps ? (apps.first(email, tool, call.input, callOf(call), kind)?.message ?? '') : null),
      no = r.ok
        ? users.noteStops(email, conn, tool, [call?.note, ...(call?.on ?? [])]) ||
          users.elsewhere(email, conn, tool, call.input, ask)
        : '';
    return no ? { ok: false, why: 'board-users', message: no } : r;
  },
});

export function makeAdmin(hetu) {
  const {
    auth,
    adminToken,
    agent,
    ai,
    broken,
    caller,
    desk,
    doing,
    farTools,
    performance,
    planUse,
    browsers,
    clients,
    apps,
    boardGate,
    feedback,
    live,
    made,
    judge,
    keptTests,
    picked,
    pageSource,
    agentSteps,
    boardStorage,
    view,
    rules,
    sent,
    access,
    shots,
    talkFiles,
    talks,
    terms,
    story,
    jobs,
    news,
    tour,
    looks,
    trail,
    trust,
    tryouts,
    harmless,
    uses,
    wishes,
    working,
    doors,
    given,
    histories,
    notesFor,
    agentMakes,
    orAsks,
    ipOf,
  } = hetu;
  /** An agent is about to change a custom card. Answers what notes, once that's done, which piece of work it came from (jobs.js). */
  function changeOf(email, args, conn = '') {
    const id = typeof args?.artifact === 'string' ? args.artifact.trim() : '',
      was = made.get(email, id)?.version,
      job = working?.jobOf(email, id, conn) || `j-${crypto.randomBytes(8).toString('hex')}`;
    return (r) => {
      if (r.suggested) {
        const change = made.waitsOn(email, id)?.id;
        if (change) jobs.waits(email, { made: id, job, conn, change });
      } else if (r.version !== was) jobs.saved(email, { made: id, job, conn, version: r.version });
    };
  }
  const boardPictures =
    desk && talkFiles && makeBoardPictures({ desk, made, ai, talkFiles, shrinks: tryouts?.shrinks });
  const pageReads =
    desk && browsers && live && makePageReads({ desk, browsers, outside: apps?.outside, nameOf: live.calledBy });
  const reads = new Map([
    ['web_page_read', pageReads],
    ['card_saves', histories],
  ]);
  // What only looks at what the owner's computers said, by the tool that asks for it.
  const computersSaid = new Map([
    ['computer_performance', performance && clients && makeComputersNow({ performance, clients })],
    ['plan_usage', planUse],
  ]);
  const shut = (email) => closedTo(desk, made, email);
  // What an agent may say about work orders: add one, or comment on one.
  const orderTools = {
    __proto__: null,
    ...(wishes && desk
      ? {
          [PLANT_TOOL]: makeWishPlant({ desk, wishes, shut, trail }),
          [NOTE_TOOL]: makeOrderTalk({ desk, wishes, shut, trail }).tool,
        }
      : {}),
  };
  const seen = live && desk && makeSeen({ desk, live, openOn: picked?.openOn, wishAt: wishes?.placeOf });
  return async (req, res, url, p) => {
    // Hetu's tools for Fran: invite, list and cut off people. Only with ADMIN_TOKEN, and only on this server (nginx
    // adds X-Forwarded-For, and the public site answers 404 for /admin/ anyway).
    if (p.startsWith('/admin/')) {
      const t = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1] || '';
      if (!adminToken || req.headers['x-forwarded-for'] || !sameSecret(t, adminToken)) {
        if (t) trail.refused('server', { ip: ipOf(req) });
        throw new Http(401, 'Not here.');
      }
      // What Hetu's MCP was asked to do (trail-calls.js). The graph is the only one with this token, so the entry says it came from there.
      if (p === '/admin/trail' && req.method === 'POST') {
        const b = await readBody(req),
          { status, ...rest } = fromGraph(
            trail,
            b,
            live || undefined,
            rules && boardGate ? withNotes(rules, b, boardGate.users, apps) : rules,
          );
        // A note is written past this service, so what an agent put in one after reading an app is told from here (app-after.js).
        if (status === 200 && ['begin', 'end'].includes(b.phase))
          apps?.after.wrote(auth.admin.owner, b.conn, b.tool, b.phase === 'begin' ? b.on : b.made);
        if (status === 200 && b.phase === 'end' && NOTES.includes(b.tool) && Array.isArray(b.made))
          live?.wrote(
            auth.admin.owner,
            String(b.made[0] ?? '')
              .split(':')
              .at(-1),
          );
        // A call to an app's tool goes to that app, so this is all the desk hears of it.
        if (status === 200 && ['ask', 'begin'].includes(b?.phase) && auth.isOwner(b.who))
          seen?.thing(auth.admin.owner, callOf(b)?.conn, b.tool, b.on);
        return json(res, status, rest);
      }
      if (p === '/admin/people' && req.method === 'GET')
        return json(res, 200, auth.admin.people(url.searchParams.get('app')));
      const act = {
        '/admin/invite': auth.admin.invite,
        '/admin/cutoff': auth.admin.cutOff,
        '/admin/unblock': auth.admin.unblock,
        '/admin/import': auth.admin.import,
      }[p];
      if (act && req.method === 'POST') {
        const b = (await readBody(req)) || {},
          { status, message, ...rest } = act(b, callOf(b.from)?.conn);
        return json(res, status, { ok: status === 200, message, ...rest });
      }
      // An agent's custom artifacts and changes to boards (made.js), from Hetu's MCP.
      if (p === '/admin/desk' && req.method === 'POST' && made) {
        if (!auth.admin.owner) throw new Http(400, 'OWNER_EMAILS is empty, so there’s no desk to change.');
        const b = (await readBody(req, 2 * 1024 * 1024)) || {},
          from = callOf(b.from);
        // What an AI is told as it connects (front-door.js). It has asked for nothing yet, so it's on no board and nothing is noted.
        if (b.tool === AT_DOOR && agentSteps)
          return json(res, 200, agentSteps.door.atDoor(auth.admin.owner, from?.conn));
        Object.assign(b, doing?.sent(auth.admin.owner, b.tool, b.args)); // a plan by an agent whose app doesn't know board_working yet
        seen?.call(auth.admin.owner, from?.conn, b.args);
        // What this agent may do on the boards that the call is about (board-users.js), before anything else is asked of it.
        const users = boardGate?.users,
          mayNot = users?.stopped(auth.admin.owner, from?.conn, b.tool, b.args, made.boardOf),
          within = (go) =>
            users ? users.around(auth.admin.owner, from?.conn, b.tool, b.args, made.boardOf, go) : go();
        if (mayNot) return json(res, 403, { message: mayNot });
        // What a step refuses, for an agent that has a wish (gates.js): before anything else hears of the call, and nothing that access_ask could ask for.
        const stopped = agentSteps?.before(auth.admin.owner, b.tool, b.args, from?.conn);
        if (stopped) return json(res, 409, { message: stopped });
        // What reaches out of Hetu, by an agent that read from a connected app lately (app-after.js): Fran says yes to that call first.
        // The same for what it could lead to, where Fran set that it asks (step-leads.js). A card that asks by itself brings its own question.
        const wants = users?.mustAsk(auth.admin.owner, from?.conn, b.tool, b.args, made.boardOf) ?? '',
          kind =
            wants && b.tool === 'card_use' && (await asksItself({ uses, judge }, auth.admin.owner, b.args?.card))
              ? ''
              : wants,
          held = apps && from ? apps.first(auth.admin.owner, b.tool, b.args, from, kind) : null;
        if (kind && !(apps && from)) return json(res, 403, { message: CANT_WAIT });
        if (held) return json(res, held.status, { ...held, status: undefined });
        const heed = working?.starts(auth.admin.owner, b.tool, b.args, from?.conn),
          // New code while another agent is at work on that card (working.js): it isn't its turn.
          notNow = working?.refuses(auth.admin.owner, b.tool, b.args, from?.conn),
          change =
            !notNow && jobs && b.tool === 'artifact_update' ? changeOf(auth.admin.owner, b.args, from?.conn) : null,
          { status, ...rest } = orAsks(
            auth.admin.owner,
            await within(() =>
              FOR_AGENTS.includes(b.tool) && feedback
                ? feedback.forAgent(auth.admin.owner, b.tool, b.args)
                : ['board_show', 'view_ask'].includes(b.tool) && tour
                  ? b.tool === 'view_ask'
                    ? looks.tool(auth.admin.owner, b.args, from?.conn)
                    : tour.tool(auth.admin.owner, b.args, from)
                  : orderTools[b.tool]
                    ? orderTools[b.tool](auth.admin.owner, b.args, from?.conn)
                    : WISH_TOOLS.includes(b.tool) && wishes
                      ? wishes.tool(auth.admin.owner, b.tool, b.args, from?.conn)
                      : b.tool === START_TOOL && agentSteps
                        ? agentSteps.door.tool(auth.admin.owner, from?.conn)
                        : b.tool === PLAN_TOOL && agentSteps
                          ? agentSteps.tool(auth.admin.owner, b.args, from?.conn)
                          : FOR_CALLED.includes(b.tool) && caller
                            ? caller.tool(auth.admin.owner, b.tool, b.args, from?.conn)
                            : TALK_TOOLS.includes(b.tool) && talks
                              ? talks.tool(auth.admin.owner, b.tool, b.args, from?.conn)
                              : ['card_working', DOING_TOOL].includes(b.tool) && working
                                ? (b.tool === DOING_TOOL ? doing : working).tool(auth.admin.owner, b.args, from?.conn)
                                : b.tool === 'artifact_test' && tryouts
                                  ? keptTests?.mine(b.args)
                                    ? keptTests.tool(auth.admin.owner, b.args)
                                    : tryouts.tool(auth.admin.owner, b.args, from?.conn)
                                  : ['video_make', 'video_get'].includes(b.tool) && shots
                                    ? shots.tool(auth.admin.owner, b.tool, b.args, from?.conn)
                                    : b.tool === 'access_ask' && access
                                      ? access.tool(auth.admin.owner, b.args, from?.conn)
                                      : b.tool === 'board_send' && sent
                                        ? sent.tool(auth.admin.owner, b.args, from?.conn)
                                        : b.tool === 'note_add_files'
                                          ? notesFor(auth.admin.owner)
                                            ? doors.tool(auth.admin.owner, b.args, from?.conn)
                                            : { status: 404, message: 'Notes aren’t set up here.' }
                                          : b.tool === 'board_selected' && picked
                                            ? picked.tool(auth.admin.owner, b.args)
                                            : b.tool === 'board_picture' && boardPictures
                                              ? boardPictures.tool(auth.admin.owner, b.args, res)
                                              : reads.get(b.tool)
                                                ? reads.get(b.tool).tool(auth.admin.owner, b.args, from)
                                                : b.tool === 'file_get' && given
                                                  ? given.tool(auth.admin.owner, b.args, from?.conn, res)
                                                  : b.tool === 'board_view' && view
                                                    ? view.tool(auth.admin.owner)
                                                    : b.tool === 'board_performance' && boardStorage?.slow
                                                      ? boardStorage.slow.tool(auth.admin.owner, b.args)
                                                      : computersSaid.get(b.tool)
                                                        ? computersSaid.get(b.tool).tool(auth.admin.owner)
                                                        : ['computer_tools', 'computer_use'].includes(b.tool) &&
                                                            farTools
                                                          ? farTools.tool(auth.admin.owner, b.tool, b.args, from)
                                                          : ['app_tools', 'app_use'].includes(b.tool) && apps
                                                            ? apps.tool(auth.admin.owner, b.tool, b.args, from)
                                                            : ['card_tools', 'card_use'].includes(b.tool) && uses
                                                              ? harmless.tool(
                                                                  auth.admin.owner,
                                                                  b.tool,
                                                                  b.args,
                                                                  from,
                                                                  uses,
                                                                )
                                                              : b.tool === 'card_problems'
                                                                ? {
                                                                    status: 200,
                                                                    notes:
                                                                      broken?.notes(auth.admin.owner, from?.conn) ?? [],
                                                                    ...((n) => (n ? { waiting: n } : {}))(
                                                                      wishes?.news(auth.admin.owner, from?.conn) ?? 0,
                                                                    ),
                                                                  }
                                                                : b.tool === TERMS_TOOL && terms
                                                                  ? terms.forAgent(auth.admin.owner, b.args)
                                                                  : notNow
                                                                    ? { status: 400, message: notNow }
                                                                    : boardGate
                                                                      ? boardGate.around(
                                                                          auth.admin.owner,
                                                                          String(b.tool),
                                                                          b.args,
                                                                          from,
                                                                          from
                                                                            ? auth.programOf(
                                                                                auth.admin.owner,
                                                                                from.conn,
                                                                              )
                                                                            : '',
                                                                          (tool, args) =>
                                                                            agentMakes(
                                                                              auth.admin.owner,
                                                                              tool,
                                                                              args,
                                                                              from,
                                                                            ),
                                                                        )
                                                                      : agentMakes(
                                                                          auth.admin.owner,
                                                                          String(b.tool),
                                                                          b.args,
                                                                          from,
                                                                        ),
            ),
            b.args,
            from,
          );
        if (from) trust?.used(auth.admin.owner, from.conn);
        if (from && status === 200) apps?.after.did(auth.admin.owner, b.tool, b.args, rest, from.conn);
        if (change && status === 200) change(rest);
        // What came with a message, for whoever just took it or asked for that file.
        if (
          talkFiles &&
          status === 200 &&
          ((b.tool === 'wish_take' && b.args?.back !== true) ||
            (b.tool === 'card_chat' && b.args?.card && b.args.file !== undefined))
        )
          Object.assign(rest, await talkFiles.forAgent(auth.admin.owner, rest.wish, res, b.args?.file ?? null));
        // What stays of the card's versions, for whoever reads its chat (story.js).
        if (story && status === 200 && b.tool === 'card_chat' && b.args?.card && b.args.file === undefined) {
          const at = talks.at(auth.admin.owner, b.args.card),
            kept = at ? story.forAgent(auth.admin.owner, at) : [];
          if (kept.length) rest.story = kept;
          Object.assign(rest, agent?.notes?.data(auth.admin.owner, b.args.card)); // what the last agent there left for the next (agent-note.js)
        }
        // A called Claude may take several at once (caller.js): their files go in one answer.
        if (talkFiles && status === 200 && b.tool === 'messages_take')
          Object.assign(
            rest,
            await talkFiles.forAgent(
              auth.admin.owner,
              rest.messages.map((m) => m.message),
              res,
            ),
          );
        // Where the parts of a website's page come from, for an agent that reads that card (page-source.js).
        if (pageSource && status === 200 && b.tool === 'board_get' && rest.card?.kind === 'website') {
          const page = await pageSource.forAgent(auth.admin.owner, rest.board.id, rest.card.id);
          if (page) rest.card.page = page;
        }
        // The steps Fran wants a wish done by, and a note of which of them this was (process.js). Never in the way of the answer.
        safely(() =>
          Object.assign(rest, agentSteps?.after(auth.admin.owner, b.tool, b.args, status, rest, from?.conn)),
        );
        safely(() =>
          Object.assign(
            rest,
            doing?.called(auth.admin.owner, from?.conn, b.tool, status, rest.board?.id ?? rest.board ?? b.args?.board),
          ),
        );
        working?.did(auth.admin.owner, b.tool, { status, ...rest }, from?.conn, b.args);
        if (heed && status === 200) rest.about_mark = heed;
        // What came of the changes to boards that it suggested (board-gate.js). card_problems is the graph's own, beside another answer.
        if (boardGate && status === 200 && b.tool !== 'card_problems')
          Object.assign(
            rest,
            boardGate.forAgent(auth.admin.owner, from?.conn, b.tool === 'board_get' ? rest.board?.id : ''),
            b.tool === 'board_get' && rest.board?.id ? users.forAgent(auth.admin.owner, from?.conn, rest.board.id) : {},
          );
        if (
          b.tool === 'board_get' &&
          status === 200 &&
          rest.board?.id &&
          wishes?.waiting(auth.admin.owner, rest.board.id)
        )
          rest.board.wishes_waiting = wishes.waiting(auth.admin.owner, rest.board.id);
        // What Fran left on a card, for an agent that reads it, tests it or changes it, so it needn't think of asking (wishes.js).
        if (wishes && status === 200 && AT_WORK.includes(b.tool)) {
          const me = auth.admin.owner,
            a = b.args || {},
            id = a.artifact ?? rest.artifact,
            cards =
              typeof a.card === 'string'
                ? [a.card]
                : typeof id === 'string'
                  ? (working?.cardsOf(me, id.trim()) ?? [])
                  : [];
          const at = b.tool === 'board_get' ? rest.board?.id && { board: rest.board.id } : cards.length && { cards },
            left =
              at &&
              wishes.openAt(
                me,
                at,
                from?.conn,
                ['artifact_update', 'board_set_card'].includes(b.tool) || a.done === true,
              );
          if (left) rest.open_messages = left;
          // What changed in the sockets of the cards plugged into it (news.js). A card without code of its own has no version to tell that it was seen to.
          safely(() => {
            if (cards.length) Object.assign(rest, news?.along(me, cards));
            if (b.tool === 'board_set_card') cards.forEach((c) => news?.seen(me, c));
          });
        }
        // The owner sees that it was read, and by which AI. Never in the way of the answer.
        if (wishes && status === 200) safely(() => wishes.wasRead(auth.admin.owner, b.tool, rest, from?.conn));
        if (talks && status === 200 && !rest.message_answered && ['artifact_update', 'board_set_card'].includes(b.tool))
          rest.card_chat =
            'Tell Fran what you changed, and keep it with what Fran asked in the card’s chat: card_chat_add, or wish_done if it was a wish.';
        seen?.call(auth.admin.owner, from?.conn, b.args, rest);
        return json(res, status, status === 200 ? withLinks(rest, auth.baseOrigin) : rest);
      }
      // The owner's boards, for the graph (graph.js). have: the stamp of the copy it holds.
      if (p === '/admin/graph' && req.method === 'GET' && desk) {
        if (!auth.admin.owner) throw new Http(400, 'OWNER_EMAILS is empty, so there’s no desk to read.');
        const view = graphView({ email: auth.admin.owner, desk, made, ai });
        return json(res, 200, view.stamp === url.searchParams.get('have') ? { stamp: view.stamp, same: true } : view);
      }
      throw new Http(404, 'Not found');
    }
    return NEXT;
  };
}
