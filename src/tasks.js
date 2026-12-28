// The to-do app's sync, for the Tasks cards on Fran's desk: what changed since, and changes to save. The app takes the relay's token for it,
// the one its tools for Claude already need, and does it as the same person.
export const makeTasks = (cfg, fetchImpl) => syncOf(cfg.TODO_URL, cfg.TODO_RELAY_TOKEN, fetchImpl);
/** The thought garden's, for the Garden cards. It works the same way. */
export const makeThoughts = (cfg, fetchImpl) => syncOf(cfg.GARDEN_URL, cfg.GARDEN_RELAY_TOKEN, fetchImpl);

function syncOf(address, secret, fetchImpl = fetch) {
  const base = String(address || '').replace(/\/$/, ''),
    token = String(secret || '').trim();
  if (!base || !token) return null;
  /** { status, body }: the app's own answer. It throws when there's none. */
  async function ask(query, more = {}) {
    const r = await fetchImpl(`${base}/export/sync${query}`, {
      ...more,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
  return {
    since: (at) => ask(`?since=${at}`),
    save: (docs) => ask('', { method: 'POST', body: JSON.stringify({ docs }) }),
  };
}
