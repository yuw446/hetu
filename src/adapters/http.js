// Fetch an app's graph export: GET <base>/export/graph with the app's read token.
/** The app answered that this token or person may not read it (401, 403, 404): the graph drops that app's copy. */
export class AccessGone extends Error {}

export async function fetchExport({ name, baseUrl, token, timeoutMs = 20000 }, fetchImpl = fetch) {
  if (!baseUrl || !token) throw new Error(`${name}: set its URL and token in .env`);
  const url = `${baseUrl.replace(/\/$/, '')}/export/graph`;
  const res = await fetchImpl(url, {
    headers: { authorization: `Bearer ${String(token).trim()}`, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if ([401, 403, 404].includes(res.status))
    throw new AccessGone(`${name}: ${url} answered ${res.status}, so its data was taken out of the graph`);
  if (!res.ok) throw new Error(`${name}: ${url} answered ${res.status}`);
  const body = await res.json();
  if (!body || typeof body !== 'object') throw new Error(`${name}: the export was not JSON`);
  return body;
}
