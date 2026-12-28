// What Hetu keeps apart about connected apps: the sign-ins, the table of what goes through, the gate, the sessions and the list of changes. Live it runs in a
// process and a container of its own (app-apart-server.js), which shares only a socket with the desk's service, so that whoever got into that service
// still couldn't take a sign-in along. They could use one through the gate, though: that Fran pressed yes is that service's word.
//
// - Each request names a step (steps) and what it needs. The answer says how it went, what to write in the trail, and which sessions are on (`now`).
// - A step that lets something in has to be in the trail before it's done, and the trail is the other service's. So it's first answered with what
//   would be written (wants), and done when the same step comes again with that as `ok`.
// - Nothing here answers with a sign-in, a key or where one could be read.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import dns from 'node:dns';
import { linesOf, makeChanges } from './app-changes.js';
import { CHECKED } from './app-checked.js';
import { doesOf, inputOf, makeGate, readInput } from './app-gate.js';
import { appRisks } from './app-risks.js';
import { heldBy } from '../../desk/agents/level-kinds.js';
import { makeAppLinks } from './app-links.js';
import { makeAppMcp } from './app-mcp.js';
import { AppTrouble, makeAppNet } from './app-net.js';
import { makeAppPages } from './app-pages.js';
import { makeSessions } from './app-sessions.js';
import { makeAppSignIn } from './app-signin.js';
import { makeAppStore } from './app-store.js';
import { toldOf } from './app-words.js';

const ID = /^a-[0-9a-f]{16}$/,
  RUN = 60_000,
  LATE = 10 * 60_000; // how long a change may still arrive that the app hadn't finished when it answered, or whose answer was lost
/** Stands for what would be written, but for the app's id, which is new each time one is added. */
const oneOf = (what) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify({ ...what, app: what.do === 'app-added' ? '' : what.app }))
    .digest('hex');
class Wants extends Error {
  constructor(what, kind) {
    super('wants');
    Object.assign(this, { what, kind });
  }
}

/** db: its own. secret: 32 bytes. home, site: this Hetu's host and the domain of its apps. dial, lookup: only tests give these. */
export function makeAppsApart({
  db,
  secret,
  base,
  home = '',
  site = '',
  now = Date.now,
  lookup = dns.lookup,
  dial = null,
  limits = {},
}) {
  const during = new AsyncLocalStorage(), // the step that's under way: { ok, agents, stopped, lines, told }
    run = crypto.randomBytes(8).toString('hex');
  let count = 0;
  const trail = {
    act(what, kind) {
      const s = during.getStore();
      if (s.ok !== oneOf(what)) throw new Wants(what, kind);
    },
    tell: (what, kind) => void during.getStore()?.lines.push([what, kind]),
  };
  const store = makeAppStore({ db, secret }),
    net = makeAppNet({ home, site, lookup, dial, limits: limits.net }),
    sessions = makeSessions({ db, now }),
    changes = makeChanges({ db, seal: store.seal, open: store.open, now }),
    signin = makeAppSignIn({
      net,
      base,
      clients: store.clients,
      kept: { read: store.held, write: store.hold, over: store.over },
      now,
    }),
    mcp = makeAppMcp({ net, headers: (...a) => links.headers(...a) }),
    turns = new Map(), // an app's address → the change that's last in its line
    late = new Map(), // an app's address → until when a page there may still change behind Hetu's back
    under = new Set(), // the uses that are under way: { conn, app, stop }
    links = makeAppLinks({
      store,
      net,
      mcp,
      signin,
      sessions,
      changes,
      agents: () => during.getStore()?.agents ?? [],
      stopped: () => during.getStore()?.stopped ?? 0,
      stop: (app, conn = '') => stopAll((u) => u.app === app && (!conn || u.conn === conn)),
      told: () => {
        const s = during.getStore();
        if (s) s.told = true;
      },
      pages: () => pages,
      trail,
      now,
    }),
    gate = makeGate({
      call: (app, name, input, how) =>
        mcp.use(app, name, input, { ...how, gives: CHECKED[app.kind]?.tools[name]?.gives }),
    }),
    pages = makeAppPages({ db, store, ask: readFor, trail, now }),
    /** Whether anyone may have written what's read there. */
    strangers = (r) => r.kind === 'custom' || CHECKED[r.kind].strangers === true;
  const who = (email) => String(email).toLowerCase();
  const stopAll = (test) => {
    for (const u of under) if (test(u)) u.stop.abort();
  };

  /** The apps and tools this agent may use now. asks: 'never', 'session' or 'each'. Not whether a session, YOLO mode or the app's own setting stands in for a yes: an agent isn't told. */
  function list(e, conn) {
    return store
      .apps(e)
      .filter((r) => r.state === 'on' && store.lets(r.id).includes(conn))
      .flatMap((r) => {
        const changer = store.changers(r.id).includes(conn) && !r.reads;
        return store
          .tools(r.id)
          .filter((t) => t.state === 'on')
          .map((t) => ({ t, does: doesOf(r.kind, t.shape) }))
          .filter(({ does }) => does === 'looks' || changer)
          .map(({ t, does }) => ({
            tool: `${r.id}/${t.tool}`,
            app: r.name,
            does: does === 'looks' ? 'looks' : 'changes',
            risks: appRisks(r.kind, t.shape),
            asks:
              does === 'weighs' ? 'each' : does === 'looks' && (r.kind !== 'custom' || t.free) ? 'never' : 'session',
            ...(CHECKED[r.kind]?.tools[t.tool]?.says ? { asks_each: CHECKED[r.kind].tools[t.tool].says } : {}),
            from_tool: toldOf(r.kind, t.shape),
          }));
      });
  }
  /** The app and tool a use is for, as they stand: { r, t } or null. */
  function spot(e, conn, tool) {
    const [id, ...rest] = String(tool ?? '').split('/'),
      r = store.app(id);
    if (!r || r.email !== e || r.state !== 'on' || !store.lets(r.id).includes(conn)) return null;
    const t = store.tools(r.id).find((x) => x.tool === rest.join('/') && x.state === 'on');
    return t ? { r, t } : null;
  }
  const NOT = 'That isn’t a tool you may use. app_tools lists those that are.';

  /** What stands there before a change, when the app gives it: { text, whole }. It never holds the change up. */
  async function wasThere(r, name, input, signal) {
    const how = CHECKED[r.kind].tools[name].was,
      on = store.tools(r.id).find((x) => x.tool === how.tool && x.state === 'on'),
      g =
        on &&
        gate.pass({
          app: r,
          tool: on.shape,
          on: { stamp: on.stamp, free: false },
          input: how.of(input),
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        }),
      said = g?.go ? await g.go().catch(() => null) : null;
    return { text: said?.text || '', whole: !!said && !said.failed && !said.cut };
  }

  /** Changes in one app go one at a time, for all agents: each is judged by what's there, so none may come between the reading and the change. Answers what ends the turn. */
  async function turn(url, signal) {
    const before = turns.get(url) ?? Promise.resolve();
    let done;
    const mine = new Promise((r) => {
        done = r;
      }),
      all = before.then(() => mine);
    turns.set(url, all);
    all.then(() => turns.get(url) === all && turns.delete(url));
    await Promise.race([
      before,
      new Promise((r) => {
        if (signal.aborted) r();
        signal.addEventListener('abort', r, { once: true });
      }),
    ]);
    return done;
  }

  /**
   * One use of a tool, through the gate. yes: the hash of what Fran said yes to; session: that yes is for a session. wary: the agent read something lately. stopped: when Fran last stopped everything.
   * leads: what its owner lets it lead to, by kind (desk/agents/level-kinds.js): that can refuse a use or ask about it, whatever else lets it through.
   * Answers { no }, { held }: the kind that stopped it, { ask }, { did } or { failed, said, lost }.
   */
  async function use(
    { email, conn, tool, input, yes = '', session = false, wary = false, stopped = 0, leads = {} },
    signal,
  ) {
    const e = who(email),
      at = spot(e, conn, tool);
    if (!at) return { no: NOT };
    const u = { conn, app: at.r.id, stop: new AbortController() },
      all = AbortSignal.any([u.stop.signal, signal, AbortSignal.timeout(RUN)]);
    under.add(u);
    let id = '',
      does = 'looks',
      over = null;
    try {
      if (doesOf(at.r.kind, at.t.shape) !== 'looks') over = await turn(at.r.url, all);
      if (all.aborted) return { failed: 'It was stopped, and nothing was sent.' };
      const t = await links.toolNow(at.r, at.t.tool),
        changer = () => store.changers(at.r.id).includes(conn);
      // Read before the gate, which judges some changes by it. Only for one that could go through.
      const reads =
          at.r.kind !== 'custom' &&
          t?.state === 'on' &&
          CHECKED[at.r.kind].tools[t.tool]?.was &&
          changer() &&
          !at.r.reads &&
          !readInput(at.r.kind, t.shape, input).no,
        was = reads ? await wasThere(at.r, t.tool, input, all) : { text: '', whole: false },
        it = spot(e, conn, tool);
      if (all.aborted) return { failed: 'It was stopped.' };
      if (!it || t?.state !== 'on' || it.t.stamp !== t.stamp)
        return {
          no: 'That tool changed or was switched off, so nothing was sent. Fran can look at it in Settings, under Connected apps.',
        };
      const { r } = it,
        ahead = r.skips > stopped,
        its = { email: e, conn, app: r.id, tool: t.tool };
      const g = gate.pass({
        app: { ...r, reads: !!r.reads },
        tool: t.shape,
        on: { stamp: t.stamp, free: t.free },
        input,
        yes: String(yes),
        changer: changer(),
        was: was.whole && !(late.get(r.url) > now()) ? was.text : '',
        wary,
        holds: (alters) =>
          sessions.holds({
            ...its,
            stamp: t.stamp,
            counts: alters || (ahead && r.kind === 'custom'),
            skips: ahead,
          }),
        signal: all,
      });
      if (g.no) return { no: g.no };
      const risks = appRisks(r.kind, t.shape, g.does),
        led = heldBy(leads, risks),
        hash = g.hash ?? inputOf(r.id, t.stamp, g.send);
      if (led.is === 'no') return { held: led.kind };
      if (g.ask || (led.is === 'ask' && yes !== hash)) {
        if (yes) return { no: 'It changed while Fran was asked, so nothing was sent.' };
        return {
          ask: {
            hash,
            does: g.does,
            risks,
            app: r.name,
            name: t.tool,
            host: new URL(r.url).hostname,
            input: linesOf(g.ask ?? g.send),
            session: g.does !== 'weighs' && !led.is, // that would be a yes for more than this one use
            whole: r.kind !== 'custom', // a session is for all it may change there, not for this tool alone
          },
        };
      }
      does = g.does;
      const alters = does !== 'looks',
        counts = alters || (ahead && r.kind === 'custom'); // there "it only looks" is the app's word, and a search can carry anything out
      if (alters && g.by !== 'once' && sessions.fast(conn))
        return { no: 'That’s too many changes at once. Wait a minute, and look whether they’re what Fran wants.' };
      if (session && g.by === 'once' && does !== 'weighs')
        sessions.open({
          ...its,
          name: r.name,
          tool: r.kind === 'custom' ? t.tool : '',
          stamps: new Map(
            store
              .tools(r.id)
              .filter((x) =>
                r.kind === 'custom' ? x.tool === t.tool : x.state === 'on' && doesOf(r.kind, x.shape) === 'changes',
              )
              .map((x) => [x.tool, x.stamp]),
          ),
        });
      sessions.used({ ...its, changes: alters, counts });
      if (alters) id = changes.add({ ...its, name: r.name, by: g.by, input: g.send, was: was.text });
      const did = await g.go();
      // It may say that it does it later: until then a page can't be trusted to be as it's read.
      if (reads && /async_task/.test(did.text)) late.set(r.url, now() + LATE);
      if (strangers(r)) sessions.strange(conn, r.id);
      store.used(r.id, now(), conn);
      if (id) changes.ended(id, did.failed ? 'failed' : 'done');
      return { did, by: g.by, does };
    } catch (err) {
      const lost = does !== 'looks' && !!id && err.lost === true;
      if (lost) late.set(at.r.url, now() + LATE);
      if (id) changes.ended(id, lost ? 'unknown' : 'failed');
      if (!(err instanceof AppTrouble)) console.error('connected app:', err.name);
      if (err.said && strangers(at.r)) sessions.strange(conn, at.r.id);
      return {
        failed: err instanceof AppTrouble ? err.message : 'It couldn’t be used.',
        ...(err.said ? { said: err.said } : {}),
        ...(lost ? { lost: true } : {}),
        does,
      };
    } finally {
      over?.();
      under.delete(u);
    }
  }

  /** An app from before this process was its own (apps.js moves them once): the row, its sign-in, its tools and who may use it. */
  function move({ row, held, tools, lets }) {
    if (!ID.test(row?.id) || store.app(row.id)) return { status: 200 };
    store.add(row, held, row.at);
    store.used(row.id, row.used);
    if (row.state === 'over') store.over(row.id);
    for (const t of tools) store.tool(row.id, t.tool, t.stamp, t.shape, t.state, t.free);
    for (const conn of lets) store.let(row.id, conn, row.at);
    return { status: 200 };
  }

  /** One reading of Fran's own, for a card (app-pages.js): through the gate, so that it can only look, and only with the fields of the table. */
  async function readFor(r, name, input) {
    const u = { conn: '', app: r.id, stop: new AbortController() }; // no agent's, so only disconnecting the app ends it
    under.add(u);
    try {
      return await readIn(r, name, input, AbortSignal.any([u.stop.signal, AbortSignal.timeout(RUN / 2)]));
    } finally {
      under.delete(u);
    }
  }
  async function readIn(r, name, input, signal) {
    const t = await links.toolNow(r, name),
      g =
        t &&
        gate.pass({
          app: { ...r, reads: true },
          tool: t.shape,
          on: { stamp: t.stamp, free: false },
          input,
          signal,
          most: 400_000,
        });
    if (!g?.go) throw new AppTrouble(`${r.name} doesn’t offer that to Hetu any more.`);
    return g.go();
  }

  const steps = {
    // What cards show of an app. Fran's own steps: the desk's service has no tool of an agent's that leads here.
    'page-shown': (a) => pages.shown(who(a.email), a.card),
    'page-look': (a) => pages.look(who(a.email), a.card, a.now === true),
    'page-find': (a) => pages.find(who(a.email), a.app, a.words),
    'page-choose': (a) => pages.choose(who(a.email), a.card, a.app, a.what),
    'page-copy': (a) => (pages.copy(who(a.email), a.from, a.card), { status: 200 }),
    'page-drop': (a) => (pages.drop(who(a.email), a.cards), { status: 200 }),
    'page-cards': (a) => ({ status: 200, cards: pages.cards(who(a.email)) }),
    state: (a) => links.state(a.email),
    begin: (a) => links.begin(a.email, a.session, a.b),
    began: (a) => ({ status: 200, began: signin.began(who(a.email), a.session, new URLSearchParams(a.params)) }),
    finish: async (a) => ({
      status: 200,
      problem: await links.finish(a.email, a.session, new URLSearchParams(a.params)),
    }),
    add: (a) => links.add(a.email, { ...a.b, id: ID.test(a.id) ? a.id : '' }),
    look: (a) => links.again(a.email, a.id),
    tool: (a) => links.setTool(a.email, a.id, a.name, a.b),
    tools: (a) => links.setTools(a.email, a.id, a.b),
    skips: (a) => links.setSkips(a.email, a.id, a.on === true, a.said, a.at),
    let: (a) => links.letIn(a.email, a.id, a.conn, a.on === true, a.said),
    change: (a) => links.letChange(a.email, a.id, a.conn, a.on === true, a.said),
    disconnect: (a) => links.disconnect(a.email, a.id),
    forget: async (a) => {
      sessions.setYolo(who(a.email), false);
      await links.forget(a.email);
      return { status: 200 };
    },
    tidy: async () => {
      changes.tidy();
      await links.tidy();
      return { status: 200 };
    },
    list: (a) => ({ status: 200, tools: list(who(a.email), a.conn) }),
    use: async (a, signal) => ({ status: 200, ...(await use(a, signal)) }),
    /** What holds now, for the list of what's allowed. The sessions, YOLO mode and the apps that don't ask go with every answer. */
    allowed: (a) => ({ status: 200, lets: links.letNow(a.email) }),
    /** That connection reads a web page (page-reads.js): it holds back in every app, as after an app where strangers may write. */
    strange: (a) => {
      sessions.strange(a.conn, '');
      return { status: 200 };
    },
    /** That connection is paused, stopped or gone. */
    stop: (a) => {
      stopAll((u) => u.conn === a.conn);
      sessions.end((s) => s.conn === a.conn);
      return { status: 200 };
    },
    end: (a) => {
      const e = who(a.email);
      sessions.end((s) => s.email === e && s.conn === a.conn && s.app === a.app && s.tool === (a.tool ?? ''));
      trail.tell({ do: 'app-session-ended', who: e, app: a.app, to: a.conn }, 'grant');
      return { status: 200 };
    },
    /** Every session of a person, and YOLO mode: signed out everywhere, or everything stopped. Then every app asks again too, but not when only Developer mode went off (skips: false). */
    over: (a) => {
      sessions.end((s) => s.email === who(a.email));
      sessions.setYolo(who(a.email), false);
      if (a.skips !== false)
        for (const r of store.apps(who(a.email)))
          if (r.skips && r.skips <= a.stopped) links.setSkips(a.email, r.id, false);
      return { status: 200 };
    },
    yolo: (a) => {
      const e = who(a.email);
      if (a.on === true) trail.act({ do: 'app-yolo', who: e, on: true, ...a.said }, 'grant');
      else trail.tell({ do: 'app-yolo', who: e, on: false }, 'grant');
      sessions.setYolo(
        e,
        a.on === true,
        store.apps(e).map((r) => r.id),
      );
      return { status: 200 };
    },
    changes: (a) => ({ status: 200, changes: changes.list(who(a.email), a.conn) }),
    /** The desk's service began again. */
    boot: () => {
      sessions.clear();
      return { status: 200 };
    },
    move,
  };

  /** One step. Answers { answer, lines, told, now } or { wants, kind, ok }. */
  function take(step, args = {}, signal = new AbortController().signal) {
    if (!Object.hasOwn(steps, step)) return Promise.resolve({ answer: { status: 404, error: 'Not found' } });
    const its = {
      ok: args.ok ?? '',
      agents: Array.isArray(args.agents) ? args.agents : [],
      stopped: Number(args.stopped) || 0,
      lines: [],
      told: false,
    };
    return during.run(its, async () => {
      try {
        const answer = await steps[step](args, signal);
        return {
          answer,
          lines: its.lines,
          told: its.told,
          now: { run, n: ++count, ...sessions.state(), skips: links.skipping() },
        };
      } catch (err) {
        if (err instanceof Wants) return { wants: err.what, kind: err.kind, ok: oneOf(err.what) };
        throw err;
      }
    });
  }
  return { take, tidy: changes.tidy };
}
