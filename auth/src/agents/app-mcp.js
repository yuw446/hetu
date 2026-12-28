// Talking to a connected app in MCP, over https (Streamable HTTP). Two forms of it are in use: since 2026-07-28 each request stands by itself, and
// before that a session was opened first. Hetu tries the new one and falls back.
//
// Only two things are ever asked: which tools there are, and to use one. use() is for app-gate.js alone.
import { sifted } from './app-mail.js';
import { AppTrouble, clean } from './app-net.js';

export const NOW = '2026-07-28',
  OLDER = ['2025-11-25', '2025-06-18', '2025-03-26'];
export const MOST = { tools: 200, pages: 5, name: 128, title: 120, about: 2000, schema: 12_000, answer: 40_000 };
const ME = { name: 'Hetu', version: '1.0.0' },
  NAME = /^[A-Za-z0-9_./-]{1,128}$/,
  SESSION = /^[\x21-\x7e]{1,512}$/;
const about = {
  'io.modelcontextprotocol/protocolVersion': NOW,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': ME,
};

/** headers(app, { fresh }): the sign-in of an app, for this request only. */
export function makeAppMcp({ net, headers }) {
  const ways = new Map(); // app id → { version, session }. In memory: after a restart it's found out again.
  let n = 0;

  async function post(app, way, message, { signal, fresh = false } = {}) {
    const modern = way.version === NOW,
      id = message.id,
      answers = (text) => {
        try {
          const m = JSON.parse(text);
          return m?.id === id && ('result' in m || 'error' in m) ? m : null;
        } catch {
          return null;
        }
      };
    const sign = await headers(app, { fresh });
    const r = await net
      .ask(app.url, {
        method: 'POST',
        signal,
        enough: (text) => !!answers(text),
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(way.version && message.method !== 'initialize' ? { 'mcp-protocol-version': way.version } : {}),
          ...(modern
            ? { 'mcp-method': message.method, ...(message.params?.name ? { 'mcp-name': message.params.name } : {}) }
            : {}),
          ...(way.session ? { 'mcp-session-id': way.session } : {}),
          ...sign,
        },
        body: JSON.stringify(modern ? { ...message, params: { ...message.params, _meta: about } } : message),
      })
      .catch((err) => {
        throw Object.assign(err, { lost: true }); // it may have arrived
      });
    if (r.status === 401) {
      if (!fresh && app.how === 'signin') return post(app, way, message, { signal, fresh: true });
      throw new AppTrouble('The app didn’t take Hetu’s sign-in.', { signIn: true });
    }
    if (r.status === 403) throw new AppTrouble('The app doesn’t allow that with this sign-in.');
    if (r.status >= 300 && r.status < 400)
      throw new AppTrouble('The app sent Hetu on to another address, and Hetu doesn’t follow.');
    if (r.status === 429) throw new AppTrouble('The app is getting too much just now. Try again later.');
    return { r, said: answers(r.text) ?? r.events.map(answers).find(Boolean) ?? null };
  }
  const ask = (method, params) => ({ jsonrpc: '2.0', id: ++n, method, params });

  /** Opens a session the older way. */
  async function open(app, signal) {
    const way = { version: OLDER[0], session: '' },
      { r, said } = await post(
        app,
        way,
        ask('initialize', { protocolVersion: OLDER[0], capabilities: {}, clientInfo: ME }),
        { signal },
      ),
      version = said?.result?.protocolVersion,
      session = r.headers['mcp-session-id'];
    if (!OLDER.includes(version)) throw new AppTrouble('That address doesn’t speak MCP in a way Hetu knows.');
    if (session !== undefined && !SESSION.test(session)) throw new AppTrouble('The app’s answer can’t be read.');
    const its = { version, session: session ?? '' };
    await net.ask(app.url, {
      method: 'POST',
      signal,
      enough: () => true,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': version,
        ...(its.session ? { 'mcp-session-id': its.session } : {}),
        ...(await headers(app, {})),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    ways.set(app.id, its);
    return its;
  }
  /** One request, in the way this app speaks. A request the app didn't know the session of wasn't done, so it's sent once more, unless it's to be sent once. */
  async function request(app, method, params, signal, once = false) {
    let way = ways.get(app.id);
    if (!way) {
      // Finding out is always by asking for the tools, which does nothing, never by using one.
      let said;
      try {
        const first = await post(app, { version: NOW }, ask('tools/list', {}), { signal });
        said = first.said;
        if (first.r.status === 200 && said?.result) ways.set(app.id, (way = { version: NOW }));
        else way = await open(app, signal);
      } catch (err) {
        throw Object.assign(err, { lost: false }); // the request itself wasn't sent yet
      }
      if (method === 'tools/list' && !params.cursor && way.version === NOW) return said.result;
    }
    let { r, said } = await post(app, way, ask(method, params), { signal });
    if (r.status === 404 && way.session) {
      ways.delete(app.id);
      if (once) throw new AppTrouble('The app had closed the connection, so nothing was done. Use it again.');
      ({ r, said } = await post(app, await open(app, signal), ask(method, params), { signal }));
    }
    if (said?.error) {
      ways.delete(app.id);
      throw new AppTrouble('The app answered with an error.', { said: clean(said.error?.message, 500) });
    }
    if (r.status !== 200 || !said?.result || typeof said.result !== 'object')
      throw new AppTrouble(
        r.status >= 500 ? 'The app has trouble of its own. Try again later.' : 'The app’s answer can’t be read.',
        { lost: r.status >= 500 || r.status === 200 },
      );
    return said.result;
  }

  /** The app's tools as it describes them. What's too long or oddly named is left out, and counted. */
  async function list(app, { signal } = {}) {
    const all = new Map();
    let left = 0,
      cursor;
    for (let page = 0; page < MOST.pages; page++) {
      const r = await request(app, 'tools/list', cursor ? { cursor } : {}, signal);
      for (const t of Array.isArray(r.tools) ? r.tools : []) {
        const fine =
          t &&
          typeof t === 'object' &&
          typeof t.name === 'string' &&
          NAME.test(t.name) &&
          !all.has(t.name) &&
          all.size < MOST.tools &&
          String(t.description ?? '').length <= 8 * MOST.about &&
          JSON.stringify([t.inputSchema, t.annotations, t.outputSchema]).length <= 4 * MOST.schema &&
          JSON.stringify(t.inputSchema ?? {}).length <= MOST.schema;
        if (fine) all.set(t.name, t);
        else left++;
      }
      cursor = typeof r.nextCursor === 'string' && r.nextCursor.length < 2000 ? r.nextCursor : '';
      if (!cursor) break;
    }
    return { tools: [...all.values()], left };
  }
  /** Use a tool. Only text comes through. gives: what goes on of the answer, where that's not all of it (app-checked.js). once: it changes something, so it's never sent twice, except when the app turned the sign-in away before doing anything. */
  async function use(app, name, input, { signal, once = false, gives = null, most = MOST.answer } = {}) {
    const r = await request(app, 'tools/call', { name, arguments: input }, signal, once);
    if (r.resultType && r.resultType !== 'complete')
      throw new AppTrouble('The app wants to ask something first, and Hetu doesn’t pass that on.');
    const parts = Array.isArray(r.content) ? r.content : [],
      texts = parts.filter((p) => p?.type === 'text' && typeof p.text === 'string').map((p) => p.text),
      failed = r.isError === true;
    let whole = texts.length ? texts.join('\n\n') : r.structuredContent ? JSON.stringify(r.structuredContent) : '';
    if (gives && failed)
      whole = whole.slice(0, 300); // why it didn't work, and nothing long
    else if (gives)
      try {
        whole = sifted(r, gives);
      } catch (err) {
        throw Object.assign(err, { lost: once }); // the change was made, though what came back can't be read
      }
    return {
      text: clean(whole, most, true),
      ...(whole.length > most ? { cut: true } : {}),
      ...(!gives && parts.length > texts.length ? { left: parts.length - texts.length } : {}),
      ...(failed ? { failed } : {}),
    };
  }
  const forget = (id) => ways.delete(id);
  return { list, use, forget };
}
