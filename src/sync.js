// One sync: pull every enabled app, replace its records, then rebuild the links between apps.
// An app that fails keeps the records from its last good sync, and the error is kept for /api/stats.
import { adapters as defaultAdapters } from './adapters/index.js';
import { link } from './linker.js';
import { AccessGone } from './adapters/http.js';
import * as desk from './adapters/desk.js';

export async function syncAll(store, cfg, { adapters = defaultAdapters, fetchImpl = fetch, log = console } = {}) {
  const results = {};
  const before = Object.fromEntries(store.stats().sources.map((s) => [s.source, s]));
  for (const a of adapters) {
    if (a.enabled && !a.enabled(cfg)) {
      // Turned off: its records leave the graph.
      if (before[a.name]) {
        store.dropSource(a.name);
        results[a.name] = { ok: true, dropped: true };
      }
      continue;
    }
    try {
      const g = await a.pull(cfg, fetchImpl);
      // An export that suddenly comes back empty is more likely a mistake (a wrong email) than everything deleted.
      if (!g.nodes.length && before[a.name]?.nodes > 0 && !before[a.name]?.error?.startsWith('empty')) {
        throw new Error('empty export after a full one; kept the last copy (sync again to accept it)');
      }
      store.replaceSource(a.name, g);
      results[a.name] = { ok: true, nodes: g.nodes.length, edges: g.edges.length };
    } catch (e) {
      const msg = String(e.message || e);
      if (e instanceof AccessGone) store.replaceSource(a.name, { nodes: [], edges: [] });
      store.syncFailed(a.name, msg.startsWith('empty export') ? 'empty: ' + msg : msg);
      results[a.name] = { ok: false, error: msg, ...(e instanceof AccessGone ? { dropped: true } : {}) };
      log.warn?.(`sync ${a.name} failed: ${msg}`);
    }
  }
  const { nodes } = store.snapshot();
  const linked = link(nodes);
  store.finishSync(linked);
  results.linker = { ok: true, edges: linked.length };
  return results;
}

/** Read Fran's boards again if they've changed since the last read, which happens between syncs. Boards that can't be read stay as they were, and it answers null; 'old' when
 *  the copy it got is older than the one here, so that wasn't taken either. */
export async function freshBoards(
  store,
  cfg,
  {
    pull = desk.pull,
    enabled = !!String(cfg.AUTH_ADMIN_TOKEN || '').trim(),
    fetchImpl = fetch,
    log = console,
    patience = 1500,
  } = {},
) {
  const have = store.stampOf(desk.name);
  if (!enabled) return false;
  try {
    const g = await pull(cfg, fetchImpl, { have, timeoutMs: patience });
    if (!g) return false;
    if (!store.replaceSource(desk.name, g)) return 'old';
    store.finishSync(link(store.snapshot().nodes));
    return true;
  } catch (e) {
    log.warn?.(`boards not read again: ${e.message || e}`);
    return null;
  }
}

/** The same before each question: one read for all that ask at once, and none for a while after one failed, so a stalled desk doesn't hold up every answer. */
export function makeFreshen(store, cfg, { rest = 30_000, now = Date.now, ...opts } = {}) {
  let running = null,
    not = 0;
  return () => {
    if (now() < not) return null;
    return (running ??= freshBoards(store, cfg, opts)
      .then((r) => {
        if (r === null) not = now() + rest;
        return r;
      })
      .finally(() => {
        running = null;
      }));
  };
}

/** Sync now and then every `minutes`, never two at once. Returns a function that syncs on demand: every app, or only the one named. Asked for
 *  while a sync runs, it answers with that one if it has what's asked for, and otherwise syncs after it. */
export function scheduleSync(store, cfg, minutes, opts = {}) {
  let running = null; // { only, done }: only is null for every app
  const run = (only = null) => {
    if (running)
      return !running.only || running.only === only ? running.done : running.done.catch(() => {}).then(() => run(only));
    const adapters = opts.adapters || defaultAdapters,
      mine = { only };
    mine.done = syncAll(
      store,
      cfg,
      only ? { ...opts, adapters: adapters.filter((a) => a.name === only) } : opts,
    ).finally(() => {
      running = null;
    });
    running = mine;
    return mine.done;
  };
  run().catch((e) => opts.log?.error?.(e));
  if (minutes > 0) setInterval(() => run().catch((e) => opts.log?.error?.(e)), minutes * 60e3).unref();
  return run;
}
