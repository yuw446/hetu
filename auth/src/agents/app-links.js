// Connected apps: MCP servers on the internet, such as Notion or one of Fran's own, that Fran signs in to once in Settings and lets chosen agents
// use (app-tools.js). Here is what Fran does with them: add, let in, let an agent change things too, switch tools on, disconnect. It runs in the process
// that holds the sign-ins (app-apart.js), and the desk's service asks for each step and writes it down first (apps.js).
//
// - The owner alone, on the desk page alone. No tool of the MCP adds an app, switches anything on or sees a sign-in.
// - A new app has every tool off and is open to no agent. Adding one and letting an agent in ask for a fresh check (routes/api/apps.js).
// - A key goes into one of three headers (HEADERS), so it can't be made to stand for something else.
// - Disconnecting deletes the sign-in here first, and then asks the app to end it. IDLE days without use do the same.
import crypto from 'node:crypto';
import { NO_TRAIL } from '../system/trail.js';
import { CHECKED } from './app-checked.js';
import { barred, doesOf, stampOf, wordless } from './app-gate.js';
import { AppTrouble, clean, shown } from './app-net.js';
import { appRisks } from './app-risks.js';
import { toldOf } from './app-words.js';

export const MOST_APPS = 10,
  IDLE = 30 * 24 * 3600_000,
  FRESH = 5 * 60_000;
export const HEADERS = {
  bearer: (key) => ({ authorization: `Bearer ${key}` }),
  'x-api-key': (key) => ({ 'x-api-key': key }),
  'api-key': (key) => ({ 'api-key': key }),
};
const CONN = /^c-[0-9a-f]{16}$/,
  KEY = /^[\x21-\x7e]{8,4096}$/;

/**
 * store, net, mcp, signin, sessions, changes: the parts beside this file. agents(email): the AIs that are connected, [{ conn, name }].
 * stopped(): when Fran last stopped everything; an app set to go ahead before then doesn't. pages(): what cards show of the apps (app-pages.js).
 * stop(id, conn): what's under way with an app, or with one agent of it, ends.
 */
export function makeAppLinks({
  store,
  net,
  mcp,
  signin,
  sessions,
  changes,
  agents,
  stop = () => {},
  stopped = () => 0,
  told = () => {},
  pages = () => null,
  trail = NO_TRAIL,
  now = Date.now,
}) {
  const who = (email) => String(email).toLowerCase(),
    no = (status, error) => ({ status, error });
  const mine = (email, id) => {
    const r = store.app(String(id));
    return r && r.email === who(email) ? r : null;
  };
  const GONE = no(404, 'That app isn’t connected any more.');
  const allowed = (what) => {
    try {
      trail.act(what, 'grant');
      return null;
    } catch (err) {
      if (err.unwritten) return no(503, err.message);
      throw err;
    }
  };
  /** An answer in words, when it was the app or the way to it that failed. */
  const tried = async (go) => {
    try {
      return await go();
    } catch (err) {
      if (err instanceof AppTrouble) return no(409, err.message);
      throw err;
    }
  };

  /** Ask an app which tools it has, and keep them. One that changed since Fran switched it on goes off. Answers the app's own descriptions, by name. */
  async function look(r) {
    const { tools, left } = await mcp.list(r),
      had = new Map(store.tools(r.id).map((t) => [t.tool, t]));
    if (!store.app(r.id)) throw new AppTrouble('That app was disconnected.');
    for (const t of tools) {
      const stamp = stampOf(t, r.kind),
        was = had.get(t.name),
        same = was?.stamp === stamp && !barred(r.kind, t);
      had.delete(t.name);
      if (was && !same) sessions.without(r.id, t.name);
      store.tool(
        r.id,
        t.name,
        stamp,
        t,
        same ? was.state : was && was.state !== 'off' ? 'changed' : 'off',
        same && was.free,
      );
    }
    for (const name of had.keys()) store.untool(r.id, name);
    store.looked(r.id, now(), left);
    return new Map(tools.map((t) => [t.name, t]));
  }
  const looks = new Map();
  /** A tool as its app describes it, looked up again when that was a while ago. */
  async function toolNow(r, name) {
    if (store.app(r.id).looked + FRESH <= now()) {
      if (!looks.has(r.id))
        looks.set(
          r.id,
          look(r).finally(() => looks.delete(r.id)),
        );
      await looks.get(r.id);
    }
    return store.tools(r.id).find((t) => t.tool === name) ?? null;
  }

  // ---------- what the window shows ----------
  function saysOf(kind, shape) {
    const { about, inputs } = toldOf(kind, shape);
    return shown(
      [about, Object.keys(inputs).length ? JSON.stringify(inputs, null, 2) : ''].filter(Boolean).join('\n\n'),
    );
  }
  /** Whether Fran may let it through without a question: it only looks, and nothing can be written into it. */
  const canGoFree = (r, t) => r.kind === 'custom' && doesOf(r.kind, t.shape) === 'looks' && wordless(t.shape);
  function shownTool(r, t) {
    const why = barred(r.kind, t.shape);
    return {
      name: t.tool,
      stamp: t.stamp.slice(0, 16),
      about: clean(t.shape.description, 300),
      ...(why ? {} : { does: doesOf(r.kind, t.shape), risks: appRisks(r.kind, t.shape) }),
      ...(why ? {} : { says: saysOf(r.kind, t.shape) }), // all that an agent reads of it, so nothing is hidden from Fran
      state: why ? 'barred' : t.state,
      ...(why ? { why } : {}),
      ...(canGoFree(r, t) && !why ? { free: t.free } : {}),
    };
  }
  function state(email) {
    const e = who(email);
    const all = store.apps(e);
    return {
      status: 200,
      apps: all.map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        host: new URL(r.url).hostname,
        how: r.how,
        ...(r.place ? { place: r.place } : {}),
        ...(CHECKED[r.kind]?.more ? { more: CHECKED[r.kind].more } : {}),
        over: r.state === 'over',
        reads: !!r.reads,
        skips: r.skips > stopped(),
        at: r.at,
        used: r.used > r.at ? r.used : 0,
        tools: store.tools(r.id).map((t) => shownTool(r, t)),
        lost: r.lost,
        lets: store.lets(r.id),
        changers: store.changers(r.id),
      })),
      agents: agents(e),
      known: Object.entries(CHECKED)
        .filter(([kind]) => !all.some((r) => r.kind === kind))
        .map(([kind, k]) => ({
          kind,
          name: k.name,
          about: k.about,
          host: new URL(k.url).hostname,
          byHand: signin.handOf(k.issuer),
        })),
    };
  }

  // ---------- adding ----------
  /** What Fran wants to add: { kind } of one Hetu knows, or { url, name } of another. */
  function wanted(e, b) {
    if (store.apps(e).length >= MOST_APPS) return no(409, `${MOST_APPS} apps is the most. Disconnect one first.`);
    if (b.kind !== undefined) {
      if (!Object.hasOwn(CHECKED, String(b.kind))) return no(400, 'Hetu doesn’t know that app.');
      if (store.apps(e).some((r) => r.kind === b.kind)) return no(409, 'That app is connected already.');
      const k = CHECKED[b.kind];
      return { app: { kind: b.kind, name: k.name, url: k.url, how: 'signin', header: '' }, issuer: k.issuer };
    }
    const u = net.place(b.url),
      url = `${u.origin}${u.pathname}${u.search}`,
      known = Object.values(CHECKED).find((k) => new URL(k.url).hostname === u.hostname);
    if (known) return no(409, `Add ${known.name} from the list, so that Hetu can hold agents to what it knows there.`);
    if (store.apps(e).some((r) => r.url === url)) return no(409, 'That app is connected already.');
    return { app: { kind: 'custom', name: clean(b.name, 40) || u.hostname, url }, issuer: '' };
  }
  const newId = () => `a-${crypto.randomBytes(8).toString('hex')}`;
  /** What a sign-in asks for, by the table: scope → what it allows, or null where the app's own list is gone by. */
  const scopesOf = (kind, changes) => {
    const its = CHECKED[kind]?.scopes;
    return its ? { ...its.looks, ...(changes ? its.changes : {}) } : null;
  };
  /** Begin to sign in: { go, place, host }, the page to go to, where that is and where the app is. b: as in wanted, or { again: an app's id }, with changes when the sign-in should allow those. client: the { id, secret } Fran made by hand, where the app wants that. allows: what's asked for, in words. */
  const begin = (email, session, b = {}) =>
    tried(async () => {
      const e = who(email);
      let w;
      if (b.again !== undefined) {
        const r = mine(e, b.again);
        if (!r || r.how !== 'signin') return GONE;
        w = {
          app: { id: r.id, kind: r.kind, name: r.name, url: r.url, again: r.id },
          issuer: CHECKED[r.kind]?.issuer ?? '',
        };
      } else w = wanted(e, b);
      if (w.error) return w;
      if (b.client !== undefined) {
        const wrong = signin.byHand(w.issuer, b.client);
        if (wrong) return no(400, wrong);
        const said = allowed({ do: 'app-client', who: e, site: new URL(w.issuer).hostname });
        if (said) return said;
        signin.byHand(w.issuer, b.client, true);
      }
      const its = scopesOf(w.app.kind, b.changes === true);
      const { go, place, more } = await signin.begin(
        { ...w.app, how: 'signin', header: '' },
        { email: e, session, issuer: w.issuer, changes: b.changes === true, asks: its && Object.keys(its) },
      );
      return {
        status: 200,
        go,
        place,
        more,
        host: new URL(w.app.url).hostname,
        ...(its ? { allows: Object.values(its), note: CHECKED[w.app.kind].more } : {}),
      };
    });
  /** Back from there: '' when it's connected, or what went wrong. */
  async function finish(email, session, params) {
    const e = who(email);
    try {
      const { app, tokens } = await signin.finish(e, session, params);
      let id = app.again;
      if (id) {
        const old = mine(e, id) && store.held(id);
        if (!store.renew(id, tokens)) {
          await signin.revoke(tokens);
          return 'That app was disconnected meanwhile.';
        }
        if (old && !signin.endsAll(old)) signin.revoke(old).catch(() => {});
        mcp.forget(id);
        sessions.parted(id); // it may be another account now
        pages()?.anew(id);
        store.skips(id, 0);
      } else {
        const w = wanted(e, app.kind === 'custom' ? { url: app.url, name: app.name } : { kind: app.kind });
        if (w.error) {
          await signin.revoke(tokens);
          return w.error;
        }
        id = newId();
        store.add(
          {
            ...w.app,
            id,
            email: e,
            name: tokens.where ? clean(`${w.app.name}: ${tokens.where}`, 80) : w.app.name,
            how: 'signin',
            header: '',
            place: new URL(tokens.issuer).hostname,
          },
          tokens,
          now(),
        );
      }
      store.reads(id, tokens.reads);
      // Its tools can wait: the window has a button to look again.
      await look(store.app(id)).catch((err) => {
        if (!(err instanceof AppTrouble)) throw err;
      });
      told(e);
      return '';
    } catch (err) {
      if (err instanceof AppTrouble) return err.message;
      throw err;
    }
  }
  /** Add an app of Fran's own that takes a key, or nothing: { url, name, header, key }. It's kept only when the app answers. */
  const add = (email, b = {}) =>
    tried(async () => {
      const e = who(email);
      const w = wanted(e, { url: b.url, name: b.name });
      if (w.error) return w;
      const how = b.key ? 'key' : 'none';
      if (how === 'key' && (!KEY.test(b.key) || !Object.hasOwn(HEADERS, String(b.header))))
        return no(400, 'That key can’t be read. Paste it again, without spaces.');
      const r = {
          ...w.app,
          id: b.id && !store.app(b.id) ? b.id : newId(),
          email: e,
          how,
          header: how === 'key' ? b.header : '',
          place: '',
        },
        said = allowed({ do: 'app-added', who: e, app: r.id, site: new URL(r.url).hostname, how });
      if (said) return said;
      store.add(r, how === 'key' ? { key: b.key } : null, now());
      try {
        await look(store.app(r.id));
      } catch (err) {
        store.drop(r.id);
        mcp.forget(r.id);
        throw err;
      }
      told(e);
      return { ...state(e), added: r.id };
    });
  /** What an app is called with. */
  async function headers(r, { fresh = false } = {}) {
    if (r.how === 'none') return {};
    if (r.how === 'signin') return HEADERS.bearer(await signin.token(r.id, { fresh }));
    const held = store.held(r.id);
    if (!held?.key)
      throw new AppTrouble('Hetu can’t open that key any more. Disconnect the app, then add it again.', {
        signIn: true,
      });
    return HEADERS[r.header](held.key);
  }

  // ---------- changing ----------
  /** Look at its tools again, because Fran asked. */
  const again = (email, id) =>
    tried(async () => {
      const r = mine(email, id);
      if (!r) return GONE;
      await look(r);
      return state(email);
    });
  /** Switch a tool: { on } or { free }. stamp: the tool as Fran saw it, since it may have changed while the window was open. */
  function setTool(email, id, name, b = {}) {
    const r = mine(email, id),
      t = r && store.tools(r.id).find((x) => x.tool === name);
    if (!t) return GONE;
    if (barred(r.kind, t.shape)) return no(409, 'Agents can’t have that tool.');
    if (b.on !== false && b.free !== false && b.stamp !== t.stamp.slice(0, 16))
      return no(409, 'The app changed that tool just now. Look at it again.');
    const on = b.on === undefined ? t.state === 'on' : b.on === true,
      free = on && (b.free === undefined ? t.free && t.state === 'on' : b.free === true);
    if (free && !canGoFree(r, t))
      return no(409, 'That tool asks, since something can be written into it or changed by it.');
    if ((on && t.state !== 'on') || (free && !t.free)) {
      const said = allowed({ do: 'app-tool', who: r.email, app: r.id, tool: name, on, free });
      if (said) return said;
    } else trail.tell({ do: 'app-tool', who: r.email, app: r.id, tool: name, on, free }, 'grant');
    if (!on) sessions.without(r.id, name);
    store.tool(r.id, name, t.stamp, t.shape, on ? 'on' : 'off', free);
    return state(email);
  }
  /**
   * Many tools in one step, all of them or none. on: those in stamps, by name, each as Fran saw it. Never one that the app changed since Fran chose it: that
   * wants a look of its own. Off: every one that's on. What each is let do, and what asks, stays as it is with one switch.
   */
  function setTools(email, id, b = {}) {
    const r = mine(email, id);
    if (!r) return GONE;
    const all = store.tools(r.id),
      on = b.on === true;
    let some = all.filter((t) => t.state === 'on');
    if (on) {
      const stamps = b.stamps && typeof b.stamps === 'object' ? Object.entries(b.stamps) : [];
      some = stamps.map(([name, stamp]) => all.find((t) => t.tool === name && t.stamp.slice(0, 16) === stamp));
      if (!some.length || some.some((t) => !t || t.state === 'changed' || barred(r.kind, t.shape)))
        return no(409, 'The app changed its tools just now, so none was switched on. Look at them again.');
      some = some.filter((t) => t.state !== 'on');
    }
    const what = { do: 'app-tools', who: r.email, app: r.id, on, n: some.length };
    if (on && some.length) {
      const said = allowed(what);
      if (said) return said;
    } else trail.tell(what, 'grant');
    store.together(() => {
      for (const t of some) store.tool(r.id, t.tool, t.stamp, t.shape, on ? 'on' : 'off', false);
    });
    for (const t of some) {
      if (!on) sessions.without(r.id, t.tool);
      trail.tell({ do: 'app-tool', who: r.email, app: r.id, tool: t.tool, on, free: false }, 'grant');
    }
    return state(email);
  }
  /** at: when Fran chose it. Let the agents of an app go ahead there without asking, until Fran switches it off, or not any more. What weighs more asks all the same (app-gate.js). */
  function setSkips(email, id, on, said = {}, at = now()) {
    const r = mine(email, id);
    if (!r) return GONE;
    const what = { do: on ? 'app-skip' : 'app-unskip', who: r.email, app: r.id, ...said };
    if (on) {
      const unwritten = allowed(what);
      if (unwritten) return unwritten;
    } else trail.tell(what, 'grant');
    store.skips(r.id, on ? at : 0);
    return state(email);
  }
  /** Those that are set so now, of everyone: { email, app, name, at, conns }, with the agents it counts for. */
  const skipping = () =>
    store.skipping().map((r) => ({
      email: r.email,
      app: r.id,
      name: r.name,
      at: r.skips,
      conns: r.kind === 'custom' ? store.lets(r.id) : r.reads ? [] : store.changers(r.id),
    }));
  /** Let an agent use an app, or not any more. said: more for the trail, as that it was checked who it is. */
  function letIn(email, id, conn, on, said = {}) {
    const r = mine(email, id);
    if (!r) return GONE;
    if (!on) {
      store.unlet(r.id, String(conn));
      sessions.end((s) => s.app === r.id && s.conn === String(conn));
      stop(r.id, String(conn));
      trail.tell({ do: 'app-unlet', who: r.email, app: r.id, to: String(conn), ...said }, 'grant');
      return state(email);
    }
    if (!CONN.test(String(conn)) || !agents(r.email).some((a) => a.conn === conn))
      return no(404, 'That AI isn’t connected any more.');
    const unwritten = allowed({ do: 'app-let', who: r.email, app: r.id, to: conn, ...said });
    if (unwritten) return unwritten;
    store.let(r.id, conn, now());
    return state(email);
  }
  /** Let an agent that may use an app change things there too, or not any more. */
  function letChange(email, id, conn, on, said = {}) {
    const r = mine(email, id);
    if (!r) return GONE;
    if (!store.lets(r.id).includes(String(conn))) return no(409, 'Let that AI use the app first.');
    const what = { do: on ? 'app-let-change' : 'app-unlet-change', who: r.email, app: r.id, to: String(conn), ...said };
    if (on) {
      const unwritten = allowed(what);
      if (unwritten) return unwritten;
    } else {
      sessions.end((s) => s.app === r.id && s.conn === String(conn));
      trail.tell(what, 'grant');
    }
    store.change(r.id, String(conn), on ? now() : 0);
    return state(email);
  }
  /** Who may use which app now, and who may change things there too, each with since when, for the list of what's allowed (allowed.js). */
  const letNow = (email) =>
    store
      .apps(who(email))
      .filter((r) => r.state === 'on')
      .flatMap((r) =>
        store
          .letsAt(r.id)
          .map((l) => ({ app: r.id, name: r.name, conn: l.conn, at: l.at, changes: r.reads ? 0 : l.changes })),
      );
  /** Forget it here, and then at the app. ended: whether the app said it's over there too. */
  async function disconnect(email, id, why = 'person') {
    const r = mine(email, id) ?? (why === 'person' ? null : store.app(id));
    if (!r) return GONE;
    const held = r.how === 'signin' ? store.held(r.id) : null;
    store.drop(r.id);
    sessions.parted(r.id);
    changes.drop(r.id);
    pages()?.parted(r.id);
    stop(r.id);
    mcp.forget(r.id);
    trail.tell({ do: 'app-ended', who: r.email, app: r.id, why }, 'grant');
    told(r.email);
    const ended = r.how === 'none' || (held ? await signin.revoke(held).catch(() => false) : false);
    return { ...state(email), ended };
  }
  /** Someone was cut off. */
  const forget = (email) =>
    Promise.all(store.apps(who(email)).map((r) => disconnect(r.email, r.id, 'cut-off').catch(() => {})));
  /** Once a day: the apps nobody used for long, and each agent that didn't, since a card that shows a page may keep the app itself connected for years. */
  const tidy = () => {
    for (const l of store.idleLets(now() - IDLE)) letIn(l.email, l.app, l.conn, false, { why: 'unused' });
    return Promise.all(store.idle(now() - IDLE).map((r) => disconnect(r.email, r.id, 'unused').catch(() => {})));
  };
  return {
    state,
    begin,
    began: signin.began,
    finish,
    add,
    headers,
    again,
    toolNow,
    setTool,
    setTools,
    setSkips,
    skipping,
    letIn,
    letChange,
    letNow,
    disconnect,
    forget,
    tidy,
  };
}
