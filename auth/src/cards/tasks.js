// The to-do app's tasks for Tasks cards (desk/cards/tasks.js). The graph service on this server knows the to-do app and has its token; this
// passes a page's sync on to it and keeps nothing. They're Fran's, so only Fran gets here, and no other owner (`holdsApps` in core.js). The garden's thoughts, for Garden
// cards (desk/cards/garden.js), come and go the same way.

/** One request: nginx and the server let 64 KB through. */
const MAX_DOCS = 500;

/** Asks the graph on this server, or null when the two don't know each other. path: the graph's address for it. app and what: how messages call them. */
export function makeTasks(cfg, fetchImpl = fetch, { path: at = 'tasks', app = 'The to-do app', what = 'tasks' } = {}) {
  const token = String(cfg.ADMIN_TOKEN || '').trim(),
    url = `${String(cfg.GRAPH_URL || 'http://127.0.0.1:8792').replace(/\/$/, '')}/api/${at}`;
  if (!token) return null;
  async function ask(path, more = {}) {
    let r, body;
    try {
      r = await fetchImpl(`${url}${path}`, {
        ...more,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      body = await r.json();
      if (r.ok && !Array.isArray(body?.docs)) throw new Error('not a sync'); // a page of something else in between
    } catch {
      return { status: 502, error: `${app} isn’t answering.` };
    }
    if ([400, 413].includes(r.status)) return { status: r.status, error: `${app} can’t take that change.` }; // it never will: the card stops sending it
    return r.ok
      ? { status: 200, ...body }
      : {
          status: r.status === 404 ? 404 : 502,
          error: r.status === 404 ? `${app} isn’t set up for this yet.` : `${app} isn’t answering.`,
        };
  }
  return {
    /** What changed since: { docs, now, tz, base_url }. now is what to ask from the next time. */
    since: (at) => ask(`?since=${Math.max(0, Math.floor(Number(at)) || 0)}`),
    /** Save changes. The later one wins, and the answer is what's kept now. */
    async save(docs) {
      if (
        !Array.isArray(docs) ||
        !docs.length ||
        docs.length > MAX_DOCS ||
        docs.some((d) => !d || typeof d !== 'object')
      )
        return { status: 400, error: `Send the ${what} that changed.` };
      return ask('', { method: 'POST', body: JSON.stringify({ docs }) });
    },
  };
}
/** The thought garden's thoughts, the same way. */
export const makeThoughts = (cfg, fetchImpl = fetch) =>
  makeTasks(cfg, fetchImpl, { path: 'garden', app: 'The garden', what: 'thoughts' });
