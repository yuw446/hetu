// Data sources: the plumbing Invento, erb, the garden, the pieces service and the to-do app each built their own
// copy of. A data source is an app with records of its own (items, herbs, notes) that Hetu links in its graph and
// offers to Claude.
//
//  - graphDoor(): who may use the two doors Hetu's graph uses, /export/graph and /mcp. Only from the same server
//    (never through nginx, which always sets X-Forwarded-For), only with that door's own long token.
//  - exportEnvelope(): the shape every /export/graph answer starts with.
//  - makeToolServer(): a small MCP server (JSON-RPC over HTTP, stateless, JSON answers) from a list of tools, each
//    described once with the function that runs it.
import { sameSecret } from './hetu.js';

/**
 * May this request use a door of Hetu's? 'ok', or the status to answer: 404 when the door is off (its token is
 * shorter than 32 characters) or the request came through nginx, 401 for a wrong or missing token.
 * headers: Node's req.headers. token: that door's own token from .env.
 */
export function graphDoor(headers, { token }) {
  const t = String(token || '').trim();
  if (t.length < 32 || headers?.['x-forwarded-for']) return 404;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(String(headers?.authorization || ''));
  return m && sameSecret(m[1], t) ? 'ok' : 401;
}

/** The start of every /export/graph answer: { app, base_url, exported_at, ...records }. */
export function exportEnvelope({ app, baseUrl, now = Date.now }, records = {}) {
  return { app: String(app), base_url: String(baseUrl || '').replace(/\/+$/, ''), exported_at: new Date(now()).toISOString(), ...records };
}

/** An error whose message Claude should see as it is (a missing piece, a bad argument). Anything else is logged. */
export class ToolError extends Error {}

export const PROTOCOL = '2025-06-18';

/**
 * tools: [{ name, description, inputSchema, annotations?, run(args) }]. run may be async; what it returns is sent
 * as both text and structured content. Throw ToolError for an answer Claude should read; anything else becomes
 * "Something went wrong in <title>." and is logged.
 */
export function makeToolServer({ name, title = name, version = '1.0.0', tools, log = console }) {
  const byName = new Map();
  for (const t of tools) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(t.name) || byName.has(t.name)) throw new Error(`bad or repeated tool name: ${t.name}`);
    if (typeof t.run !== 'function') throw new Error(`tool ${t.name} has no run()`);
    byName.set(t.name, t);
  }
  const list = tools.map(({ run, ...t }) => ({ inputSchema: { type: 'object', properties: {} }, ...t }));

  async function one(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
    const note = msg.id === undefined || msg.id === null;
    const ok = (result) => (note ? null : { jsonrpc: '2.0', id: msg.id, result });
    const err = (code, message) => (note ? null : { jsonrpc: '2.0', id: msg.id, error: { code, message } });
    switch (msg.method) {
      case 'initialize': return ok({ protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name, title, version } });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: list });
      case 'tools/call': {
        const p = msg.params || {};
        const tool = byName.get(p.name);
        if (!tool) return err(-32602, `Unknown tool ${p.name}`);
        const args = p.arguments && typeof p.arguments === 'object' && !Array.isArray(p.arguments) ? p.arguments : {};
        try {
          const out = await tool.run(args);
          return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out });
        } catch (e) {
          if (e instanceof ToolError) return ok({ content: [{ type: 'text', text: e.message }], isError: true });
          log?.error?.(e);
          return ok({ content: [{ type: 'text', text: `Something went wrong in ${title}.` }], isError: true });
        }
      }
      default:
        if (msg.method.startsWith('notifications/')) return null;
        return err(-32601, `Method not found: ${msg.method}`);
    }
  }

  /** One JSON-RPC message or a batch. Null when nothing needs answering (only notifications): answer 202. */
  async function handle(body) {
    if (Array.isArray(body)) { const out = (await Promise.all(body.map(one))).filter(Boolean); return out.length ? out : null; }
    return one(body);
  }
  return { handle, tools: list };
}
