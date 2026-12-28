// Other apps' MCP tools, passed through the graph so one Claude connector reaches them all.
// The list is read live from each app (cached a few seconds), so a tool added or changed in Invento or the garden
// shows here without touching the graph. An app that is down simply drops out of the list until it's back.
// Calls act as the person the app's relay token names there (GRAPH_EXPORT_EMAIL in that app's .env).
import { patient } from './patient.js';

const CACHE_MS = 30_000;
const MAX_ANSWER = 30 * 1024 * 1024;
const NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** Read one JSON-RPC answer, whether the app sent JSON or a server-sent event stream. */
async function readRpc(res, id) {
  const type = res.headers.get('content-type') || '';
  const text = await res.text();
  if (type.includes('text/event-stream')) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      try {
        const m = JSON.parse(data);
        if (m && (m.id === id || m.id === undefined) && ('result' in m || 'error' in m)) return m;
      } catch {}
    }
    throw new Error('no answer in the event stream');
  }
  return JSON.parse(text);
}

/** The id in an app's own words that a graph id holds (pieces:note:ab12 is ab12), or null when it's none of that app's. */
export const plainId = (prefix, v) =>
  new RegExp(`^${prefix}:(item|thought|inventory|herb|formula|pattern|symptom|task|list|note):(.+)$`)
    .exec(v)
    ?.slice(1) ?? null;

export class AppError extends Error {}

/** The app's tool names in a text (descriptions, error hints) given its prefix, so "find_tasks" reads "todo_find_tasks"
 * through Hetu. Only names with an underscore are touched: one-word names like "search" or "list" are ordinary words too. */
export function prefixToolNames(text, prefix, names) {
  if (typeof text !== 'string' || !names.length) return text;
  const alt = names
    .filter((n) => n.includes('_'))
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!alt.length) return text;
  return text.replace(new RegExp(`(?<![\\w])(${alt.join('|')})(?![\\w])`, 'g'), `${prefix}_$1`);
}

/** Every description in a JSON schema, with the app's tool names prefixed. */
function prefixSchema(v, prefix, names) {
  if (Array.isArray(v)) return v.map((x) => prefixSchema(x, prefix, names));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k === 'description' ? prefixToolNames(x, prefix, names) : prefixSchema(x, prefix, names),
    ]),
  );
}

export function makeRelay(
  apps,
  {
    fetchImpl = fetch,
    now = Date.now,
    listTimeoutMs = 15000,
    callTimeoutMs = 60000,
    reserved = [],
    resolve = null,
  } = {},
) {
  const live = apps.filter((a) => a.url && a.token && NAME.test(a.prefix));
  const cache = new Map(); // prefix -> { at, tools }
  let n = 0;
  const reach = patient(fetchImpl, { wait: 3000 }); // an app that starts anew for an update is back by then, and one that's off holds nobody up for long

  async function rpc(app, method, params, timeoutMs = listTimeoutMs, conn = '') {
    const id = ++n;
    const res = await reach(app.url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${String(app.token).trim()}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(app.prefix === 'pieces' && /^[\w-]{1,40}$/.test(conn) ? { 'x-hetu-conn': conn } : {}),
      }, // Hetu's own notes say in their signed history which connection wrote them
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      timeout: timeoutMs,
    });
    if (!res.ok) throw new Error(`${app.label} answered ${res.status}`);
    if (Number(res.headers.get('content-length')) > MAX_ANSWER)
      throw new AppError(`${app.label}'s answer was too large`);
    const m = await readRpc(res, id);
    if (m.error) throw new AppError(`${app.label}: ${m.error.message || 'error'}`);
    return m.result;
  }

  async function toolsOf(app) {
    const c = cache.get(app.prefix);
    if (c && now() - c.at < CACHE_MS) return c.tools;
    try {
      const r = await rpc(app, 'tools/list', {});
      const seen = new Set();
      const listed = (r?.tools || []).filter((t) => t && typeof t.name === 'string');
      const names = listed.map((t) => t.name);
      const tools = listed
        .map((t) => {
          const name = `${app.prefix}_${t.name}`;
          if (!NAME.test(name) || seen.has(name) || reserved.includes(name)) return null;
          seen.add(name);
          const { $schema, ...inputSchema } = t.inputSchema || {};
          // The app's descriptions name its other tools bare ("use view_photos"); through Hetu they carry the prefix.
          const description = prefixToolNames(`[${app.label}] ${t.description || ''}`.trim(), app.prefix, names);
          return {
            ...t,
            name,
            inputSchema: prefixSchema(inputSchema, app.prefix, names),
            description,
            _app: app.prefix,
            _orig: t.name,
          };
        })
        .filter(Boolean);
      tools.names = names;
      cache.set(app.prefix, { at: now(), tools });
      return tools;
    } catch (e) {
      cache.set(app.prefix, { at: now(), tools: [], error: String(e.message || e) });
      return [];
    }
  }

  /** Every app's tools, for tools/list, read live (cached briefly). */
  async function list() {
    const all = (await Promise.all(live.map(toolsOf))).flat();
    return { tools: all.map(({ _app, _orig, ...t }) => t) };
  }

  /** Whether a relayed tool only reads (the app marks it readOnlyHint), so the graph needn't refresh after it. */
  const readOnly = async (name) => !!(await hints(name))?.readOnlyHint;
  const appOf = (name) =>
    NAME.test(String(name)) ? live.find((a) => String(name).startsWith(a.prefix + '_')) : undefined;
  const owns = (name) => !!appOf(name);
  /** What the app says the tool does, or undefined. */
  async function hints(name) {
    const app = appOf(name);
    return (app && (await toolsOf(app)).find((x) => x.name === name))?.annotations;
  }

  /** What the app calls the tool, or '' when it has none by that name: whoever calls may have made it up. */
  async function titleOf(name) {
    const app = appOf(name),
      t = app && (await toolsOf(app)).find((x) => x.name === name);
    const words = t ? String(t.annotations?.title || t.title || t._orig.replace(/_/g, ' ')).slice(0, 40) : '';
    return t ? `${words[0].toUpperCase()}${words.slice(1)} (${app.label})` : '';
  }

  /** Graph ids in the arguments (invento:item:12, garden:thought:ab12, erb:herb:ren-shen, todo:task:9f…, pieces:note:ab12) become
   * the app's own ids (12, ab12, ren-shen, 9f…, ab12). A box's graph id holds Invento's internal number, so it is looked up in the graph
   * (`resolve`) to become the code on its label, like F-001. */
  function appIds(app, v) {
    if (typeof v === 'string') {
      if (resolve && v.startsWith(`${app.prefix}:box:`)) {
        let code = null;
        try {
          code = resolve(v);
        } catch {} // a lookup that fails leaves the id for the app to answer
        if (typeof code === 'string' && code) return code;
      }
      const m = plainId(app.prefix, v);
      if (!m) return v;
      const [kind, id] = m;
      // Only Invento's items and inventories are numbers; other ids (24 hex digits for tasks and thoughts) can be
      // all digits by chance and must stay text, or they lose digits.
      return (kind === 'item' || kind === 'inventory') && /^(0|[1-9]\d{0,14})$/.test(id) ? Number(id) : id;
    }
    if (Array.isArray(v)) return v.map((x) => appIds(app, x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, appIds(app, x)]));
    return v;
  }

  /** Pass a call on, if `name` belongs to an app. Returns the app's own result, or null when it isn't a relayed tool. conn: the connection it came by. */
  async function call(name, args, conn = '') {
    const app = appOf(name);
    if (!app) return null;
    const orig = String(name).slice(app.prefix.length + 1);
    const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
    // Its tool names, for error hints only: read (cached) when an error comes back, never before a call.
    const named = async (text) => {
      await toolsOf(app);
      return prefixToolNames(text, app.prefix, cache.get(app.prefix)?.tools?.names || []);
    };
    try {
      const r = await rpc(app, 'tools/call', { name: orig, arguments: appIds(app, args || {}) }, callTimeoutMs, conn);
      // An app's error hints name its tools bare ("Find it with find_tasks first"); give them the prefix they have here.
      if (r?.isError && Array.isArray(r.content))
        r.content = await Promise.all(
          r.content.map(async (c) => (c?.type === 'text' ? { ...c, text: await named(c.text) } : c)),
        );
      return r;
    } catch (e) {
      if (e instanceof AppError) return fail(await named(e.message)); // the app answered with an error of its own
      cache.delete(app.prefix); // read its list again next time
      if (e?.name === 'TimeoutError')
        return fail(
          `${app.label} didn't answer in time. The change may have gone through: check (for example with a search) before trying again.`,
        );
      return fail(
        `${app.label} couldn't be reached just now (${e.message}), so its tools aren't available; graph_stats shows each app's state. If this was a change, check whether it went through before trying again.`,
      );
    }
  }

  const status = () =>
    live.map((a) => ({
      app: a.label,
      tools: cache.get(a.prefix)?.tools.length ?? null,
      error: cache.get(a.prefix)?.error || null,
    }));
  return { list, call, readOnly, owns, hints, titleOf, status, apps: live.map((a) => a.prefix) };
}

/** The apps to relay, from .env: each needs its URL and its own relay token. */
export const relayApps = (cfg) => [
  {
    prefix: 'invento',
    label: 'Invento',
    url: cfg.INVENTO_URL ? `${cfg.INVENTO_URL.replace(/\/$/, '')}/mcp` : '',
    token: cfg.INVENTO_RELAY_TOKEN,
  },
  {
    prefix: 'garden',
    label: 'Thought garden',
    url: cfg.GARDEN_URL ? `${cfg.GARDEN_URL.replace(/\/$/, '')}/mcp` : '',
    token: cfg.GARDEN_RELAY_TOKEN,
  },
  {
    prefix: 'erb',
    label: 'erb',
    url: cfg.ERB_URL ? `${cfg.ERB_URL.replace(/\/$/, '')}/mcp` : '',
    token: cfg.ERB_RELAY_TOKEN,
  },
  {
    prefix: 'pieces',
    label: 'Pieces',
    url: cfg.PIECES_URL ? `${cfg.PIECES_URL.replace(/\/$/, '')}/mcp` : '',
    token: cfg.PIECES_RELAY_TOKEN,
  },
  {
    prefix: 'todo',
    label: 'To-do',
    url: cfg.TODO_URL ? `${cfg.TODO_URL.replace(/\/$/, '')}/mcp` : '',
    token: cfg.TODO_RELAY_TOKEN,
  },
];
