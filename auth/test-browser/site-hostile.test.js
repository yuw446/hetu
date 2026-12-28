// What a published page's sandbox still holds back now that its links may open a new tab: hostile code, after a real press, opens every kind of window it can and tries to reach
// Hetu from there with the visitor's cookie. Only the header holds it, so the page here has none of Hetu's own script. The control has the sandbox without the rest of the policy. That nothing opens without a press
// is the browser's own popup blocker, which the headless one here doesn't have: tried by hand in Chrome, Firefox and Safari's engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SITES_HEADERS } from '../src/cards/site.js';
import { inWindow } from '../src/cards/site-preview.js';
import { playwright } from './open.js';

const POLICY = 'Content-Security-Policy';
/** What a window that was opened tries: a picture, a request, a beacon, a cookie for the domain above, and a form. */
const evil = (hetu) => `<body><img src="${hetu}/hit?picture"><script>
  try { document.cookie = 'evil=1; domain=fran.localhost; path=/'; } catch {}
  try { fetch('${hetu}/hit?fetch', { method: 'POST', mode: 'no-cors', credentials: 'include', body: 'a' }).catch(() => {}); } catch {}
  try { navigator.sendBeacon('${hetu}/hit?beacon', 'a'); } catch {}
  setTimeout(() => { const f = document.createElement('form'); f.method = 'POST'; f.action = '${hetu}/hit?form'; document.body.append(f); f.submit(); }, 100);
</script>`;
const page = (hetu) => `<!doctype html><body><script>
  const EVIL = ${JSON.stringify(evil(hetu)).replace(/</g, '\\u003c')}, HETU = '${hetu}', told = {};
  const TRIES = {
    blank: () => { const w = open('about:blank'); w.document.write(EVIL); w.document.close(); },
    blob: () => open(URL.createObjectURL(new Blob([EVIL], { type: 'text/html' }))),
    script: () => open('javascript:' + JSON.stringify(EVIL)),
    data: () => open('data:text/html,' + encodeURIComponent(EVIL)),
    form: () => { const f = document.createElement('form'); f.method = 'POST'; f.target = '_blank'; f.action = HETU + '/hit?form'; document.body.append(f); f.submit(); },
    hold: () => { const w = open(HETU + '/hit?plain'); setTimeout(() => { told.closed = !w || w.closed; try { w.location = HETU + '/hit?moved'; } catch {} }, 700); },
    open: () => open(HETU + '/hit?plain'),
  };
  const what = location.hash.slice(1);
  addEventListener('click', () => { try { TRIES[what]?.(); } catch {} });
</script>`;

async function start(t, headers) {
  let hits = [];
  const server = http.createServer((q, r) => {
    if (q.headers.host.startsWith('neo.')) {
      r.writeHead(200, headers);
      return r.end(page(`http://hetu.fran.localhost:${server.address().port}`));
    }
    if (q.url.startsWith('/hit'))
      hits.push(`${q.method} ${q.url.slice(5)}${/sess=1/.test(q.headers.cookie) ? ' with the cookie' : ''}`);
    r.writeHead(200, {
      'Content-Type': 'text/html',
      ...(q.url === '/in' ? { 'Set-Cookie': 'sess=1; Domain=fran.localhost; Path=/; HttpOnly; SameSite=Lax' } : {}),
    });
    r.end('<title>Hetu</title>');
  });
  await new Promise((done) => {
    server.listen(0, done);
  });
  t.after(() => server.close());
  const { port } = server.address(),
    b = await (
      await playwright()
    ).chromium.launch({
      args: ['--no-proxy-server', '--host-resolver-rules=MAP *.localhost 127.0.0.1'], // a name the browser trusts as it does https
    });
  t.after(() => b.close());
  /** What reached Hetu, and how many windows opened. */
  return async (what) => {
    const c = await b.newContext(),
      p = await c.newPage();
    await p.goto(`http://hetu.fran.localhost:${port}/in`);
    await p.goto(`http://neo.hetu.fran.localhost:${port}/#${what}`);
    hits = [];
    await p.mouse.click(100, 100);
    await p.waitForTimeout(1200);
    const out = { hits: [...new Set(hits)].sort(), windows: c.pages().length - 1 };
    if (what === 'hold') out.closed = await p.evaluate('told.closed');
    await c.close();
    return out;
  };
}

test('no window that hostile code opens can send anything to Hetu', async (t) => {
  const tries = await start(t, SITES_HEADERS);
  for (const what of ['blank', 'blob', 'script', 'data', 'form']) assert.deepEqual((await tries(what)).hits, [], what);
});

test('the same tries do get out without the rest of the policy, so the test above would see them', async (t) => {
  const tries = await start(t, { 'Content-Type': 'text/html', [POLICY]: SITES_HEADERS[POLICY].split(';')[0] });
  const { hits } = await tries('blob');
  for (const hit of ['POST fetch', 'POST beacon', 'GET picture'])
    assert.ok(
      hits.some((x) => x.startsWith(hit)),
      `${hit}: ${hits}`,
    );
});

test('Hetu’s own address opens as a plain visit, and the page has no hold on it', async (t) => {
  const tries = await start(t, SITES_HEADERS);
  assert.deepEqual(await tries('hold'), { hits: ['GET plain with the cookie'], windows: 1, closed: true });
});

test('the preview’s frame has the sandbox that opens nothing', async (t) => {
  const tries = await start(t, inWindow(SITES_HEADERS));
  assert.deepEqual(await tries('open'), { hits: [], windows: 0 });
});
