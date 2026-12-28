// The apps' tools on a person's own connection (own.js): Invento, erb and whichever other app has its APP_<NAME>_MCP set.
//
// The graph passes these on too (../../src/relay.js), but as its owner, with one lasting secret for each app. Here there's no such secret.
// For every request core.js (passFor) signs a new token that names one person and one app and ends within a minute, and looks up again
// that the person may use that app and allowed it for this connection. The app checks it as it does any token from this sign-in, and
// decides what that person may do. So nothing here can act as anyone but the person who's calling.
//
// What an app answers is kept to a size, and only the parts of a tool that an AI needs are passed on.
const LIST_MS = 30_000,
  DOWN_MS = 10_000;
/** together: requests to apps at the same moment, for everyone, and one for each person. The others wait, waitMs at most: each of one
 *  person's, so that nobody fills the line, and waiting in all. With the size of an
 *  answer that bounds the memory they take: this service has 256 MB in all, and an answer read as JSON can be many times its size. */
export const APP_LIMITS = {
  together: 2,
  waiting: 20,
  each: 5,
  waitMs: 10_000,
  answer: 1024 * 1024,
  parts: 50_000,
  list: 512 * 1024,
  tools: 80,
  tool: 20_000,
  listMs: 10_000,
  callMs: 60_000,
};
const NAME = /^[A-Za-z0-9_-]{1,64}$/,
  HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

/** The app's own tool names in a text, as they're called here: "view_photos" is "invento_view_photos". One-word names are ordinary words too, and stay. */
function namesHere(text, app, names) {
  const its = names.filter((n) => n.includes('_')).sort((a, b) => b.length - a.length);
  return its.length ? text.replace(new RegExp(`(?<![\\w-])(${its.join('|')})(?![\\w-])`, 'g'), `${app}_$1`) : text;
}
const described = (v, app, names) =>
  Array.isArray(v)
    ? v.map((x) => described(x, app, names))
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            k,
            k === 'description' && typeof x === 'string' ? namesHere(x, app, names) : described(x, app, names),
          ]),
        )
      : v;

class Said extends Error {} // the app answered, with an error of its own
class TooLarge extends Error {}
class Busy extends Error {}
/** pieces: how many parts it may have, told by its commas before it's read as JSON. Many small ones take far more memory than their text. */
async function read(res, most, pieces) {
  const parts = [];
  let size = 0;
  for await (const c of res.body ?? []) {
    size += c.length;
    if (size > most) throw new TooLarge('too large');
    parts.push(c);
  }
  const all = Buffer.concat(parts);
  let commas = 0;
  for (let i = all.indexOf(44); i >= 0; i = all.indexOf(44, i + 1))
    if (++commas > pieces) throw new TooLarge('too many parts');
  return all.toString('utf8');
}
/** The answer to one request, sent as JSON or as an event stream. */
function answerIn(text, type, id) {
  if (!type.includes('text/event-stream')) return JSON.parse(text);
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    try {
      const m = JSON.parse(data);
      if (m?.id === id) return m;
    } catch {}
  }
  throw new Error('no answer in the event stream');
}

/** passFor(who, app): { url, token } for one request, or null when this person's connection can't use that app now. who: from callerOf in core.js. */
export function makeOwnApps({ passFor, fetchImpl = fetch, now = Date.now, limits = {} }) {
  const L = { ...APP_LIMITS, ...limits },
    lists = new Map(); // "email app" → { until, tools, down } or { asking }
  const using = new Set(),
    line = []; // the people with a request on its way, and those that wait for a place
  let n = 0;
  const next = () => {
    for (let i = 0; i < line.length && using.size < L.together;) {
      if (using.has(line[i].email)) {
        i++;
        continue;
      }
      const [w] = line.splice(i, 1);
      clearTimeout(w.timer);
      using.add(w.email);
      w.go();
    }
  };
  const place = (email) =>
    new Promise((go, no) => {
      if (line.length >= L.waiting || line.filter((w) => w.email === email).length >= L.each) return no(new Busy());
      const w = { email, go };
      w.timer = setTimeout(() => {
        line.splice(line.indexOf(w), 1);
        no(new Busy());
      }, L.waitMs);
      line.push(w);
      next();
    });
  async function ask(who, ...rest) {
    await place(who.email);
    try {
      return await asked(who, ...rest);
    } finally {
      using.delete(who.email);
      next();
    }
  }
  async function asked(who, app, method, params, ms, most) {
    const pass = passFor(who, app.name);
    if (!pass) return null;
    const id = ++n;
    const res = await fetchImpl(pass.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(ms),
      headers: {
        authorization: `Bearer ${pass.token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`answered ${res.status}`);
    }
    const m = answerIn(await read(res, most, L.parts), res.headers.get('content-type') || '', id);
    if (m?.error) throw new Said(String(m.error.message || 'error').slice(0, 2000));
    if (!m?.result || typeof m.result !== 'object') throw new Error('gave no result');
    return m.result;
  }

  function shaped(app, all) {
    const its = (Array.isArray(all) ? all : [])
        .filter((t) => t && NAME.test(t.name) && NAME.test(`${app.name}_${t.name}`))
        .slice(0, L.tools),
      names = its.map((t) => t.name),
      seen = new Set();
    return its.flatMap((t) => {
      const { $schema, ...schema } = t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : {};
      const words = String(t.annotations?.title || t.title || t.name.replace(/_/g, ' ')).slice(0, 40),
        title = `${words[0].toUpperCase()}${words.slice(1)}`;
      const tool = {
        name: `${app.name}_${t.name}`,
        description: namesHere(`[${app.label}] ${String(t.description || '')}`.trim(), app.name, names),
        inputSchema: { ...described(schema, app.name, names), type: 'object' },
        annotations: {
          title: `${title} (${app.label})`,
          ...Object.fromEntries(
            HINTS.filter((h) => typeof t.annotations?.[h] === 'boolean').map((h) => [h, t.annotations[h]]),
          ),
        },
      };
      if (seen.has(t.name) || JSON.stringify(tool).length > L.tool) return [];
      seen.add(t.name);
      return [{ tool, app, its: t.name, names }];
    });
  }
  /** One app's tools, as this person has them: { tools, down }. */
  async function toolsOf(who, app) {
    if (!passFor(who, app.name)) return { tools: [] }; // whatever is still kept from before
    const key = `${who.email} ${app.name}`,
      kept = lists.get(key);
    if (kept?.asking) return kept.asking;
    if (kept && kept.until > now()) return kept;
    if (lists.size > 500) for (const [k, v] of lists) if (!v.asking && v.until <= now()) lists.delete(k);
    const asking = ask(who, app, 'tools/list', {}, L.listMs, L.list)
      .then(
        (r) => ({ until: now() + LIST_MS, tools: shaped(app, r?.tools) }),
        (e) => {
          if (e instanceof Busy) return { until: 0, tools: kept?.tools ?? [], down: !kept }; // asked again the next time
          console.error(`own boards, ${app.name}:`, String(e?.cause?.code || e?.message || e));
          return { until: now() + DOWN_MS, tools: [], down: true };
        },
      )
      .then((v) => {
        lists.set(key, v);
        return v;
      });
    lists.set(key, { asking });
    return asking;
  }

  /** Every tool of the apps this connection may use. An app that can't be reached has none until it's back. */
  const list = async (who) =>
    (await Promise.all(who.apps.map((a) => toolsOf(who, a)))).flatMap((x) => x.tools.map((t) => t.tool));
  /** The tool by this name: { tool, app, its, effect }, { down: the app's label } or null. */
  async function find(who, name) {
    for (const app of who.apps.filter((a) => typeof name === 'string' && name.startsWith(`${a.name}_`))) {
      const { tools, down } = await toolsOf(who, app),
        t = tools.find((x) => x.tool.name === name),
        h = t?.tool.annotations;
      if (t) return { ...t, effect: h.readOnlyHint ? 'looks' : h.destructiveHint === false ? 'changes' : 'deletes' }; // one that doesn't say may delete (the protocol's own default)
      if (down) return { down: app.label };
    }
    return null;
  }

  const no = (text) => ({ content: [{ type: 'text', text }], isError: true });
  /** Uses one, as this person. Answers what the app did, or says in words what went wrong. */
  async function use(who, { app, its, names, effect }, args) {
    const unsure = effect === 'looks' ? '' : ' It may have been done all the same, so look before you try again.';
    try {
      const r = await ask(who, app, 'tools/call', { name: its, arguments: args }, L.callMs, L.answer);
      if (!r) return no(`${app.label} isn’t open to this person any more.`);
      const content = (Array.isArray(r.content) ? r.content : []).filter((c) => c && typeof c === 'object');
      return {
        content: r.isError
          ? content.map((c) => (typeof c.text === 'string' ? { ...c, text: namesHere(c.text, app.name, names) } : c))
          : content,
        ...(r.structuredContent && typeof r.structuredContent === 'object'
          ? { structuredContent: r.structuredContent }
          : {}),
        ...(r.isError ? { isError: true } : {}),
      };
    } catch (e) {
      if (e instanceof Busy) return no('This Hetu is too busy just now. Nothing was done. Try again in a moment.');
      if (e instanceof Said) return no(namesHere(`${app.label}: ${e.message}`, app.name, names));
      if (e instanceof TooLarge)
        return no(`${app.label}’s answer was too large to pass on. Ask for less at once.${unsure}`);
      lists.delete(`${who.email} ${app.name}`);
      console.error(`own boards, ${app.name}:`, String(e?.cause?.code || e?.message || e));
      return no(
        `${app.label} ${e?.name === 'TimeoutError' ? 'didn’t answer in time' : 'can’t be reached just now'}.${unsure}`,
      );
    }
  }
  return { list, find, use };
}
export const NO_APPS = {
  list: async () => [],
  find: async () => null,
  use: async () => {
    throw new Error('No apps');
  },
};
