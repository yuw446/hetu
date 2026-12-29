// What Hetu's sign-in service reads from the programs beside it: a note from pieces, and what's new from the graph.

/** How a Semantic card reads a note: from the pieces service, as that person. Null when it can't be read. gone: what to answer when there's no such note any more. */
export const noteReader =
  (pieces, fetchImpl = fetch, gone = null) =>
  async (email, id) => {
    if (!pieces) return null;
    const r = await fetchImpl(`${pieces.url}/desk/notes/${id}`, {
      headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': email },
      signal: AbortSignal.timeout(10000),
    });
    return r.ok ? (await r.json()).note : r.status === 404 ? gone : null;
  };

/** The bytes of a file in one of this person's notes, for a File card that's shown to friends (friends/results.js). Null when it's larger than `most`, or can't be read. */
export const fileReader =
  (pieces, fetchImpl = fetch) =>
  async (email, id, most) => {
    if (!pieces) return null;
    const r = await fetchImpl(`${pieces.url}/desk/files/${id}`, {
      headers: { authorization: `Bearer ${pieces.token}`, 'x-pieces-email': email },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok || !r.body || Number(r.headers.get('content-length')) > most) {
      await r.body?.cancel();
      return null;
    }
    // Where its size is known it goes straight to its place: a large one isn't in memory twice.
    const size = Number(r.headers.get('content-length')) || 0,
      whole = size && !r.headers.get('content-encoding') ? Buffer.alloc(size) : null,
      all = [];
    let n = 0;
    for await (const piece of r.body) {
      if (n + piece.length > (whole ? size : most)) return null;
      if (whole) whole.set(piece, n);
      else all.push(piece);
      n += piece.length;
    }
    if (whole) return n === size ? whole : null;
    return Buffer.concat(all);
  };

/** How a change to a note that a chat's agent suggested gets into it (agents/note-offers.js): the pieces service's 'edit' or 'restore', as that person. Null without that service. */
export const noteEditor = (pieces, fetchImpl = fetch) =>
  pieces &&
  (async (email, id, act, body) => {
    const r = await fetchImpl(`${pieces.url}/desk/notes/${id}/${act}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${pieces.token}`,
        'x-pieces-email': email,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    return { ...(await r.json().catch(() => ({}))), status: r.status };
  });

/** A new, empty note of this person's, for a card that a friend adds (friends/doing.js): its id. Null without that service. */
export const noteMaker = (pieces, fetchImpl = fetch) =>
  pieces &&
  (async (email) => {
    const r = await fetchImpl(`${pieces.url}/desk/notes`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${pieces.token}`,
        'x-pieces-email': email,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title: 'Untitled note', body: '' }),
      signal: AbortSignal.timeout(10000),
    });
    return r.ok ? (await r.json()).note.id : null;
  });

/** Hetu's graph on this server, and what it knows this service by: { url, token }, or null. */
export const graphAt = (cfg) => {
  const token = String(cfg.ADMIN_TOKEN || '').trim();
  return token ? { url: String(cfg.GRAPH_URL || 'http://127.0.0.1:8792').replace(/\/$/, ''), token } : null;
};
/** Hetu's own code, from the graph, which has it packed (../../../src/code/). ask({ find, in, file, from_line, lines }) answers what hetu_code does, or { problem }. */
export const codeReader = (cfg, fetchImpl = fetch) => {
  const at = graphAt(cfg);
  return at
    ? async (ask) => {
        const r = await fetchImpl(`${at.url}/api/code`, {
          method: 'POST',
          headers: { authorization: `Bearer ${at.token}`, 'content-type': 'application/json' },
          body: JSON.stringify(ask),
          signal: AbortSignal.timeout(20_000),
        }).catch(() => null);
        const got = await r?.json().catch(() => null);
        if (r?.ok && got) return got;
        return { problem: (r && [400, 404].includes(r.status) && got?.error) || 'Hetu’s code can’t be read now.' };
      }
    : null;
};
/** What Fran's apps added after a time, from Hetu's graph on this server. It pulls from the apps first if its copy is over 3 minutes old. */
export const newsReader = (cfg, fetchImpl = fetch) => {
  const token = String(cfg.ADMIN_TOKEN || '').trim(),
    base = String(cfg.GRAPH_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
  return token
    ? async (since, type) => {
        const r = await fetchImpl(
          `${base}/api/new?fresh=3&type=${encodeURIComponent(type)}&since=${encodeURIComponent(new Date(since).toISOString())}`,
          { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000) },
        );
        if (!r.ok) throw new Error(`the graph answered ${r.status}`);
        return (await r.json()).nodes;
      }
    : null;
};
