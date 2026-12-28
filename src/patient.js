// Asking a neighbour on this server that may be starting anew. An update starts each of Hetu's programs again, one after the other, so for a moment the
// graph runs and the sign-in doesn't. An agent's call waits that moment out instead of failing.
export const PATIENCE = 15_000;
const STEP = 200;

/** Whether nothing was listening there, so that nothing of the request arrived: only then may it be sent once more. */
export const unsent = (err) => err?.cause?.code === 'ECONNREFUSED';

/** fetch, but while nothing listens at the address it tries again, for wait ms at most. timeout: how long each try may take, instead of a signal. */
export function patient(fetchImpl = fetch, { wait = PATIENCE } = {}) {
  return async (url, { timeout, ...options } = {}) => {
    const end = Date.now() + wait;
    for (;;) {
      try {
        return await fetchImpl(url, { ...options, ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}) });
      } catch (err) {
        if (!unsent(err) || Date.now() + STEP > end) throw err;
        await new Promise((go) => setTimeout(go, STEP));
      }
    }
  };
}
