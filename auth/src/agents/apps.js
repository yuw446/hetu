// Connected apps, as the desk's service sees them: it asks Fran, writes the trail and passes each step on to the process that holds the sign-ins
// (app-apart.js), which decides what goes through. app-tools.js is the agents' side, and app-after.js what holds an agent back once it read something.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { makeAppAfter } from './app-after.js';
import { makeAppsApart } from './app-apart.js';
import { inHere, overSocket } from './app-far.js';
import { AppTrouble } from './app-net.js';
import { makeAppCards } from './app-cards.js';
import { cardOf } from './app-signin.js';
import { makeAppStore } from './app-store.js';
import { makeAppTools } from './app-tools.js';

/**
 * socket: where that process listens. Without one it all runs in here, on this same database: a copy of Hetu for trying, and tests.
 * may(email): whether they're an owner who may sign in. agents(email): the connected AIs. secret, home, site, dial, lookup: as in app-apart.js.
 */
export function makeApps({
  db,
  desk,
  secret,
  base,
  socket = '',
  home = '',
  site = '',
  may,
  agents,
  paused,
  leads,
  told = () => {},
  trail = NO_TRAIL,
  now = Date.now,
  lookup,
  dial,
  limits = {},
}) {
  const far = socket
      ? overSocket(socket)
      : inHere(makeAppsApart({ db, secret, base, home, site, now, lookup, dial, limits })),
    after = makeAppAfter({ db, desk, now }),
    who = (email) => String(email).toLowerCase(),
    NOBODY = { status: 404, error: 'Connected apps are for whoever this Hetu belongs to.' };
  // When everything was last stopped, or signed out of, for each person. It's kept here and goes with every step, so that an app's setting to go ahead from
  // before then doesn't count, even if that process was away just then and never heard of it.
  db.exec('CREATE TABLE IF NOT EXISTS desk_app_stops (email TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const stops = {
    get: db.prepare('SELECT at FROM desk_app_stops WHERE email = ?'),
    put: db.prepare(
      'INSERT INTO desk_app_stops (email, at) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET at = max(at, excluded.at)',
    ),
  };
  const stoppedAt = (email) => stops.get.get(who(email))?.at ?? 0;
  let is = { run: '', n: 0, sessions: [], yolo: [], skips: [] };

  /** One step there. What it lets in is written down before it's done; if that can't be, it isn't. */
  async function ask(step, args, signal = null) {
    const send = (more) =>
      far(step, { ...args, ...(args.email ? { stopped: stoppedAt(args.email) } : {}), ...more }, signal);
    let r = await send();
    if (r.wants) {
      try {
        trail.act(r.wants, r.kind);
      } catch (err) {
        if (err.unwritten) return { status: 503, error: err.message };
        throw err;
      }
      r = await send({ ok: r.ok });
      if (r.wants) return { status: 409, error: 'That changed just now. Look at it again.' };
    }
    for (const [what, kind] of r.lines ?? []) trail.tell(what, kind);
    if (r.now && (r.now.run !== is.run || r.now.n > is.n)) {
      const all = () => [is.sessions, is.yolo, is.skips ?? []],
        was = JSON.stringify(all());
      is = r.now;
      if (was !== JSON.stringify(all())) for (const e of [...all(), ...JSON.parse(was)].flat()) told(e.email);
    }
    if (r.told && args.email) told(who(args.email));
    return r.answer;
  }
  /** One of Fran's own steps, in words when it can't be done. */
  const mine = async (step, email, more = {}) => {
    if (!may(who(email))) return NOBODY;
    try {
      return await ask(step, { email: who(email), agents: agents(who(email)), ...more });
    } catch (err) {
      if (err instanceof AppTrouble) return { status: 503, error: err.message };
      throw err;
    }
  };
  /** One nobody waits for. */
  const send = (step, args) =>
    ask(step, args).catch((err) =>
      console.error('connected apps:', step, err instanceof AppTrouble ? 'away' : err.name),
    );
  const sessionOf = (id) => crypto.createHash('sha256').update(String(id)).digest('hex');

  /** Before the sign-ins had a process of their own they were in this service's database (release 69). They move there once, and are deleted here as each arrives. */
  async function moveOver() {
    // Without that process they're where they belong: moving them would delete them.
    if (!socket || !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'desk_apps'").get()) return;
    const old = makeAppStore({ db, secret });
    db.exec('PRAGMA secure_delete = ON');
    for (const { box, ...row } of db.prepare('SELECT * FROM desk_apps').all()) {
      const held = box ? old.held(row.id) : null,
        r = await far('move', { row, held, tools: old.tools(row.id), lets: old.lets(row.id) });
      if (r.answer?.status === 200) old.drop(row.id);
    }
    db.exec('DELETE FROM desk_app_clients');
  }
  /** Tells that process that Hetu began, so that no yes from before holds, and moves what's still here. It may start a moment later than this one. */
  async function start(wait = 1000) {
    try {
      await ask('boot', {});
      await moveOver();
    } catch (err) {
      if (!(err instanceof AppTrouble)) return console.error('connected apps:', err.name);
      setTimeout(() => start(Math.min(wait * 2, 60_000)), wait).unref();
    }
  }

  const tools = makeAppTools({
    use: (args, signal) => ask('use', args, signal),
    list: (email, conn) => ask('list', { email, conn }),
    there: (email, conn) => agents(email).some((a) => a.conn === conn),
    after,
    paused,
    leads,
    told,
    trail,
    now,
    limits: limits.tools,
  });
  const ends = (x) => x.until > now(),
    cards = makeAppCards({ desk, pages: (step, email, more) => mine(step, email, more) });
  return {
    ...tools,
    after,
    cards,
    card: () => cardOf(base),
    start,
    state: (email) => mine('state', email),
    begin: (email, session, b) => mine('begin', email, { session: sessionOf(session), b }),
    /** Whether this browser has a sign-in under way with this state. */
    began: async (email, session, params) =>
      (await mine('began', email, { session: sessionOf(session), params: params.toString() })).began === true,
    /** Back from the app's page: '' when it's connected, or what went wrong. */
    async finish(email, session, params) {
      const r = await mine('finish', email ?? '', { session: sessionOf(session), params: params.toString() });
      return r.error ?? r.problem;
    },
    add: (email, b) => mine('add', email, { b, id: `a-${crypto.randomBytes(8).toString('hex')}` }),
    again: (email, id) => mine('look', email, { id }),
    setTool: (email, id, name, b) => mine('tool', email, { id, name, b }),
    setTools: (email, id, b) => mine('tools', email, { id, b }),
    /** Whether the agents of an app go ahead there without asking. said: more for the trail. */
    setSkips: (email, id, on, said = {}) =>
      mine('skips', email, { id, on, said, at: Math.max(now(), stoppedAt(email) + 1) }), // from when it was asked, so that a stop meanwhile ends it
    async letIn(email, id, conn, on, said) {
      if (!on) tools.stopApp(id, conn);
      return mine('let', email, { id, conn, on, said });
    },
    async letChange(email, id, conn, on, said) {
      if (!on) tools.stopApp(id, conn);
      return mine('change', email, { id, conn, on, said });
    },
    async disconnect(email, id) {
      tools.stopApp(id);
      return mine('disconnect', email, { id });
    },
    changes: (email, conn) => mine('changes', email, { conn }),
    end: (email, { conn, app, tool }) => mine('end', email, { conn, app, tool }),
    /** YOLO mode, on or off. said: more for the trail. */
    yolo: (email, on, said = {}) => mine('yolo', email, { on, said }),
    /** What the desk shows of it: the sessions that are on, and until when YOLO mode is. */
    sessions: (email) => is.sessions.filter((s) => s.email === who(email) && ends(s)).map(({ email: _, ...s }) => s),
    skips: (email) =>
      (is.skips ?? []).filter((s) => s.email === who(email) && s.at > stoppedAt(email)).map(({ email: _, ...s }) => s),
    yoloUntil: (email) => is.yolo.find((y) => y.email === who(email) && ends(y))?.until ?? 0,
    /** All that Fran allowed here and that counts now, for the list of it (allowed.js). It throws when that can't be read, so that the list says so. */
    async allowed(email) {
      const e = who(email);
      if (!may(e)) return { lets: [], sessions: [], skips: [], yolo: 0 };
      const { lets } = await ask('allowed', { email: e }, AbortSignal.timeout(5000));
      return { lets, sessions: this.sessions(e), skips: this.skips(e), yolo: this.yoloUntil(e) };
    },
    /** That connection is about to get the words of a web page. Answers whether both sides know: when the other process can't be told, it may not have them. */
    async outside(email, conn) {
      try {
        const r = await ask('strange', { conn }, AbortSignal.timeout(5000));
        if (r.status !== 200) return false;
      } catch (err) {
        if (err instanceof AppTrouble) return false;
        throw err;
      }
      after.read(email, conn);
      return true;
    },
    /** That connection was paused, or everything was stopped. */
    stopFor(email, conn) {
      tools.stopFor(email, conn);
      send('stop', { email: who(email), conn });
    },
    /** Signed out everywhere, everything stopped, or, with skips: false, developer mode went off. */
    allOver(email, { skips = true } = {}) {
      if (skips) stops.put.run(who(email), now());
      send('over', { email: who(email), skips });
      told(who(email));
    },
    /** Someone was cut off. */
    forget: (email) => void send('forget', { email: who(email) }),
    tidy: () => void send('tidy', {}),
  };
}
