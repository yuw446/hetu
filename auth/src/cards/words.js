// Words in a note that stand for things: an item in Invento, a herb, a thought in the garden (desk/notes/words.js). The graph service on this
// server knows their names and what mentions each; this passes that on, and keeps the names a minute. They're the owner's alone.
import { THING_ID } from '../../desk/notes/words-rules.js';

const FRESH = 55_000;

/** read(path): the graph's answer to it, as { status, body }, or it throws. */
export function makeWords({ read, now = Date.now, log = console }) {
  let things = null,
    asked = -Infinity,
    running = null;
  async function ask() {
    asked = now();
    try {
      const r = await read('/api/words');
      if (r.status === 200) things = r.body.things;
    } catch (e) {
      log.warn?.(`names not read: ${e.message || e}`);
    }
  }
  /** Every name there is. With the graph down, those from before, or none. */
  async function all() {
    if (running || now() - asked >= FRESH)
      await (running ??= ask().finally(() => {
        running = null;
      }));
    return things ? { status: 200, things } : { status: 502, error: 'Hetu’s graph isn’t answering.' };
  }
  /** One thing, with what mentions it. */
  async function one(id) {
    if (!THING_ID.test(id || '') && !/^desk:card:[a-z0-9-]{1,40}$/.test(id || ''))
      return { status: 400, error: 'That isn’t a thing Hetu knows.' };
    try {
      const r = await read(`/api/thing?id=${encodeURIComponent(id)}`);
      return r.status === 200
        ? { status: 200, ...r.body }
        : r.status === 404
          ? { status: 404, error: 'That isn’t in Hetu any more.' }
          : { status: 502, error: 'Hetu’s graph isn’t answering.' };
    } catch (e) {
      log.warn?.(`a thing not read: ${e.message || e}`);
      return { status: 502, error: 'Hetu’s graph isn’t answering.' };
    }
  }
  return { all, one };
}

/** Asks the graph on this server, or null when the two don't know each other. */
export function wordsReader(cfg, fetchImpl = fetch) {
  const token = String(cfg.ADMIN_TOKEN || '').trim(),
    base = String(cfg.GRAPH_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
  return token
    ? async (path) => {
        const r = await fetchImpl(base + path, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(20_000),
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      }
    : null;
}
