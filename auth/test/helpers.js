import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.js';
import { makeAuth, readPolicy, keyFromPem, newKeyPem } from '../src/people/core.js';
import { makeDesk } from '../src/boards/desk.js';
import { makeFind } from '../src/custom/find.js';
import { makeMade } from '../src/custom/made.js';
import { makeMoves } from '../src/boards/moves.js';
import { makeComponents } from '../src/custom/components.js';
import { makeTrust } from '../src/agents/trust.js';
import { makeApps } from '../src/agents/apps.js';
import { makeTour } from '../src/boards/tour.js';
import { makeLooks } from '../src/boards/looks.js';
import { makeVisitorWishes } from '../src/friends/visitor-wishes.js';
import { makePicked } from '../src/boards/picked.js';
import { makeBoardStorage } from '../src/boards/storage.js';
import { makeView } from '../src/boards/view.js';
import { makeCordValues } from '../src/boards/cord-values.js';
import { makeBroken } from '../src/custom/broken.js';
import { makeJobs } from '../src/agents/jobs.js';
import { makeNewVersions } from '../src/agents/new-versions.js';
import { makeUndoing } from '../src/agents/undoing.js';
import { makeNews } from '../src/agents/news.js';
import { makeWorking } from '../src/agents/working.js';
import { makeWishes } from '../src/agents/wishes.js';
import { makeProcess } from '../src/agents/process.js';
import { makeTalks } from '../src/agents/talks.js';
import { makeTalkFiles } from '../src/agents/talk-files.js';
import { makeSentOnce } from '../src/agents/sent-once.js';
import { makeBoardGate } from '../src/agents/board-gate.js';
import { withChangeSets } from '../src/agents/change-sets.js';
import { closedTo, makeXray } from '../src/agents/xray.js';
import { makeXrayHand } from '../src/agents/xray-hand.js';
import { makeAround } from '../src/boards/around.js';
import { makePinned } from '../src/boards/pinned.js';
import { makeBar } from '../src/boards/bar.js';
import { makeKeptTests } from '../src/custom/kept-tests.js';
import { makeTryouts } from '../src/custom/tryout.js';
import { makeFeedback } from '../src/cards/feedback.js';
import { makeRecords } from '../src/cards/records.js';
import { makeTerms } from '../src/people/terms.js';
import { makeWelcome } from '../src/boards/welcome.js';
import { makePatches } from '../src/cards/patches.js';
import { makeFiled } from '../src/cards/filed.js';
import { makeLibrary } from '../src/cards/library.js';
import { makePackages } from '../src/cards/packages.js';
import { makeLive } from '../src/agents/live.js';
import { makeKeys } from '../src/people/keys.js';
import { makeKeyCards } from '../src/cards/keycards.js';
import { makeMore } from '../src/agents/more.js';
import { makeAccess } from '../src/agents/access.js';
import { makeOwnCards } from '../src/agents/own-cards.js';
import { givesOf, makeLiveAsks } from '../src/agents/live-asks.js';
import { makeBoardPeople } from '../src/agents/board-people.js';
import { makeAsks } from '../src/agents/asks.js';
import { makeTakers } from '../src/agents/takers.js';
import { makeAllHistories } from '../src/agents/all-histories.js';
import { makeFetchers } from '../src/agents/fetchers.js';
import { endFor } from '../src/agents/endings.js';
import { makeAllowed } from '../src/agents/allowed.js';
import { NO_TRAIL } from '../src/system/trail.js';
import { makeSent } from '../src/boards/sent.js';
import { makeBoardFiles } from '../src/boards/boardfile.js';
import { makeAiRules } from '../src/agents/ai-rules.js';
import { makeAiOuts } from '../src/agents/ai-outs.js';
import { written } from '../src/people/check.js';

export const CB = 'https://claude.ai/api/mcp/auth_callback';
export const GRAPH = 'https://graph.home.test/mcp';
export const HETU = 'https://hetu.home.test/mcp';
export const INVENTO = 'https://invento.home.test/mcp';
export const ERB = 'https://erb.home.test/mcp';

export const POLICY_ENV = {
  SIGNIN_EMAILS: 'fran@example.com,friend@example.com',
  APP_HETU_EMAILS: 'fran@example.com',
  APP_HETU_RESOURCES: `${GRAPH},${HETU}`,
  APP_HETU_HOSTS: 'graph.home.test,hetu.home.test',
  APP_INVENTO_EMAILS: '*',
  APP_INVENTO_HOSTS: 'invento.home.test',
  APP_INVENTO_RESOURCES: INVENTO,
};

/** erb's settings as its project asked: sign-in open to any Google account, erb open to all, Hetu and Invento kept to Fran. */
export const OPEN_ENV = {
  SIGNIN_EMAILS: '*',
  APP_HETU_EMAILS: 'fran@example.com',
  APP_HETU_RESOURCES: `${GRAPH},${HETU}`,
  APP_HETU_HOSTS: 'graph.home.test,hetu.home.test',
  APP_INVENTO_EMAILS: 'fran@example.com',
  APP_INVENTO_HOSTS: 'invento.home.test',
  APP_INVENTO_RESOURCES: INVENTO,
  APP_GARDEN_HOSTS: 'garden.home.test',
  APP_ERB_EMAILS: '*',
  APP_ERB_HOSTS: 'erb.home.test',
  APP_ERB_RESOURCES: ERB,
};

/** A running sign-in service on a free port. dev signs in as that address without Google. */
export async function bootAuth(
  t,
  {
    adminToken = '',
    ai = null,
    allowance = null,
    asCode = null, // stacks as code on this same desk (as-code.js)
    boardFiled = false, // board files on this same desk, for a board that an agent sends
    browsers = null,
    agented = null,
    called = null,
    chained = null,
    clients = null,
    cookieName,
    dev = 'fran@example.com',
    env = POLICY_ENV,
    farGoogle = null,
    readLately = null, // readLately(email, conn): whether that AI read from a connected app lately (change-sets.js)
    fetchImpl,
    files = null,
    flyers = null,
    trySlow = undefined, // () => how many ms trying out an AI's suggestion may take
    apps = null, // connected apps on this same desk: what makeApps gets besides
    gmail = null,
    google = { clientId: '' },
    heldNotes = null,
    homes = null,
    items = null,
    kept = null,
    keyed = false,
    keys = null,
    lamps = null,
    library = false,
    mail = null,
    opened = null,
    packages = false,
    packs = null, // the shelf (src/shelf/packs.js)
    shelf = '',
    pages = null,
    performance = null,
    planUse = null,
    pieces = null,
    pings = null,
    piecesFetch,
    records = false,
    sends = null,
    site = null,
    friends = null,
    sites = null,
    source = '',
    styled = null, // the Style cards on this same desk
    halt = null,
    tasks = null,
    terms = null,
    thoughts = null,
    tourLimits,
    trail,
    uses = null,
    welcome = false,
    ours = null,
    words = null,
  } = {},
) {
  const db = new DatabaseSync(':memory:');
  const key = keyFromPem(newKeyPem());
  // The port is held until the app takes it over below, so no other test can get it in between.
  const held = net.createServer();
  await new Promise((r) => held.listen(0, '127.0.0.1', r));
  const port = held.address().port;
  const base = `http://127.0.0.1:${port}`;
  const auth = makeAuth({
    db,
    secret: 's'.repeat(64),
    key,
    baseUrl: base,
    google,
    policy: readPolicy(env),
    cookieDomain: '',
    devEmail: dev,
    onAsked: (e) => live.poke(e),
    aiName: (e, conn) => live.calledBy(e, conn),
    aiPaused: (e, conn) => rules.paused(e, conn),
    mail,
    ...(trail ? { trail } : {}),
    ...(cookieName ? { sessionCookieName: cookieName } : {}),
  });
  if (fetchImpl) {
    const gb = auth.googleBack;
    auth.googleBack = (req, url) => gb(req, url, fetchImpl);
  }
  const desk = makeDesk({ db });
  let keptTests = null;
  // chained: what runs the chains on this same desk (ai.js).
  if (chained) ai = chained({ db, desk });
  const styles = styled?.({ db, desk }) ?? null;
  const talkFiles = makeTalkFiles({ db, pieces, takes: (e) => auth.isOwner(e) }),
    wishes = makeWishes({
      db,
      desk,
      attached: talkFiles.names,
      onReady: () => talks?.handed.unnamed(),
    }),
    made = makeMade({
      db,
      desk,
      fetches: auth.isOwner,
      wished: wishes.spot,
      onAdded: wishes.added,
      wishedOn: wishes.fresh.cordOf,
      finds: () => finder,
      carried: (...a) => linked?.after.carry(...a),
      onPorts: (...a) => news.changes(...a),
      tests: () => keptTests,
      again: () => boardGate.users.again(),
      moves: () => moves,
      access: () => access,
      ...(records ? { rowsIn: (...a) => rows.count(...a), copyRows: (...a) => rows.snap(...a) } : {}),
      ...(chained ? { chains: () => ai } : {}),
      styles: () => styles,
    });
  const moves = makeMoves({ db, desk, made }),
    finder = makeFind({ made });
  const news = makeNews({
    db,
    desk,
    get: made.get,
    shut: (e) => closedTo(desk, made, e),
    foreign: (...a) => made.foreign(...a),
  });
  // keyed: keys and their rules on this same desk, with a service that takes every key.
  const gate = keyed
    ? makeKeyCards({ db, desk, ...(trail ? { trail } : {}), stampOf: made.stampOf, art: made.artOf })
    : null;
  if (keyed)
    keys = makeKeys({
      db,
      gate,
      ...(trail ? { trail } : {}),
      secret: crypto.randomBytes(32),
      stampOf: made.stampOf,
      send: async () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') }),
    });
  const rows = records ? makeRecords({ db, desk }) : null;
  const picked = makePicked({ desk, made, ai }),
    view = makeView({ desk, made }),
    boardStorage = makeBoardStorage({ db, desk, made }),
    cordValues = makeCordValues(),
    broken = makeBroken({ db, made, openOn: picked.openOn });
  const live = makeLive({
    connections: auth.connections,
    waiting: (e) => [
      ...(used?.waiting(e) ?? []),
      ...auth.asked.list(e),
      ...more.list(e),
      ...sent.list(e),
      ...asks.list(e),
      ...boardGate.waits(e),
      ...(linked?.asks(e) ?? []),
    ],
    apps: () => linked,
    access: (e) => asks.list(e),
    gate: (e) => boardGate.state(e),
    more: (e) => more.list(e),
    sent: (e) => sent.list(e),
    asked: auth.asked.list,
    quiet: auth.asked.quiet,
    rules: (e) => rules.all(e),
    others: auth.connectedApart,
    outs: () => outs,
    together: 5,
  });
  const rules = makeAiRules({
      db,
      ...(trail ? { trail } : {}),
      may: (e, conn) => live.state(e).connections.some((c) => c.conn === conn),
      told: live.poke,
      shut: (...a) => linked?.after.shut(...a) ?? '',
      onPause: (...a) =>
        endFor({ apps: linked, uses: used, outs, auth, more, sent, asks, trust, boardGate }, ...a, 'paused'),
    }),
    linked = apps
      ? makeApps({
          db,
          desk,
          secret: crypto.randomBytes(32),
          base,
          paused: rules.paused,
          leads: (...a) => boardGate.users.leadsOff(...a),
          told: live.poke,
          may: auth.isOwner,
          agents: live.callable,
          ...(trail ? { trail } : {}),
          ...apps,
        })
      : null,
    trust = makeTrust({
      db,
      programOf: auth.connected,
      paused: rules.paused,
      wary: (...a) => !!linked?.after.wary(...a),
      trail,
    }),
    used = uses?.({ db, desk, made, told: live.poke, paused: rules.paused, after: () => linked?.after }) ?? null;
  const outs = makeAiOuts({
    db,
    desk,
    made,
    ...(trail ? { trail } : {}),
    nameOf: live.calledBy,
    paused: rules.paused,
    told: live.poke,
  });
  const feedback = makeFeedback({ db, isOwner: auth.isOwner }),
    limited = { boards: desk.madeToday, tickets: feedback.sentToday };
  const more = makeMore({
    db,
    used: (e, kind) => limited[kind](e),
    there: (e, conn) => auth.connected(e, conn) !== null,
    paused: rules.paused,
    told: live.poke,
    ...(trail ? { trail } : {}),
  });
  const boardFiles =
      files?.({ db, desk, made, auth }) ??
      makeBoardFiles({
        db,
        desk,
        made,
        ai,
        patches: makePatches({ db, desk }),
        sent: () => sent,
        isOwner: auth.isOwner,
      }),
    sent = makeSent({
      db,
      base,
      check: boardFiles.check,
      there: (e, conn) => auth.connected(e, conn) !== null,
      paused: rules.paused,
      nameOf: (e, conn) => live.state(e).connections.find((c) => c.conn === conn)?.name,
      held: (...a) => !!linked?.after.until(...a),
      told: live.poke,
      ...(trail ? { trail } : {}),
    });
  const asks = makeAsks({
    db,
    isOwner: auth.isOwner,
    there: (e, conn) => auth.connected(e, conn) !== null,
    paused: rules.paused,
    told: live.poke,
    ...(trail ? { trail } : {}),
  });
  const takers = clients ? makeTakers({ db, clients }) : null;
  const fetchers = makeFetchers({
    db,
    kind: asks.kind,
    there: (e, conn) => auth.connected(e, conn) !== null,
    told: live.poke,
    ...(trail ? { trail } : {}),
  });
  const shownOn = { board: '', of: null }, // the board that friends may see, or what says which (friends/stays.js), for a test that says so
    outside = { ok: true, asked: [] },
    histories =
      made &&
      makeAllHistories({
        ...{
          desk,
          made,
          kind: asks.kind,
          shown: (e) => shownOn.of?.(e) ?? [shownOn.board],
          agents: (e) => live.state(e).connections,
        },
        asker: {
          db,
          there: (e, conn) => auth.connected(e, conn) !== null,
          told: live.poke,
          ...(trail ? { trail } : {}),
        },
        outside: async (e, conn) => (outside.asked.push(conn), outside.then?.(), outside.ok),
      });
  histories?.begin();
  const access = makeAccess({
    kind: asks.kind,
    desk,
    art: made.get,
    ...(records ? { rowsIn: rows.count } : {}),
  });
  access.own = makeOwnCards({
    ...{ db, desk, words: access.words },
    asks: (e) => ai?.asks?.(e) ?? new Map(),
    state: (e, board) => ai?.state?.(e, board),
    said: (e, card) => talks.said(e, card).length > 0,
  });
  makeLiveAsks({
    db,
    kind: asks.kind,
    desk,
    access,
    art: made.get,
    ai: () => ai,
    sends: () => sends,
    gives: givesOf(made, () => ai),
  });
  const halts = { at: () => 0 };
  let boardGate = makeBoardGate({
    ...{ db, desk, made, halted: halts, without: asks.without, told: live.poke },
    ...(trail ? { trail } : {}),
    shut: (e) => closedTo(desk, made, e),
    still: (e, conn) => auth.connected(e, conn) !== null && !rules.paused(e, conn),
    held: (...a) => !!linked?.after.until(...a),
    slow: trySlow,
    isOwner: auth.isOwner,
    ...{ program: auth.programOf, onWish: (...a) => wishes.placeOf(...a) },
    since: (e, conn) => auth.connections(e).find((c) => c.conn === conn)?.since ?? 0,
    lowered(e, board, conn, all) {
      for (const c of conn ? [conn] : auth.connections(e).map((x) => x.conn))
        for (const x of all ? [used, linked] : [used]) x?.stopFor(e, c);
    },
  });
  const boardPeople = makeBoardPeople({
    db,
    desk,
    sharing: auth.sharing,
    told: live.poke,
    ...(trail ? { trail } : {}),
  });
  desk.lastLook(boardGate.users.atSave);
  desk.allowMore((e) => more.extra(e, 'boards'));
  feedback.allowMore((e) => more.extra(e, 'tickets'));
  const agreed =
    terms || source
      ? makeTerms({
          db,
          trail: trail || { tell() {} },
          isOwner: auth.isOwner,
          page: auth.page,
          details: { source },
          ...terms,
        })
      : null;
  const talks = makeTalks({
    db,
    desk,
    wishes,
    files: talkFiles,
    versionOf: (e, id) => made.get(e, id)?.version,
    shut: (e) => closedTo(desk, made, e),
    readers: () => boardGate.users.readers,
  });
  const visitorWishes = makeVisitorWishes({ db, desk, talks, agent: () => ag.agent, ...(trail ? { trail } : {}) });
  boardGate = withChangeSets(boardGate, {
    ...{ db, desk, made, talks, halted: halts, told: live.poke, isOwner: auth.isOwner, slow: trySlow },
    ...(trail ? { trail } : {}),
    still: (e, conn) => auth.connected(e, conn) !== null && !rules.paused(e, conn),
    held: readLately ?? ((...a) => !!linked?.after.until(...a)),
    keeps: (...a) => keptTests.keeps(...a),
    letsIn: (...a) => undoing.letsIn(...a),
  });
  // agented: Claude Code for the chats on this same desk, with its Story (agent.js), as { agent, story }.
  const tryouts = makeTryouts({ made }),
    working = makeWorking({ desk }),
    jobs = makeJobs({ db }),
    ag =
      agented?.({
        db,
        cordValues,
        access,
        desk,
        made,
        wishes,
        talks,
        talkFiles,
        tryouts,
        working,
        jobs,
        news,
        auth,
        live,
        feedback,
        histories,
      }) ?? {},
    undoing =
      made &&
      makeNewVersions({
        undoing: makeUndoing({ jobs, made, wentBack: ag.story?.wentBack, undone: ag.agent?.undone }),
        ...{ db, made, jobs, story: ag.story, undone: ag.agent?.undone, knows: ag.agent?.used, told: live.poke },
        ...(trail ? { trail } : {}),
        offers: ag.agent?.offers,
        held: (...a) => !!linked?.after.until(...a),
        ...(boardGate ? { boardAsks: boardGate.users.codeWaits } : {}),
        read: wishes?.fresh?.readFor,
        ...(rows ? { copies: rows.copies } : {}),
        tests: () => keptTests,
      });
  keptTests =
    made && makeKeptTests({ db, made, tryouts, undoing, locked: desk.locks.made, ...(trail ? { trail } : {}) });
  const all = {
    adminToken,
    apps: linked,
    asCode: asCode?.({ desk, made }) ?? null,
    boardGate,
    boardPeople,
    agent: ag.agent ?? null,
    standing: ag.standing ?? null,
    story: ag.story ?? null,
    undoing,
    keptTests,
    jobs,
    news,
    ai,
    allowance: allowance?.({ db }) ?? null,
    broken,
    browsers,
    caller: called?.({ db, talks }) ?? null,
    clients,
    components: makeComponents({ db, desk, made, paused: rules.paused }),
    desk,
    farGoogle,
    feedback,
    filed: makeFiled({ db, desk }),
    files: files || boardFiled ? boardFiles : null,
    sent,
    access,
    asks,
    fetchers,
    histories,
    takers,
    flyers: flyers?.({ db, desk, auth, base }) ?? null,
    pings,
    gate,
    gmail: gmail?.({ db, desk, auth, base }) ?? null,
    heldNotes,
    homes,
    items,
    kept,
    keys,
    lamps,
    library: library ? makeLibrary({ db, desk, made, patches: makePatches({ db, desk }), ai }) : null,
    live,
    made,
    more,
    opened,
    outs,
    packs,
    shelf,
    packages: packages ? makePackages({ db, desk, made, items }) : null,
    pages,
    performance: performance?.({ db, desk }) ?? null,
    planUse,
    picked,
    view,
    boardStorage,
    cordValues,
    pieces,
    bar: makeBar({ db, desk, trusts: (e) => trust.list(e).map((x) => x.id) }),
    pinned: makePinned({ db, desk, made, ...(trail ? { trail } : {}) }),
    records: rows,
    rules,
    sends: sends?.({ db, desk }) ?? null,
    site: site?.({ db, desk, made, auth }) ?? null,
    friends: friends?.({ db, desk, made, auth, base, visitorWishes, histories, shownOn }) ?? null,
    sites: sites?.({ db }) ?? null,
    halt,
    sentOnce: makeSentOnce({ db }),
    talkFiles,
    talks,
    tasks,
    terms: agreed,
    thoughts,
    tour: makeTour({ desk, limits: tourLimits, trail }),
    looks: makeLooks({ db, desk, trail }),
    visitorWishes,
    trust,
    tryouts,
    uses: used,
    linked,
    welcome: welcome ? makeWelcome({ db, desk, records: rows, terms: !!agreed?.ready }) : null,
    ours: ours?.({ db, desk, made, auth }) ?? null,
    wishes,
    words,
    working,
    agentSteps:
      desk &&
      makeProcess({
        db,
        desk,
        wishes,
        cardsOf: working?.cardsOf,
        art: made?.get,
        writer: made?.writer,
        tested: tryouts.testedOf,
      }),
    around:
      desk &&
      made &&
      makeAround({
        desk,
        made,
        graphOwner: () => auth.admin.owner,
        isOwner: auth.isOwner,
        appsFor: auth.appsFor,
        aiCalled: sent.called,
      }),
    xray: ai && {
      ...makeXray({ desk, made, ai, clients, isOwner: auth.isOwner }),
      hand: makeXrayHand({ desk, made, talks, trail, isOwner: auth.isOwner }),
    },
    ...(piecesFetch ? { fetchImpl: piecesFetch } : {}),
    ...(trail ? { trail } : {}),
  };
  const allowed = makeAllowed({ trail: NO_TRAIL, ...all, auth }),
    app = createApp(auth, { ...all, allowed });
  app.keepAliveTimeout = 120000; // Node ends an idle connection after 5 s, now and then just as a test uses it again
  await new Promise((r) => app.listen(held, r));
  t.after(() => {
    app.keepAliveTimeout = 1; // a connection that's still in use now, like a live page's, ends with its answer, and the run needn't wait for it
    app.close();
  });
  const jar = new Map();
  const call = async (p, { method = 'GET', body, form, raw, headers = {} } = {}) => {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload = raw;
    if (form) {
      payload = new URLSearchParams(form).toString();
      h['content-type'] = 'application/x-www-form-urlencoded';
    } else if (body) {
      payload = JSON.stringify(body);
      h['content-type'] = 'application/json';
    }
    const r = await fetch(base + p, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i),
        v = kv.slice(i + 1);
      if (/Max-Age=0/.test(c) || !v) jar.delete(k);
      else jar.set(k, v);
    }
    return r;
  };
  /** A step from the pages that asks for a check of its own first: what comes once a Google sign-in for it went through. */
  const confirmed = async (p, form) => {
    const held = await call(p, { method: 'POST', form }),
      id = (await held.text()).match(/\/confirm\/([\w-]{24})/)?.[1];
    if (!id) return held;
    await call(`/login?check=invite&of=${id}&rd=/confirm/${id}`);
    return call(`/confirm/${id}`, { method: 'POST', form: {} });
  };
  return {
    ...ag,
    ai,
    boardGate,
    boardPeople,
    linked,
    talks,
    working,
    jobs,
    undoing,
    keptTests,
    tryouts,
    news,
    wishes,
    base,
    call,
    confirmed,
    key,
    jar,
    db,
    desk,
    made,
    broken,
    keys,
    gate,
    app,
    auth,
    rules,
    live,
    outs,
    more,
    access,
    asks,
    fetchers,
    ...{ histories, shownOn, outside },
    takers,
    trust,
    allowed,
    sites: all.sites,
    uses: used,
  };
}

/** An older save of a custom card, as card-saves.js keeps it. x: { email, card, made, n, at, state }. */
export function oldSave(db, { email, card, made, n = 1, at = Date.now() - 60_000, state = { a: 1 } }) {
  const doc = gzipSync(JSON.stringify(state));
  db.prepare(
    'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  ).run(email, card, n, at, at, 'you', made, 1, `h${n} ${at}`, doc.length, doc);
}

export const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};
export const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

/** Claude's whole connection: register, authorize (signing in on the way), Allow, code for tokens. */
export async function connect(call, resource = GRAPH) {
  const reg = await (
    await call('/oauth/register', { method: 'POST', body: { redirect_uris: [CB], client_name: 'Claude' } })
  ).json();
  const { verifier, challenge } = pkce();
  const q = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CB,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st',
    resource,
  });
  let r = await call('/oauth/authorize?' + q);
  for (let i = 0; i < 3 && r.status === 302; i++)
    r = await call(
      new URL(r.headers.get('location'), 'http://x').pathname + new URL(r.headers.get('location'), 'http://x').search,
    );
  const page = await r.text();
  assert.equal(r.status, 200, page);
  const ok = page.match(/name="ok" value="([^"]+)"/)[1];
  r = await call('/oauth/authorize', { method: 'POST', form: { ...Object.fromEntries(q), ok, allow: '1' } });
  const back = new URL(r.headers.get('location'));
  assert.equal(back.origin + back.pathname, CB);
  const tok = await (
    await call('/oauth/token', {
      method: 'POST',
      form: {
        grant_type: 'authorization_code',
        code: back.searchParams.get('code'),
        client_id: reg.client_id,
        redirect_uri: CB,
        code_verifier: verifier,
        resource,
      },
    })
  ).json();
  return { reg, tok, page };
}

const sha = (b) => crypto.createHash('sha256').update(b).digest(),
  b64 = (b) => Buffer.from(b).toString('base64url');
/** An authenticator with one passkey: what the browser would hand over. */
export function device(origin, kind = 'ec') {
  const pair =
    kind === 'ec'
      ? crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      : kind === 'ed'
        ? crypto.generateKeyPairSync('ed25519')
        : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const alg = { ec: -7, ed: -8, rsa: -257 }[kind],
    id = crypto.randomBytes(20),
    host = new URL(origin).hostname;
  const data = (flags, count, more = Buffer.alloc(0), at = host) => {
    const n = Buffer.alloc(4);
    n.writeUInt32BE(count);
    return Buffer.concat([sha(at), Buffer.from([flags]), n, more]);
  };
  const client = (type, o, from) => JSON.stringify({ type, challenge: o.challenge, origin: from, crossOrigin: false });
  return {
    id: b64(id),
    count: 0,
    make(o, { flags = 0x45, extra = '', from = origin, cose = written(pair.publicKey, alg) } = {}) {
      const long = Buffer.alloc(2);
      long.writeUInt16BE(id.length);
      return {
        id: b64(id),
        client: b64(client('webauthn.create', o, from)),
        data: b64(data(flags, 0, Buffer.concat([Buffer.alloc(16), long, id, cose, Buffer.from(extra, 'latin1')]))),
        key: b64(pair.publicKey.export({ format: 'der', type: 'spki' })),
        alg,
        ways: ['internal'],
        device: 'Mac',
      };
    },
    sign(o, { flags = 5, from = origin, at = host, count = this.count, extra = '' } = {}) {
      const c = client('webauthn.get', o, from),
        d = data(flags, count, Buffer.from(extra), at);
      return {
        id: b64(id),
        client: b64(c),
        data: b64(d),
        sig: b64(crypto.sign(alg === -8 ? null : 'sha256', Buffer.concat([d, sha(c)]), pair.privateKey)),
      };
    },
  };
}
