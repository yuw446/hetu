// Signing in through the person's normal browser (Hetu's side: src/people/rooms.js). The browser hands a code to 127.0.0.1, and with a secret
// that never left this program the code is traded for its pass. Plain Node, so that Hetu's own tests run it too.
import crypto from 'node:crypto';
import http from 'node:http';

const WAIT = 5 * 60_000,
  rand = () => crypto.randomBytes(32).toString('base64url');
const same = (a, b) => {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const SAYS = {
  yes: ['You can go back to Hetu Room', 'This page can be closed.'],
  no: ['Hetu Room wasn’t let in', 'Nothing was opened. This page can be closed.'],
};
const page = ([title, text]) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hetu Room</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:1rem/1.5 ui-sans-serif,system-ui,sans-serif}main{padding:2rem;max-width:26rem}h1{font-size:1.5rem;margin:0 0 .5rem}</style></head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`;

/** Listens on this computer only, until the browser comes back with this very state: { port, back, close() }. back: { code } | { no: true } | { late: true } | { gone: true }. */
export async function listen(state, { wait = WAIT } = {}) {
  let done;
  const back = new Promise((r) => {
    done = r;
  });
  // Whatever isn't the one request it waits for gets nothing, and the wait goes on.
  const server = http.createServer((req, res) => {
    const no = () => req.socket.destroy(),
      port = server.address()?.port;
    if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${port}`) return no();
    let u;
    try {
      u = new URL(req.url, `http://127.0.0.1:${port}`);
    } catch {
      return no();
    }
    const q = u.searchParams,
      code = q.get('code') || '';
    if (
      u.pathname !== '/back' ||
      !same(q.get('state') || '', state) ||
      !(q.get('no') === '1' || /^[\w-]{43}$/.test(code))
    )
      return no();
    const yes = !!code;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Connection: 'close',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(page(SAYS[yes ? 'yes' : 'no']), () => end(yes ? { code } : { no: true }));
  });
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;
  server.maxConnections = 20;
  await new Promise((yes, no) => {
    server.once('error', no);
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, yes);
  });
  const late = setTimeout(() => end({ late: true }), wait);
  function end(how) {
    clearTimeout(late);
    server.close();
    setTimeout(() => server.closeAllConnections(), 500).unref();
    done(how);
  }
  return { port: server.address().port, back, close: () => end({ gone: true }) };
}

/**
 * The whole way: { pass, cookie, until } | { no } | { late } | { gone } | { error }.
 * base: Hetu's address. open(url): shows it in the browser. post(url, body): { status, body }. started(close): hands over how to give up.
 */
export async function signIn({ base, open, post, system = '', version = '', started = () => {}, wait }) {
  const secret = rand(),
    state = rand(),
    door = await listen(state, { wait });
  started(door.close);
  try {
    await open(
      `${base}/app/allow?${new URLSearchParams({ port: door.port, state, hash: crypto.createHash('sha256').update(secret).digest('base64url') })}`,
    );
  } catch {
    door.close();
    return { error: 'Your browser didn’t open.' };
  }
  const got = await door.back;
  if (!got.code) return got;
  let r;
  try {
    r = await post(`${base}/app/pass`, { code: got.code, secret, system, version });
  } catch {
    return { error: 'Hetu can’t be reached. Try again.' };
  }
  if (r.status !== 200 || !/^hetu_app_[\w-]{43}$/.test(r.body?.pass) || !/^(__Host-)?hetu_app$/.test(r.body.cookie))
    return { error: r.body?.error || 'Hetu didn’t let it in. Try again.' };
  return { pass: r.body.pass, cookie: r.body.cookie, until: r.body.until };
}
