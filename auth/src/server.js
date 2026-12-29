// Hetu's sign-in server (served at hetu.home.test; see deploy/nginx-hetu.conf). No framework and no dependencies: Node's http module and built-in SQLite.
// Runs behind nginx on 127.0.0.1:8794. See README.md.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { makeAuth, readPolicy, keyFromPem, newKeyPem, OAuthError, SESSION_COOKIE } from './people/core.js';
import { mailFrom } from './people/mail.js';
import { checkFor, isSpace } from './people/profiles.js';
import { makeDesk } from './boards/desk.js';
import { makeAi } from './agents/ai.js';
import { makePictures } from './cards/pictures.js';
import { makeTrust } from './agents/trust.js';
import { makeApps } from './agents/apps.js';
import { makeFind } from './custom/find.js';
import { makeMade } from './custom/made.js';
import { makeComponents } from './custom/components.js';
import { makeGuestTurns } from './agents/guest-turns.js';
import { makeTour } from './boards/tour.js';
import { makeLooks } from './boards/looks.js';
import { makePicked } from './boards/picked.js';
import { makeView } from './boards/view.js';
import { makeCordValues } from './boards/cord-values.js';
import { makeBroken } from './custom/broken.js';
import { makeProcess } from './agents/process.js';
import { makeWorking } from './agents/working.js';
import { makeDoing } from './agents/doing.js';
import { makeWishes } from './agents/wishes.js';
import { makeTalks } from './agents/talks.js';
import { makeCaller } from './agents/caller.js';
import { makeAgent } from './agents/agent.js';
import { makeGates } from './agents/change-sets.js';
import { hearCode } from './agents/hear-code.js';
import { makeBoardOffers } from './agents/board-offers.js';
import { makeStory } from './agents/story.js';
import { makeVersionNotes } from './agents/version-notes.js';
import { makeJobs } from './agents/jobs.js';
import { makeNews } from './agents/news.js';
import { makeHalted, makeHalt } from './agents/halt.js';
import { makeUndoing } from './agents/undoing.js';
import { makeNewVersions } from './agents/new-versions.js';
import { makeTalkFiles } from './agents/talk-files.js';
import { makeSentOnce } from './agents/sent-once.js';
import { makeAround } from './boards/around.js';
import { closedTo, makeXray } from './agents/xray.js';
import { makeWebsites } from './agents/websites.js';
import { makePageSource } from './boards/page-source.js';
import { makeXrayHand } from './agents/xray-hand.js';
import { makePinned } from './boards/pinned.js';
import { makeBar } from './boards/bar.js';
import { makeKeptTests } from './custom/kept-tests.js';
import { promptsOf } from './agents/prompt-chat.js';
import { makeTryouts } from './custom/tryout.js';
import { makeUses } from './agents/uses.js';
import { harmlessFrom } from './agents/harmless.js';
import { makeJudge } from './agents/judge.js';
import { makePatches } from './cards/patches.js';
import { makeFrozen } from './cards/frozen.js';
import { makeFiled } from './cards/filed.js';
import { makeOpened } from './cards/opened.js';
import { makeRecords } from './cards/records.js';
import { makeInventory } from './cards/inventory.js';
import { withInvento } from './cards/from-invento.js';
import { itemsReader, makeItems } from './cards/items.js';
import { makeWords, wordsReader } from './cards/words.js';
import { makeTasks, makeThoughts } from './cards/tasks.js';
import { makeOurs } from './boards/ours.js';
import { makePacks, shelfFrom } from './shelf/packs.js';
import { makeWelcome } from './boards/welcome.js';
import { detailsFrom, makeTerms } from './people/terms.js';
import { makeSeals, sealKey } from './boards/seal.js';
import { makeChecked } from './boards/checked.js';
import { makePerformance } from './system/performance.js';
import { makePlanUse } from './system/plan-use.js';
import { makeAllowance, mostFrom } from './people/allowance.js';
import { makeBoardStorage } from './boards/storage.js';
import { makeHomes } from './cards/homes.js';
import { makeKeys, keysSecret, waysOut, FOR_ALL } from './people/keys.js';
import { makeKeyCards } from './cards/keycards.js';
import { goingOut } from './cards/going-out.js';
import { makeWay } from './system/gate.js';
import { makeSites, oursOf } from './custom/sites.js';
import { makeFeedback } from './cards/feedback.js';
import { makeBoardFiles, secretKind } from './boards/boardfile.js';
import { looksIn, whoseWords } from './boards/whose-words.js';
import { makeAsCode } from './boards/as-code.js';
import { makeLibrary } from './cards/library.js';
import { makeCopies } from './boards/copies.js';
import { makeLinkedStacks } from './boards/linked.js';
import { makePaste } from './custom/made-paste.js';
import { makeMoves } from './boards/moves.js';
import { makePackages } from './cards/packages.js';
import { makeAskers } from './cards/asker.js';
import { makeOwnBrowsers } from './cards/own-browsers.js';
import { makeDrawn } from './cards/drawn.js';
import { feedsOf, makeReal, makeRoomLights } from './cards/lights.js';
import { makeStrip } from './cards/strip.js';
import { makeGoogle } from './cards/google.js';
import { makeLendable } from './system/lendable.js';
import { makeFarTools } from './agents/far-tools.js';
import { makeKept } from './boards/kept.js';
import { makeMarking } from './boards/marking.js';
import { makeHeldNotes } from './cards/held-notes.js';
import { makeMaps } from './boards/map.js';
import { makeRepos } from './repos/repo.js';
import { startRounds } from './system/rounds.js';
import { makeHetuStory } from './cards/hetu-story.js';
import { makeWeb } from './cards/web.js';
import { makeFlyers } from './cards/flyers.js';
import { makeGmail } from './cards/gmail.js';
import { makeShots } from './cards/shots.js';
import { makeStyles } from './cards/styles.js';
import { makePages } from './cards/pages.js';
import { sendIcon } from './system/icon.js';
import { noteFiles } from './cards/files.js';
import { noteDoors } from './cards/note-doors.js';
import { makeTakers } from './agents/takers.js';
import { makeGivenFiles } from './agents/given-files.js';
import { makeFetchers } from './agents/fetchers.js';
import { makeAllHistories } from './agents/all-histories.js';
import { makeSent } from './boards/sent.js';
import { makeAccess } from './agents/access.js';
import { makeOwnCards } from './agents/own-cards.js';
import { givesOf, makeLiveAsks } from './agents/live-asks.js';
import { makeAsks } from './agents/asks.js';
import { endFor } from './agents/endings.js';
import { routinesOf, withChecks } from './agents/standing.js';
import { makeTrail, NO_TRAIL } from './system/trail.js';
import { buildOf } from './system/trail-calls.js';
import { makeLive, safely } from './agents/live.js';
import { makePings } from './agents/pings.js';
import { makeAiRules } from './agents/ai-rules.js';
import { makeCodeReading } from './agents/code-reading.js';
import { makeOwn } from './agents/own.js';
import { makeMore } from './agents/more.js';
import { makeOwnApps } from './agents/own-apps.js';
import { makeAiOuts } from './agents/ai-outs.js';
import { makeAdmin } from './routes/admin.js';
import { makeOpen } from './routes/open.js';
import { makeSigningIn } from './routes/signing-in.js';
import { makeJoining } from './routes/joining.js';
import { makePagesOfDesk } from './routes/pages.js';
import { makeClient } from './routes/client.js';
import { makeFilesOfNotes } from './routes/files.js';
import { makeApi } from './routes/api.js';
import { CONFIRM_CSP, NOT_THERE, Http, json, html, COOKIE_FORMS, foreignPost, urlOf, NEXT } from './system/web.js';
import { deskVersion, warmDesk } from './system/desk-files.js';
import { goodEnd } from './agents/good-end.js';
import { stopsWell } from './system/stopping.js';
import { apartFrom } from './custom/apart.js';
import { problemIn } from './system/settings.js';
import { codeReader, graphAt, newsReader, noteEditor, noteReader } from './system/readers.js';
import { friendsAt } from './friends/open.js';
import { makeVisitorWishes } from './friends/visitor-wishes.js';
import { siteAt } from './cards/site-at.js';
import { makeBoardPeople } from './agents/board-people.js';
import { makeFriendsPage } from './routes/friends.js';
import { makeShelfPages } from './routes/shelf.js';
import { makeVisitors } from './friends/visitors.js';

export function createApp(
  auth,
  {
    adminToken = '',
    ai = null,
    allowance = null,
    boardGate = null,
    boardPeople = null,
    boardStorage = null,
    webbed = null,
    bar = null,
    components = null,
    broken = null,
    browsers = null,
    drawn = null,
    caller = null,
    agent = null,
    standing = null,
    checked = null,
    clients = null,
    copies = null,
    linked = null,
    pastes = null,
    desk = null,
    farGoogle = null,
    farTools = null,
    apps = null,
    feedback = null,
    fetchImpl = fetch,
    filed = null,
    asCode = null,
    hetuStory = null,
    files = null,
    flyers = null,
    friends = null,
    visitors = null,
    gate = null,
    gmail = null,
    heldNotes = null,
    home = null,
    homes = null,
    inventory = null,
    items = null,
    judge = null,
    kept = null,
    keys = null,
    lamps = null,
    library = null,
    live = null,
    made = null,
    maps = null,
    more = null,
    moves = null,
    opened = null,
    outs = null,
    frozen = null,
    packages = null,
    packs = null,
    shelf = '',
    pages = null,
    patches = null,
    performance = null,
    planUse = null,
    picked = null,
    view = null,
    cordValues = null,
    pings = null,
    pieces = null,
    pinned = null,
    agentSteps = null,
    records = null,
    repos = null,
    rules = null,
    sends = null,
    sent = null,
    access = null,
    asks = null,
    fetchers = null,
    histories = null,
    takers = null,
    allowed = null,
    shots = null,
    site = null,
    sites = null,
    calls = null,
    way = null,
    strip = null,
    styles = null,
    sentOnce = null,
    talkFiles = null,
    talks = null,
    story = null,
    jobs = null,
    news = null,
    halt = null,
    undoing = null,
    keptTests = null,
    tasks = null,
    thoughts = null,
    tour = null,
    looks = null,
    visitorWishes = null,
    trail = NO_TRAIL,
    trust = null,
    tryouts = null,
    harmless = null,
    uses = null,
    welcome = null,
    ours = null,
    terms = null,
    wishes = null,
    words: known = null,
    working = null,
    doing = null,
    xray = null,
    around = null,
    pageSource = null,
  } = {},
) {
  // Fran's notes (Hetu's pieces service) on the desk: only when it's set up, and only for an owner.
  const attached = noteFiles(pieces, fetchImpl, {
    ...(allowance ? { left: allowance.leftNow } : {}),
    ...(homes ? { elsewhere: homes.give } : {}),
  });
  const doors = noteDoors({
    files: attached,
    base: auth?.baseOrigin,
    still: (email, conn) =>
      notesFor(email) && !rules?.paused(email, conn) && (!/^c-/.test(conn) || auth.connected(email, conn) !== null),
  }); // files an agent sends for a note
  farTools?.keepWith(doors.keep);
  const given =
    fetchers &&
    talkFiles &&
    makeGivenFiles({ desk, made, talkFiles, pieces, fetchers, takers, trail, base: auth.baseOrigin, fetchImpl });
  const notesFor = (email) => !!pieces?.url && !!pieces?.token && auth.profiles.makes(email);
  // API keys in Settings: each person's own. Someone who isn't an owner may save an AI's key only (FOR_ALL, keys.js).
  const keysFor = (email) => !!keys && !!email;
  // Semantic cards: each run costs money, so anyone but an owner needs a key of their own, and a place to save it.
  const aiFor = (email) => !!ai && (auth.isOwner(email) || keysFor(email));
  // Browser cards (browsers.js): for an owner, and only when something can reach a browser on their computer.
  const siteFor = (email) => !!site && auth.isOwner(email); // public websites (site.js)
  const flyersFor = (email) => !!flyers && auth.isOwner(email); // pages for guests (flyers.js)
  const gmailFor = (email) => !!gmail && auth.isOwner(email); // drafts in their Gmail (gmail.js)
  const shotsFor = (email) => !!shots && keysFor(email) && auth.isOwner(email); // clips made by Google (shots.js)
  const packagesFor = (email) => !!packages && auth.isOwner(email); // new types of card (packages.js)
  const wordsFor = (email) => !!known && !home && auth.holdsApps(email); // the names of Fran's things, in notes (words.js)
  const inventoryFor = (email) => !!inventory && !!email && !home; // boxes and items of one's own (inventory.js): for everyone who's signed in
  const itemsFor = (email) => !!items && auth.holdsApps(email); // Invento's items as cards (items.js)
  const tasksFor = (email) => !!tasks && auth.holdsApps(email) && auth.appsFor(email).some((a) => a.name === 'todo'); // the to-do app's tasks as a card (tasks.js)
  const thoughtsFor = (email) =>
    !!thoughts && auth.holdsApps(email) && auth.appsFor(email).some((a) => a.name === 'garden'); // the garden's, the same way
  // Web pages in a frame (pages.js). A copy on a computer has none: its Browser cards need the internet.
  pages ||= auth && desk && !home ? makePages({ ours: auth.baseOrigin, domain: auth.cookieDomain }) : null;
  const browserFor = (email) => !!browsers && auth.isOwner(email);
  // Computers paired with the Hetu client: for an owner, like the cards that use them.
  const clientsFor = (email) => !!clients && auth.isOwner(email);
  const guestTurns = makeGuestTurns({ isOwner: (email) => !!auth?.profiles.makes(email) }); // the code editor, for anyone but an owner
  const saving = new Set(); // files in programs one of whose saves is on its way in
  const showing = new Set(); // live jobs one of whose pictures is on its way in
  // What the AIs connected to someone's Hetu are doing (live.js): for whoever may connect one.
  const liveFor = (email) => !!live && auth.mayConnect(email);
  // Someone's own developer mode, as saved: anyone signed in may have it, for themselves. What's only an owner's isn't opened by it: appsFor lists
  // staging copies for an owner alone, and canDev in the settings still means an owner. Never in a copy on a computer.
  const devMode = (email) => !!desk && !home && desk.settings(email).dev;
  // The MCP for people's own boards. It gets nothing that isn't theirs: no graph, no people, no owner, and an app only as them (own-apps.js).
  const own =
    auth?.callerOf && desk && made
      ? makeOwn({
          desk,
          made,
          base: auth.baseOrigin,
          apps: makeOwnApps({ passFor: auth.passFor }),
          trail,
          ...{ rules, wishes, terms },
          gate: boardGate,
          together: auth.profiles.together,
          ...(live ? { live } : {}),
        })
      : null;
  const locked = desk?.locks.made,
    notes =
      story && made
        ? makeVersionNotes({ story, wishes, made, locked, taken: keptTests?.taken || undoing?.taken })
        : null;
  hearCode({ undoing, story, agent, jobs, boardGate });
  /** One of an agent's tools for cards and boards (made.js). Its answer also says how new code went on an open page (broken.js). */
  async function agentMakes(email, tool, args, from) {
    const no = broken?.refusal(email, tool, args, from?.conn);
    if (no) return { status: 400, message: no };
    const make = () => made.use(email, tool, args, 'claude', from?.conn, from ? auth.programOf(email, from.conn) : '');
    const { r, settle } = notes
      ? await notes.around(email, tool, args, from?.conn || '', make)
      : { r: await make(), settle: (x) => x };
    const told = settle(broken && r.note !== 'saved' ? await broken.after(email, tool, args, r, from?.conn) : r);
    return tryouts ? tryouts.noted(email, tool, args, told) : told;
  }
  /** Changes with the chats of the cards, and with how a call to a Claude for them stands. */
  const talksRev = (email) => {
    const all = [
      talks.rev(email),
      caller?.rev(email),
      agent?.rev(email),
      story?.rev(),
      made?.saving.rev(),
      boardGate?.users.mark(email),
    ];
    return all.every((x) => x === undefined) ? undefined : all.map((x) => x ?? 0).join('/');
  };
  /** An agent's call that a limit stopped becomes a question for Fran (more.js), and the agent hears that it waits. */
  const orAsks = (email, r, args, from) => (more ? more.refused(email, r, args, from?.conn) : r);
  /** Whose desk this request may see: the space the person signed in has open (profiles.js), or the owner whose program shows its pass (rooms.js). Only for the desk's page, its
   * API and its cards' pages. Everything else asks auth.sessionEmail, which knows no pass. test/rooms.test.js goes through every address.
   */
  const atDesk = (req) => auth.rooms?.of(req)?.email || spaceOf(req);
  /** The same without a program's pass, for the addresses of performance mode (custom/apart.js). */
  const spaceOf = (req) => auth.profiles.inside(req)?.space || auth.sessionEmail(req);
  /** A step that lets someone or something in goes on only after a fresh check (check.js). Answers it, for the step's entry in the trail. A copy on a computer has none. */
  const sure = (req, step, what = '') => {
    if (!auth.check) return {};
    const of = checkFor(auth.profiles.inside(req)?.space, what);
    if (auth.rooms?.of(req)) throw new Http(403, NOT_THERE); // never from there, also when a browser of theirs has just passed it
    const checked = auth.check.holds(req, step, of);
    if (!checked)
      throw new Http(428, 'Confirm it’s you first.', {
        check: auth.check.needs(auth.anySession(req)?.email, step, of),
      });
    return { checked };
  };
  /** A change to a sensitive card (locks.js) that something other than the card's own file keeps: it goes on, or asks for the check. */
  /** A yes is for what was on the page: b.fed, the cards that reached this one there. A page from before a release sends none. */
  const asSeen = (email, what, b) => {
    if (Array.isArray(b?.fed) && made.unseen(email, what, b.fed))
      throw new Http(409, 'Something else was plugged in meanwhile. Look at it again.');
  };
  const mayTouch = (no) => {
    if (no) throw new Http(no.status, no.error);
  };
  /** For the page: which cards are marked as sensitive (marking.js), and the boards where this browser may change them, with the ms that are left. behind: an AI may still find one by searching (held-notes.js). */
  const shutFor = (email) =>
    desk
      .stamps(email)
      .map((b) => b.id)
      .filter((id) => desk.isLocked(email, id)); // boards no agent may see or change
  const marking = desk ? makeMarking({ desk, site, kept }) : null;
  const sensitiveFor = (req, email) => {
    const left = auth.check?.left(req), // and how long risky steps go on without asking
      behind = auth.profiles.makes(email) && heldNotes?.behind?.(email);
    return { ...marking.marked(email, auth.check?.opened(req), behind), ...(left ? { unasked: left } : {}) };
  };
  /** The same outside the desk: a page that says what they're about to do, while what they sent waits here. c: { route, fields, step, says }. */
  const confirm = (req, res, c, id = auth.check.keep(req, c.route, c.fields)) =>
    html(
      res,
      c.passed ? 200 : 403,
      auth.confirmPage(auth.anySession(req)?.email, id, c, `/desk/v/${deskVersion()}/custom/check-page.js`),
      { 'Content-Security-Policy': CONFIRM_CSP },
    );
  const LETTING = {
    '/invite': [auth?.inviteFrom, 'Invite'],
    '/cutoff': [auth?.cutOffFrom, 'Cut off'],
    '/unblock': [auth?.unblockFrom, 'Let back in'],
    '/asked': [(req, f) => auth.allowAsked(req, f.id), 'Let in'],
    '/codes': [auth?.byCode?.make, 'Invite code'],
    '/codes/show': [auth?.byCode?.show, 'Invite code'],
    '/codes/answer': [auth?.byCode?.allow, 'Let in'],
  };
  const DID = { '/codes': 'invite-code', '/codes/show': 'code-shown', '/codes/answer': 'invite' }; // as the log names them
  /** What the confirm page says of one of these, from what was kept of it. */
  const saysOf = ({ route, fields: f }) =>
    route.startsWith('/codes')
      ? auth.byCode.says(route, f)
      : route === '/unblock' || f.kind === 'unblock'
        ? [`You’re letting ${f.email} back in.`]
        : [
            `You’re inviting ${f.email} to ${auth.appLabel(f.app)}.`,
            ...(f.can_invite ? ['They may invite others too.'] : []),
          ];
  /** What an AI asked for and still waits, as a form of these: { id, kind, email, app, can_invite, conn }, or null. */
  const askedOf = (req, id) => {
    const r = auth.asked.get(auth.sessionEmail(req), String(id ?? ''));
    return r && { id: r.id, kind: r.kind, email: r.email, app: r.app, can_invite: r.may ? '1' : '', conn: r.conn };
  };
  /** Letting someone in, or cutting them off. Letting in is written down first. Cutting off happens whatever the log says. */
  async function letsIn(req, route, f, said = {}) {
    const [fn] = LETTING[route],
      who = auth.sessionEmail(req),
      go = () => fn(req, f);
    return who
      ? trail.around(
          {
            do: route === '/asked' ? f.kind : (DID[route] ?? route.slice(1)),
            who,
            ...said,
            whom: String(f.email ?? '')
              .trim()
              .toLowerCase(),
            app: String(f.app ?? f.apps ?? '').slice(0, 40),
            ...(route === '/codes/show' ? { code: f.id } : {}),
            ...(route === '/codes' ? { most: Number(f.most), lasts: f.lasts } : {}),
          },
          go,
          { safer: route === '/cutoff', kind: 'grant' },
        )
      : go();
  }
  async function letting(req, route, f, said) {
    const out = await letsIn(req, route, f, said),
      [, title] = LETTING[route];
    // The one page that has a code's letters, right after the check. It isn't at an address of its own.
    if (out.code)
      return [
        200,
        auth.byCode.pages.show(out.code, `/desk/v/${deskVersion()}/settings/code-page.js`, out.letters),
        { 'Content-Security-Policy': CONFIRM_CSP, 'Referrer-Policy': 'same-origin' },
      ];
    if (out.go) return [out.status, '', { Location: out.go }];
    return [
      out.status,
      auth.page(
        title,
        `<h1>${title}</h1><p>${out.message.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p><p><a href="/account">Back</a></p>`,
      ),
    ];
  }
  /** Someone who just signed in, or opens a page of Hetu: first to the page that asks them to agree, if they still have to (terms.js). */
  const agreeing = (email, next) => (terms?.needs(email) ? `/agree?rd=${encodeURIComponent(next)}` : next);
  const ipOf = (req) =>
    String(req.headers['x-forwarded-for'] || '')
      .split(',')
      .at(-1)
      .trim() || req.socket.remoteAddress;
  // The addresses, in this order: each answers its own, or passes the request on.
  const hetu = {
    LETTING,
    ...{ access, asCode, asks, fetchers, histories, takers, allowed },
    adminToken,
    agent,
    agentMakes,
    agreeing,
    ai,
    aiFor,
    allowance,
    ...{ boardStorage, webbed },
    around,
    pageSource,
    asSeen,
    askedOf,
    atDesk,
    spaceOf,
    attached,
    auth,
    bar,
    broken,
    browserFor,
    browsers,
    caller,
    checked,
    drawn,
    clients,
    clientsFor,
    components,
    confirm,
    copies,
    linked,
    pastes,
    desk,
    devMode,
    doors,
    given,
    farGoogle,
    farTools,
    apps,
    boardGate,
    boardPeople,
    ...{ ...standing, feedback },
    fetchImpl,
    filed,
    hetuStory,
    files,
    flyers,
    friends,
    visitors,
    flyersFor,
    frozen,
    gate,
    gmail,
    gmailFor,
    guestTurns,
    heldNotes,
    home,
    homes,
    ipOf,
    items,
    inventory,
    inventoryFor,
    itemsFor,
    judge,
    kept,
    keys,
    keysFor,
    known,
    lamps,
    letsIn,
    letting,
    library,
    live,
    liveFor,
    made,
    maps,
    marking,
    mayTouch,
    more,
    moves,
    notesFor,
    opened,
    orAsks,
    ours,
    outs,
    own,
    packages,
    packagesFor,
    packs,
    shelf: packs ? `${auth.baseOrigin}/shelf/` : shelf,
    pages,
    patches,
    performance,
    planUse,
    picked,
    pieces,
    pinned,
    records,
    repos,
    rules,
    saving,
    saysOf,
    sends,
    sensitiveFor,
    sent,
    shots,
    shotsFor,
    showing,
    shutFor,
    site,
    siteFor,
    sites,
    calls,
    way,
    story,
    jobs,
    news,
    halt,
    undoing,
    keptTests,
    strip,
    styles,
    sure,
    sentOnce,
    talkFiles,
    talks,
    talksRev,
    tasks,
    tasksFor,
    terms,
    thoughts,
    thoughtsFor,
    tour,
    looks,
    visitorWishes,
    trail,
    trust,
    tryouts,
    uses,
    harmless,
    view,
    cordValues,
    pings,
    welcome,
    wishes,
    wordsFor,
    working,
    doing,
    agentSteps,
    xray,
  };
  const routes = [
    makeAdmin,
    makeOpen,
    makeShelfPages,
    makeFriendsPage, // before signing in too: it has nothing to do with that
    makeJoining, // before signing in, which takes every post in LETTING for one with an address in it
    makeSigningIn,
    makePagesOfDesk,
    makeClient,
    makeFilesOfNotes,
    makeApi,
  ].map((make) => make(hetu));
  async function handle(req, res, url) {
    const p = url.pathname;
    if (req.method === 'POST' && COOKIE_FORMS.has(p) && foreignPost(req, auth?.baseOrigin))
      throw new Http(403, 'That form has to be sent from Hetu itself.');
    if (p === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (sendIcon(req, res, p)) return;

    // nginx's auth_request in front of each app: answers with a status and, when signed in, X-Auth-Email.
    // Reached straight on 127.0.0.1 by nginx; the public auth.home.test site answers 404 for it.
    if (p === '/verify') {
      const out = auth.verify(req, url.searchParams.get('app'));
      res.writeHead(out.status, {
        'Cache-Control': 'no-store',
        ...(out.status === 200 ? { 'X-Auth-Email': out.email } : {}),
      });
      return res.end();
    }
    for (const answer of routes) if ((await answer(req, res, url, p)) !== NEXT) return;
    throw new Http(404, 'Not found');
  }

  const secure = !!auth?.baseOrigin?.startsWith('https:');
  return http.createServer(async (req, res) => {
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = urlOf(req);
      if (auth?.apart?.shut(req, url)) throw new Http(404, 'Not found'); // its addresses have cards' pages and nothing else
      const there = auth?.rooms?.of(req),
        go = () => (there && trail.within ? trail.within('room', () => handle(req, res, url)) : handle(req, res, url));
      if (there && req.method === 'GET') auth.rooms.hold(req, res); // others answer at once, also the one that ends this very pass
      // Only what a page of the desk asks for can stand behind a change to a sensitive card, and only while it's being answered.
      await (desk && auth && url.pathname.startsWith('/desk/api/')
        ? desk.locks.during((board) => {
            sure(req, 'unlock', board);
          }, go)
        : go());
    } catch (e) {
      if (e instanceof OAuthError) {
        if (!res.headersSent) json(res, e.status, e.body);
        else res.end();
        return;
      }
      const status = e instanceof Http ? e.status : e.unwritten ? 503 : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent)
        json(res, status, { error: e instanceof Http || e.unwritten ? e.message : 'Server error', ...e.more });
      else res.end();
    }
  });
}

/** Read settings, open the database and keys, and build the service. Returns { auth } or { problem }. */
export function setup(cfg) {
  const PROD = cfg.NODE_ENV === 'production';
  const DATA_DIR = cfg.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const policy = readPolicy(cfg);
  const google = {
    clientId: cfg.GOOGLE_CLIENT_ID || '',
    secret: cfg.GOOGLE_CLIENT_SECRET || '',
    authUrl: cfg.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: cfg.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  };
  const base = String(cfg.BASE_URL || '');
  const problem = problemIn(cfg, { PROD, base, google, policy });
  if (problem) return { problem };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const secretFile = path.join(DATA_DIR, '.secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  const keyFile = path.join(DATA_DIR, 'signing-key.pem');
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, newKeyPem(), { mode: 0o600 });
  const db = new DatabaseSync(path.join(DATA_DIR, 'auth.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  // Automatic cut-offs and alerts: in the log always, and to ALERT_WEBHOOK_URL (an ntfy.sh topic, say) if set.
  const alert = (a) => {
    const text =
      a.kind === 'auto-cutoff'
        ? `Hetu cut off ${a.email}${a.app ? ` from ${a.app}` : ''} (${a.reason}); ${a.people.length} people affected. See ${base || 'Hetu'}`
        : `Hetu: ${a.reason} for ${a.email}${a.app ? ` (${a.app})` : ''}. See ${base || 'Hetu'}`;
    console.warn(text);
    if (cfg.ALERT_WEBHOOK_URL)
      fetch(cfg.ALERT_WEBHOOK_URL, { method: 'POST', body: text, signal: AbortSignal.timeout(5000) }).catch((e) =>
        console.error('alert failed:', String(e.message || e)),
      );
  };
  const owns = (email) => policy.owners.has(email) || isSpace(email); // only an owner has a space
  const trail = makeTrail({ dir: path.join(DATA_DIR, 'trail'), isOwner: owns });
  const build = buildOf(path.dirname(fileURLToPath(import.meta.url)));
  trail.tell({ do: 'started', part: 'desk', build });
  const mail = mailFrom(cfg, base, policy.owners.size > 0, DATA_DIR);
  let keys = null,
    sends = null,
    sites = null,
    calls = null,
    linksOf = () => '',
    gmail = null,
    boardPeople = null,
    apps = null,
    visitorWishes = null,
    signedOut = () => {};
  const auth = makeAuth({
    alert,
    trail,
    mail,
    onAsked: (email) => live.poke(email),
    aiName: (email, conn) => live.calledBy(email, conn),
    aiPaused: (email, conn) => rules.paused(email, conn),
    onBlocked: (email) => {
      for (const kept of [keys, sends, sites, calls, gmail, apps, boardPeople, routines]) kept?.forget(email);
      for (const kept of [site ? site.letters : null, visitorWishes, friends, clients.loans]) kept?.forget(email);
      signedOut();
    },
    onOut: () => signedOut(),
    db,
    secret: fs.readFileSync(secretFile, 'utf8').trim(),
    key: keyFromPem(fs.readFileSync(keyFile, 'utf8')),
    baseUrl: base || `http://${cfg.HOST || '127.0.0.1'}:${cfg.PORT || 8794}`,
    google,
    policy,
    cookieDomain: String(cfg.COOKIE_DOMAIN || ''),
    sessionCookieName: String(cfg.SESSION_COOKIE || '') || SESSION_COOKIE,
    devEmail: PROD ? '' : String(cfg.DEV_LOGIN_EMAIL || '').toLowerCase(),
  });
  auth.apart = apartFrom(cfg, base, auth);
  const halted = makeHalted({ db, together: auth.profiles.together }); // who stopped everything agents do (halt.js)
  const piecesUrl = String(cfg.PIECES_URL || '').replace(/\/$/, ''),
    piecesToken = String(cfg.PIECES_DESK_TOKEN || '').trim();
  const pieces =
    piecesUrl && piecesToken.length >= 32 && /^http:\/\/127\.0\.0\.1:\d+$/.test(piecesUrl)
      ? { url: piecesUrl, token: piecesToken }
      : null;
  if (!pieces && (piecesUrl || piecesToken))
    console.warn(
      'Notes on the desk are off: PIECES_URL has to be http://127.0.0.1:<port> and PIECES_DESK_TOKEN 32+ characters.',
    );
  // API keys from the desk's Settings. If their secret can't be read, sign-in still has to work, so only they are off.
  // Every version of a board and a custom card is signed (seal.js). Boards have to be saved also when the key can't be read, so then only that is off.
  let seals = null,
    doing = null; // what the agents have to do
  try {
    seals = makeSeals({ db, key: sealKey(DATA_DIR) });
  } catch (e) {
    console.error('Signing versions is off:', String(e.message || e));
  }
  const desk = makeDesk({ db, seals }),
    records = makeRecords({ db, desk }),
    readItems = itemsReader(cfg),
    items = readItems && makeItems({ db, desk, read: readItems, may: (email) => auth.holdsApps(email) }),
    readWords = wordsReader(cfg),
    words = readWords && makeWords({ read: readWords }),
    tasks = makeTasks(cfg),
    thoughts = makeThoughts(cfg),
    made = makeMade({
      db,
      desk,
      seals,
      chains: () => ai,
      clips: () => shots,
      statsOf: (...a) => site?.statsOf?.(...a) ?? '',
      styles: () => styles,
      rowsIn: records.count,
      copyRows: records.snap,
      handed: (...a) => packages.handed(...a),
      takesItem: (...a) => packages.takesItem(...a),
      shows: (e, app) =>
        auth.holdsApps(e) &&
        (app === 'tasks'
          ? !!tasks && auth.appsFor(e).some((a) => a.name === 'todo')
          : app === 'thoughts'
            ? !!thoughts && auth.appsFor(e).some((a) => a.name === 'garden')
            : !!items),
      hostOf: (...a) => keys?.hostOf(...a) || '',
      fetches: auth.profiles.makes,
      wished: (...a) => wishes.spot(...a),
      onAdded: (...a) => wishes.added(...a),
      wishedOn: (...a) => wishes.fresh.cordOf(...a),
      finds: () => finder,
      carried: (...a) => apps?.after.carry(...a),
      onPorts: (...a) => safely(() => news.changes(...a)), // never in the way of saving
      full: (...a) => allowance.no(...a),
      access: () => access,
      tests: () => keptTests,
      again: () => boardGate.users.again(),
      moves: () => moves,
      hetuStory: () => hetuStory,
    }),
    hetuStory = makeHetuStory({ db, tokenFor: (...a) => githubToken(...a) }), // what changed on Hetu's own cards
    // What changed next door, for agents.
    news = makeNews({ db, desk, get: made.get, shut: (e) => closedTo(desk, made, e), foreign: made.foreign }),
    patches = makePatches({ db, desk }),
    filed = makeFiled({ db, desk }),
    // What waits for a yes, whoever asked.
    waiting = (email) => [
      ...uses.waiting(email),
      ...tour.waiting(email),
      ...auth.asked.list(email),
      ...more.list(email),
      ...sent.list(email),
      ...asks.list(email),
      ...boardGate.waits(email),
      ...(apps?.asks(email) ?? []),
    ],
    live = makeLive({
      connections: auth.connections,
      waiting,
      apps: () => apps,
      more: (email) => more.list(email),
      sent: (email) => sent.list(email),
      access: (email) => asks.list(email),
      gate: (email) => boardGate.state(email),
      presses: (email) => harmless.state(email),
      code: (email) => (auth.isOwner(email) ? { on: codeReading.on(email) } : null),
      rules: (email) => rules.all(email),
      others: auth.connectedApart,
      quiet: auth.asked.quiet,
      asked: (email) => auth.asked.list(email).map((r) => ({ ...r, app: auth.appLabel(r.app) })),
      ...{ outs: () => outs, halted: halted.at },
      doing: (email) => doing?.state(email) ?? [],
      computers: (email) => clients.present(email, ai?.pending(email)),
      lent: (email) => clients.loans.forLive(email),
      nameOf: (space) => ((e) => (auth.isOwner(e) ? 'Fran' : e.split('@')[0]))(auth.profiles.together(space)[0]),
    }),
    codeReading = makeCodeReading({ db, trail, told: live.poke, together: auth.profiles.together }), // of Hetu's own
    rules = makeAiRules({
      ...{ db, trail, code: codeReading },
      may: (email, conn) => live.state(email).connections.some((c) => c.conn === conn),
      told: live.poke,
      halted: halted.at,
      shut: (...a) => apps?.after.shut(...a) ?? '',
      onPause: (...a) =>
        endFor(
          { uses, harmless, farTools, apps, tour, looks, outs, auth, more, sent, asks, trust, shots, boardGate },
          ...a,
          'paused',
        ),
    }),
    tour = makeTour({ desk, trail, told: live.poke }),
    looks = makeLooks({
      ...{ db, desk, trail, told: live.poke },
      stands: (email, conn) => !conn || (!rules.paused(email, conn) && auth.connected(email, conn) !== null),
      nameOf: (email, conn) => live.state(email).connections.find((c) => c.conn === conn)?.name || 'An AI',
    });
  // Which card may use which key. It has none itself, and holds for the key in .env too.
  const gate = makeKeyCards({ db, desk, trail, stampOf: made.stampOf, art: made.artOf });
  const ours = oursOf(cfg, base),
    way = makeWay({
      db,
      trail,
      ...ours,
      blocked: (...a) => sites.closed(...a),
      onBoard: (...a) => sites.boards.no(...a),
    }); // what holds for every card that asks the internet
  sites = makeSites({
    ...{ db, trail, way, ...ours, desk },
    art: made.artOf,
    stampOf: made.stampOf,
    may: auth.profiles.makes,
    alone: (email) => made.alone(email, rules.paused),
    since: (...a) => apps?.after.since(...a) ?? 0,
  });
  try {
    keys = makeKeys({
      db,
      gate,
      trail,
      ...{ closed: sites.closed, way },
      secret: keysSecret(DATA_DIR),
      stampOf: made.stampOf,
      spent: (...a) => ai?.spent(...a),
    });
  } catch (e) {
    console.error('API keys are off:', String(e.message || e));
  }
  desk.onChange((email) => {
    for (const x of [sites, keys]) x?.swept(email, () => desk.cardsOn(email));
  }, 'acts');
  const clients = makeLendable({ db, auth, live, trail, cfg }),
    askers = makeAskers({ list: (email) => desk.list(email), agentOf: auth.programOf }),
    pings = makePings({
      db,
      desk,
      clients,
      waiting,
      held: (email) => ai?.held(email) ?? [],
      foreign: made.foreign,
      halted: halted.at,
    }), // what the Hetu app tells them
    browsers = makeOwnBrowsers({ db, clients, auth, live, desk, trail, by: askers.browser }),
    drawn = makeDrawn({ clients, desk, made, trail, by: askers.browser });
  signedOut = browsers.look;
  desk.countTaken(browsers.taken.has);
  const feeds = feedsOf({ desk, made, opened: (email) => uses.opened(email) });
  const lit = makeReal({ db, clients }),
    cardOf = askers.cardOf;
  const lamps = makeRoomLights({ db, clients, trail, feeds, home: lit, cardOf: cardOf('lights', 'Lights') }),
    strip = makeStrip({ clients, trail, feeds, home: lit, cardOf: cardOf('homelight', 'Real light') });
  desk.lamps(lit.real);
  clients.onBack(lit.real);
  // Semantic cards on the desk. They use the person's own keys from Settings. The Claude key in .env is Fran's: it stands in for an
  // owner's, and never for anyone else's. Someone who may no longer sign in has no key here either, so their chains stop.
  const aiKey = String(cfg.ANTHROPIC_API_KEY || '').trim(),
    feedback = makeFeedback({ db, isOwner: auth.isOwner }),
    perDay = Number(cfg.AI_RUNS_PER_DAY || 100);
  const LIMITED = { boards: desk.madeToday, tickets: feedback.sentToday },
    // What everything that agents ask Fran goes by: whether that AI is still there, isn't paused, and who hears of it.
    asker = {
      db,
      there: (email, conn) => auth.connected(email, conn) !== null,
      paused: rules.paused,
      told: live.poke,
      trail,
    },
    more = makeMore({ ...asker, used: (email, kind) => LIMITED[kind](email) }),
    sent = makeSent({
      ...asker,
      base: auth.baseOrigin,
      check: (...a) => files.check(...a),
      nameOf: (email, conn) => live.state(email).connections.find((c) => c.conn === conn)?.name,
      held: (...a) => !!apps?.after.until(...a),
    });
  const asks = makeAsks({ ...asker, isOwner: auth.isOwner });
  const fetchers = makeFetchers({ ...asker, kind: asks.kind });
  const histories = makeAllHistories({
    ...{ asker, desk, made, kind: asks.kind },
    shown: (email) => friends?.shownBoards(email) ?? [], // made further down, as apps are
    agents: (email) => live.state(email).connections,
    outside: async (...a) => !!(await apps?.outside(...a)),
    secret: (email, text) => !!keys?.inside(email, text) || !!sends?.inside(email, text),
  });
  const access = makeAccess({
    kind: asks.kind,
    desk,
    art: made.get,
    rowsIn: records.count,
    asks: (email) => ai?.asks(email) ?? new Map(),
    going: (email, board, card) =>
      (ai?.state(email, board).cards ?? []).some(
        (c) => c.card === card && !['idle', 'done', 'failed'].includes(c.state),
      ),
  });
  const visitors = makeVisitors({ db, desk, editNote: noteEditor(pieces), told: live.poke }); // what friends wrote in notes during a live show
  const ownCards = (access.own = makeOwnCards({
    ...{ db, desk, words: access.words },
    asks: (email) => ai?.asks(email) ?? new Map(),
    state: (email, board) => ai?.state(email, board),
    said: (email, card) => talks.said(email, card).length > 0,
  }));
  const gives = givesOf(made, () => ai);
  makeLiveAsks({ db, kind: asks.kind, desk, access, art: made.get, ai: () => ai, sends: () => sends, gives });
  desk.allowMore((email) => more.extra(email, 'boards'));
  feedback.allowMore((email) => more.extra(email, 'tickets'));
  const mayAi = (email) => auth.maySignIn(email) || auth.profiles.makes(email); // whose AI cards run: a person who may sign in, or the Work of one
  const spare = (email, service) => (service === 'anthropic' && auth.isOwner(email) ? aiKey : ''),
    readNote = noteReader(pieces);
  // The routers a person's cards may ask, which carry their key themselves: like keyFor, only for someone who may sign in, and one at an address of their own only for an owner, also when it was saved while they were one.
  const mayAsk = (email, r) =>
    r && mayAi(email) && (auth.profiles.makes(email) || FOR_ALL.includes(r.service)) ? r : null;
  ({ sends, calls } = goingOut({
    ...{ db, desk, ours, trail, way, made, auth, keys, readNote },
    secret: keys && keysSecret(DATA_DIR),
    late: () => ({ ai, packages, uses }),
  })); // Send webhook and API call cards
  const ways = waysOut({ keys, gate, spare, may: mayAi, mayAsk, trail });
  // A GitHub token is an owner's, and is only for reading there: a Repo card's code, or a Source card's news.
  const githubToken = (email) => (auth.isOwner(email) && keys?.keyFor(email, 'github', { repo: true })) || '';
  // Google asked through the owner's own computers. Only the cards made below get it.
  const farGoogle =
    keys && makeGoogle({ db, clients, isOwner: auth.isOwner, keyFor: ways.keyFor, trail, changed: live.poke });
  // How much each person may keep here, everything of theirs together.
  const theirs = { db, pieces, notesFor: auth.profiles.makes, together: auth.profiles.together };
  const allowance = makeAllowance({ ...theirs, dir: DATA_DIR, most: mostFrom(cfg) });
  const boardStorage = makeBoardStorage({ ...theirs, desk, made });
  const frozen = makeFrozen({ db, desk, noRoom: allowance.no }); // the pictures of frozen cards
  const ownThings = makeInventory({ db, dir: path.join(DATA_DIR, 'inventory'), noRoom: allowance.no }), // each person's boxes and items
    inventory = withInvento(ownThings, { db, passAs: auth.passAs });
  const styles = keys && makeStyles({ db, dir: path.join(DATA_DIR, 'styles'), desk, noRoom: allowance.no }); // Style cards
  const askOf = (email, card) => ai?.asks(email).get(card) || '',
    webbed = makeWeb({ db, desk, auth, keys, sites, way, ours, trail, askOf, tokenFor: githubToken }); // Web page cards, and searching the web
  const ai =
    keys || aiKey
      ? makeAi({
          db,
          desk,
          styles,
          ...{ sends, calls, sources: webbed.sources, searches: webbed.searches },
          trail,
          ...ways,
          hasKey: (email, service) => !!spare(email, service) || !!keys?.has(email, service),
          ...{ allowed: mayAi, isOwner: auth.isOwner, halted: halted.at, together: auth.profiles.together },
          readNote: async (email, id) => (auth.profiles.makes(email) ? readNote(email, id) : null),
          whatsNew: newsReader(cfg),
          tickets: feedback,
          outsOf: made.outsOf,
          rowsOf: records.textOf,
          itemsOf: async (email, p) => (items && auth.holdsApps(email) ? items.textOf(email, p) : null),
          fileText: filed.textOf,
          linksOf: (...a) => linksOf(...a),
          statsOf: (...a) => site?.statsOf?.(...a) ?? '',
          pageOf: async (email, card) => (apps ? apps.cards.textOf(email, card) : ''),
          pageText: (email, card) => browsers.taken.text(email, card),
          clients,
          google: farGoogle,
          moved: live.poke,
          friendsWords: visitors.stop,
          onEnd: pings.chain,
          pictures: makePictures({ db, dir: path.join(DATA_DIR, 'pictures'), noRoom: allowance.no }),
          ...(cfg.AI_MODEL ? { model: String(cfg.AI_MODEL).trim() } : {}),
          perDay: perDay >= 0 ? Math.floor(perDay) : 100,
        })
      : null;
  const files = makeBoardFiles({
    ...{ db, desk, boardSites: sites.boards },
    made,
    patches,
    ai,
    keys,
    sends,
    sent: () => sent,
    base,
    isOwner: auth.isOwner,
    connects: auth.mayConnect,
    sources: (email) => [
      ...auth.appsFor(email).map((a) => a.name),
      ...(pieces && auth.isOwner(email) ? ['notes'] : []),
    ],
  });
  const asCode = makeAsCode({
    desk,
    made,
    looksIn: (email, text) => looksIn(text, whoseWords(email, base)),
    host: base ? new URL(base).hostname : '',
    readNote: async (email, id) => (auth.isOwner(email) ? readNote(email, id) : null),
    secretIn: (email, text) =>
      secretKind(text) ||
      (keys?.inside(email, text) && 'one of your API keys') ||
      (sends?.inside(email, text) && 'the address of one of your webhooks') ||
      '',
  });
  const moves = makeMoves({ db, desk, made, usual: () => ai.usual('claude'), strict: sites.boards.strict });
  const packages = makePackages({ db, desk, made, files, items });
  const judge = ai && makeJudge({ db, desk, run: ai.consult }),
    uses = makeUses({
      db,
      desk,
      made,
      records,
      judge,
      sends,
      itemOn: packages.itemOn,
      promptOf: (email, card) => ai?.asks(email).get(card) ?? '',
      allowed: auth.isOwner,
      trail,
      told: live.poke,
      paused: rules.paused,
      visited: visitors.marked,
      after: () => apps?.after,
    });
  ai?.withTools(uses);
  const late = () => ({ linked, components, site, friends }), // made further down
    harmless = harmlessFrom({ db, desk, made, trail, auth, rules, halted, ai, packages, live, late });
  const library = makeLibrary({ db, desk, made, patches, ai, styles, uses });
  const finder = makeFind({ made, library: () => library });
  const outs = makeAiOuts({
    db,
    desk,
    made,
    run: ai?.run,
    promptOf: (email, card) => ai?.asks(email).get(card) ?? '',
    readNote: async (email, id) => (auth.isOwner(email) ? readNote(email, id) : null),
    trail,
    allowed: (email) => mayAi(email) && auth.mayConnect(email),
    nameOf: live.calledBy,
    paused: rules.paused,
    told: live.poke,
  });
  const farTools = makeFarTools({ clients, by: askers.agent, trail, paused: rules.paused });
  if (keys)
    apps = makeApps({
      db,
      desk,
      secret: keysSecret(DATA_DIR),
      socket: String(cfg.APPS_SOCKET || ''),
      base: auth.baseOrigin,
      ...ours,
      trail,
      ...{ paused: rules.paused, leads: (...a) => boardGate.users.leadsOff(...a) },
      told: live.poke,
      may: (email) => auth.maySignIn(email) && auth.isOwner(email),
      agents: live.callable,
    });
  apps?.start();
  const wary = (...a) => !!apps?.after.wary(...a),
    trust = makeTrust({ db, programOf: auth.connected, paused: rules.paused, wary, trail });
  const components = makeComponents({ db, desk, made, paused: rules.paused });
  const maps = makeMaps({ db, desk }),
    repos = makeRepos({ maps, desk, ai, tokenFor: githubToken });
  const around = makeAround({
    desk,
    made,
    read: readWords,
    graphOwner: () => auth.admin.owner,
    isOwner: auth.isOwner,
    appsFor: auth.appsFor,
    aiCalled: sent.called,
  });
  const picked = makePicked({ desk, made, ai, around }),
    view = makeView({ desk, made }),
    cordValues = makeCordValues(),
    tryouts = makeTryouts({ made }),
    working = makeWorking({ desk }),
    talkFiles = makeTalkFiles({ db, pieces, takes: auth.isOwner }),
    sentOnce = makeSentOnce({ db }),
    wishes = makeWishes({
      db,
      desk,
      attached: talkFiles.names,
      onReady: (email, card) => (talks.handed.unnamed(), pings.over(email, 'answer', { card })),
    }),
    agentSteps = makeProcess({
      db,
      desk,
      wishes,
      cardsOf: working.cardsOf,
      art: made.get,
      writer: made.writer,
      tested: tryouts.testedOf,
      ais: (email) => live?.callable(email) ?? [],
      paused: (email, conn) => !!rules?.paused(email, conn),
    }),
    talks = makeTalks({
      db,
      desk,
      wishes,
      files: talkFiles,
      versionOf: (email, id) => made.get(email, id)?.version,
      promptOf: (email, card) => ai?.asks(email).get(card) ?? '',
      shut: (email) => closedTo(desk, made, email),
      readers: () => boardGate.users.readers,
    }),
    pinned = makePinned({ db, desk, made, trail }),
    bar = makeBar({ db, desk, trusts: (email) => trust.list(email).map((t) => t.id) });
  const pageSource = makePageSource({
    ...{ desk, made, readNote, isOwner: auth.isOwner },
    closedTo: (email) => closedTo(desk, made, email),
  });
  const webs = {
    ...makeWebsites({ site: () => site, desk, made, closedTo: (email) => closedTo(desk, made, email) }),
    page: pageSource.forAgent,
  };
  const xray = ai && {
    ...makeXray({ desk, made, ai, clients, isOwner: auth.isOwner, readNote, trail, around, webs }),
    hand: makeXrayHand({ desk, made, talks, trail, isOwner: auth.isOwner }),
  };
  // The Claude Hetu calls for a message on a card. Its token is sealed with the keys' secret, so without that there's none.
  const broken = makeBroken({
    db,
    made,
    talks,
    openOn: picked.openOn,
    news: (email) => caller?.news(email),
    busyOn: (email) => working.marks(email).map((m) => m.card),
  });
  const jobs = makeJobs({ db }); // which piece of work each change came from. agent: Claude Code on the owner's own computer, for the chats
  const story = makeStory({
    db,
    talks,
    code: (email, id, n) => made.get(email, id, n)?.code ?? null,
    waits: (email, id) => made.waitsOn(email, id)?.id || '',
    told: live.poke,
  });
  const boardGate = makeGates({
    ...{ db, desk, made, talks, trail, halted, told: live.poke, without: asks.without },
    ...{ isOwner: (e) => auth.isOwner(e), keeps: (...a) => keptTests.keeps(...a) },
    letsIn: (...a) => undoing.letsIn(...a),
    shut: (e) => closedTo(desk, made, e),
    still: (email, conn) => auth.connected(email, conn) !== null && !rules.paused(email, conn),
    held: (...a) => !!apps?.after.until(...a),
    ...{ program: auth.programOf, onWish: (...a) => wishes.placeOf(...a), chatsGo: (e) => offers.auto(e) },
    since: (e, conn) => auth.connections(e).find((c) => c.conn === conn)?.since ?? 0,
    lowered(e, board, conn, all) {
      // What it still had waiting there goes: uses of cards, and where it's about all boards of apps and computers too.
      for (const c of conn ? [conn] : auth.connections(e).map((x) => x.conn))
        for (const x of all ? [uses, harmless, farTools, apps] : [uses, harmless]) x?.stopFor(e, c);
    },
  });
  boardPeople = makeBoardPeople({ db, desk, sharing: auth.sharing, trail, told: live.poke });
  desk.lastLook((...a) => boardGate.users.atSave(...a) || sites.boards.parts(...a));
  const pastes = makePaste({ db, desk, made, uses }),
    linked = makeLinkedStacks({ db, desk, made, pastes });
  const offers = makeBoardOffers({
    ...{ db, desk, made, pastes, talks, trail, clients, halted, ownCards, outside: uses.outsideOf },
    ...{ may: boardGate.users.ofChats, mayNote: boardGate.users.noteOfChats, setAt: boardGate.users.setAt },
    editNote: noteEditor(pieces),
    prompts: promptsOf({ db, desk, made, ai, talkFiles, shrinks: tryouts.shrinks }),
    wrote: live.wrote,
  });
  visitorWishes = makeVisitorWishes({ db, desk, talks, trail, told: live.poke, agent: () => agent });
  const agent = makeAgent({
    ...{ db, clients, talks, offers, around, webs, feedback, histories, code: codeReading.forChats(codeReader(cfg)) },
    ...{ wishes, made, story, jobs, news },
    atOnce: (...a) => keptTests.atOnce(...a),
    orders: agentSteps.told,
    slow: boardStorage.slow.tool,
    tryouts,
    files: talkFiles,
    working,
    values: cordValues,
    ...{ trail, told: live.poke, halted: halted.at },
    textOf: async (...a) => xray?.textOf(...a) ?? '',
    may: (email) => (auth.maySignIn(email) && auth.isOwner(email)) || (isSpace(email) && auth.profiles.makes(email)),
  });
  ai?.withJobs({ made, talks, agent, told: live.poke });
  const kit = { db, desk, made, clients, trail, live, halted, agent, auth, boardGate },
    routines = routinesOf(kit, () => ({ desk, friends, boardPeople, site }));
  doing = makeDoing({ desk, jobs: agentSteps.doing, runs: agent.doing, marks: working.marks, told: live.poke });
  const caller =
    keys &&
    makeCaller({
      db,
      secret: keysSecret(DATA_DIR),
      places: { chat: agent.place, problem: broken.place },
      ...{ trail, told: live.poke, halted: halted.at },
      may: (email) => auth.maySignIn(email) && auth.isOwner(email),
    });
  const heldNotes =
    pieces && auth.admin.owner
      ? makeHeldNotes({ desk, pieces, email: auth.admin.owner, spaces: auth.profiles.works, graph: graphAt(cfg) })
      : null;
  const takers = makeTakers({ db, clients }); // files for the AIs that work on their own computers
  const homes = makeHomes({ db, clients, pieces, notesFor: auth.isOwner }); // copies of large files on their own computers
  const opened = makeOpened({
    db,
    clients,
    by: askers.file,
    pieces,
    noRoom: allowance.noNow,
    trail,
    desk,
    onRendered: pings.over,
  });
  // Video cards (shots.js): with a person's own Google key only, and only for an owner.
  const shots =
    keys &&
    makeShots({
      db,
      base,
      google: farGoogle,
      dir: path.join(DATA_DIR, 'shots'),
      desk,
      noRoom: allowance.no,
      hasKey: (email) => keys.has(email, 'gemini'),
      keyFor: ways.keyFor,
      whyNot: ways.whyNot,
      counted: ways.counted,
      may: (email) => auth.maySignIn(email) && auth.isOwner(email),
      spent: (...a) => ai?.spent(...a),
      onEnd: (r, state) => pings.over(r.email, state === 'done' ? 'done' : 'failed', { card: r.card }),
      halted: halted.at,
      trail,
      closed: made.isShut,
      still: (email, conn) => !rules.paused(email, conn) && (!/^c-/.test(conn) || auth.connected(email, conn) !== null),
      agents: (email) =>
        live
          .state(email)
          .connections.filter((c) => !c.ended && !c.paused)
          .map(({ conn, name }) => ({ conn, name })),
    });
  const undoing = makeNewVersions({
      undoing: makeUndoing({ jobs, made, wentBack: story.wentBack, undone: agent.undone }),
      ...{
        db,
        made,
        jobs,
        story,
        trail,
        told: live.poke,
        undone: agent.undone,
        knows: agent.used,
        offers: agent.offers,
      },
      held: (...a) => !!apps?.after.until(...a),
      boardAsks: boardGate.users.codeWaits,
      ...{ read: wishes.fresh.readFor, copies: records.copies, tests: () => keptTests },
    }),
    keptTests = makeKeptTests({
      ...{ db, made, tryouts, undoing, trail, locked: desk.locks.made, told: live.poke },
      still: (email, conn) =>
        !halted.at(email) && !rules.paused(email, conn) && (!/^c-/.test(conn) || auth.connected(email, conn) !== null),
    }),
    apart = [routines, clients.loans, ...(apps ? [apps] : [])],
    begun = [uses, harmless, farTools, tour, looks, outs, undoing, browsers, ...apart],
    halt = makeHalt({ halted, trail, live, agent, offers, boardGate, boardPeople, ai, shots, drawn, desk, begun });
  // Pages for guests (flyers.js). Their pictures are copies of what a Picture card made.
  const flyers = makeFlyers({
    db,
    base,
    dir: path.join(DATA_DIR, 'flyers'),
    desk,
    drawn: (email, id) => ai?.drawn(email, id) || null,
    lastOf: (email, card) => ai?.lastDrawn(email, [card]).at(-1)?.id || '',
    may: (email) => auth.maySignIn(email) && auth.isOwner(email),
  });
  linksOf = flyers.textOf;
  const { site, host: sitesHost } = siteAt(cfg, { db, desk, made, auth, readNote }),
    friends = friendsAt(cfg.FRIENDS_HOST, {
      ...{ site, host: sitesHost, prod: PROD, pieces, live, log: trail, dir: path.join(DATA_DIR, 'friends') },
      ...{ desk, made, looks, wishes: visitorWishes, visitors, ai: () => ai, shots: () => shots, calls: () => calls },
      ...{ db, levels: boardPeople, sharing: auth.sharing, home: auth.baseOrigin, mail: () => auth.mail },
      ...{ works: (email) => working.marks(email).map((m) => m.card), shown: histories.opened.note },
      may: (email) => auth.maySignIn(email) && auth.isOwner(email),
    });
  // Drafts in the owner's Gmail (gmail.js), with a Google client of its own (GMAIL_CLIENT_ID), so that signing in never depends on it. Without the secret of the API keys there are none.
  if (keys)
    gmail = makeGmail({
      db,
      desk,
      google: {
        ...google,
        clientId: String(cfg.GMAIL_CLIENT_ID || '').trim(),
        secret: String(cfg.GMAIL_CLIENT_SECRET || '').trim(),
      },
      secret: keysSecret(DATA_DIR),
      base,
      trail,
      may: (email) => auth.maySignIn(email) && auth.isOwner(email),
    });
  const copies = makeCopies({ db, desk, made, patches, records, ai, styles, shots, flyers, apps, uses, frozen });
  const checked = seals && makeChecked({ desk, made, seals, pieces, notesFor: auth.isOwner });
  // The owner's alone, and Hetu has one owner in practice: with several, the first one's boards have names there.
  const performance = makePerformance({
    db,
    dir: DATA_DIR,
    desk,
    owner: [...policy.owners][0] || '',
    build,
    pieces,
    clients,
    warn: ({ used, all }) => {
      if (!auth.mail) return false;
      auth.mail.alert({ kind: 'disk', used, all });
      return true;
    },
  });
  const kept = makeKept({ db, desk, clients, ai, patches, made, records, copies }),
    terms = makeTerms({ db, trail, auth, details: detailsFrom(cfg) }),
    welcome = makeWelcome({ db, desk, records, ai: keys && ai, terms: terms.ready }),
    hetuBoards = makeOurs({ db, desk, made, files }),
    packs = cfg.SHELF === '1' ? makePacks({ files }) : null;
  const all = {
    adminToken: String(cfg.ADMIN_TOKEN || '').trim(),
    ai,
    allowance,
    ...{ boardStorage, webbed },
    auth,
    bar,
    broken,
    browsers,
    drawn,
    caller,
    agent,
    story,
    jobs,
    news,
    halt,
    undoing,
    keptTests,
    checked,
    clients,
    components,
    copies,
    linked,
    pastes,
    desk,
    farGoogle,
    farTools,
    apps,
    boardGate,
    ...{ boardPeople, routines },
    feedback,
    asCode,
    filed,
    hetuStory,
    files,
    flyers,
    friends,
    visitors,
    gate,
    gmail,
    heldNotes,
    homes,
    inventory,
    items,
    judge,
    kept,
    keys,
    lamps,
    library,
    live,
    made,
    maps,
    more,
    moves,
    opened,
    outs,
    frozen,
    packages,
    packs,
    shelf: shelfFrom(cfg.SHELF_FROM, { local: !PROD }), // whose packs this Hetu opens
    patches,
    performance,
    planUse: clients && makePlanUse({ db, owner: [...policy.owners][0] || '', clients }),
    picked,
    view,
    cordValues,
    pieces,
    pings,
    pinned,
    policy,
    records,
    repos,
    rules,
    sends,
    sent,
    ...{ access, asks, fetchers, histories, takers },
    ...{ shots, site, sites },
    calls,
    way,
    strip,
    styles,
    sentOnce,
    talkFiles,
    talks,
    tasks,
    thoughts,
    tour,
    looks,
    visitorWishes,
    trail,
    trust,
    tryouts,
    uses,
    harmless,
    welcome,
    ours: hetuBoards,
    terms,
    wishes,
    words,
    working,
    doing,
    agentSteps,
    xray,
    around,
    pageSource,
  };
  histories.begin();
  return withChecks(all, { db, halted: halted.at });
}

// ---------- run ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hetu = setup(process.env),
    { ai, auth, desk, policy, problem, wishes } = hetu;
  if (problem) {
    console.error(`${problem}. Fix it in .env before starting.`);
    process.exit(1);
  }
  const PORT = Number(process.env.PORT || 8794),
    HOST = process.env.HOST || '127.0.0.1';
  const open = [...policy.apps.values()].filter((a) => a.emails === '*').map((a) => a.name);
  startRounds(hetu);
  const server = createApp(auth, hetu);
  stopsWell(server, goodEnd({ ai, wishes }));
  if (desk) warmDesk().catch((e) => console.error('desk files', String(e.message || e)));
  server.listen(PORT, HOST, () =>
    console.log(
      `Hetu sign-in on http://${HOST}:${PORT}; sign-in open to ${policy.signin === '*' ? 'any Google account' : policy.signin.size + ' address(es)'}; apps: ${[...policy.apps.keys()].join(', ') || 'none'}; open to everyone who signs in: ${open.join(', ') || 'none'}`,
    ),
  );
}
