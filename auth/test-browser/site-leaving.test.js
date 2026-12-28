// Links on a public website (src/site/leave.js), on the page as it's sent, sandbox and all: a new tab without a hold on the page, and a question first when the card says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SITES_HEADERS, buildCard, buildPage } from '../src/cards/site.js';
import { inWindow } from '../src/cards/site-preview.js';
import { openDesk, playwright } from './open.js';

const LINKS = (own, other) => `<canvas id="view" width="320" height="100"></canvas>
<p id="hands" style="position:fixed;top:8px;left:8px;z-index:9"><a id="other" href="${other}">other</a> <a id="own" href="${own}">own</a> <button id="code">code</button></p>
<script>const view = document.getElementById('view');
  document.getElementById('hands').addEventListener('click', (e) => e.stopPropagation());
  document.getElementById('code').addEventListener('click', () => { document.getElementById('code').textContent = String(window.open('${other}')); });
  const tick = () => { hetu.send('video', view); requestAnimationFrame(tick); };
  tick();</script>`;

/** The page at localhost, with another site at 127.0.0.1. */
async function start(t, warn, options = {}) {
  const landed = [];
  let page = '';
  const server = http.createServer((q, r) => {
    if (q.url === '/') {
      r.writeHead(200, SITES_HEADERS);
      return r.end(page);
    }
    if (q.url === '/framed') {
      r.writeHead(200, inWindow(SITES_HEADERS));
      return r.end(page);
    }
    r.writeHead(200, { 'Content-Type': 'text/html' });
    if (q.url === '/desk')
      return r.end('<iframe sandbox="allow-scripts" src="/framed" style="width:380px;height:560px"></iframe>');
    if (q.url.startsWith('/there')) landed.push({ to: q.url, from: q.headers.referer ?? null });
    r.end('<title>there</title><script>try { localStorage.x = 1; document.title = "kept"; } catch {}</script>');
  });
  await new Promise((done) => {
    server.listen(0, done);
  });
  t.after(() => server.close());
  const { port } = server.address(),
    own = `http://localhost:${port}/there/own`,
    other = `http://127.0.0.1:${port}/there/other`,
    texts = {
      page: [
        {
          title: '',
          text: JSON.stringify({ kind: 'page', label: '', links: [{ text: 'foot', url: 'https://x.example/' }] }),
        },
      ],
    };
  page = options.card
    ? buildCard(
        {
          framed: `<meta charset="utf-8"><a id="other" target="_top" href="${other}">other</a>`,
          code: '',
          saved: null,
          texts: {},
        },
        'T',
      )
    : buildPage(
        [{ name: 'A', code: LINKS(own, other), saved: null, texts, takes: '', gives: 'video' }],
        [],
        [],
        'T',
        null,
        [],
        null,
        { warn, home: 'localhost' },
      );
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const c = await b.newContext({ viewport: { width: 400, height: 600 } }),
    p = await c.newPage(),
    errors = [];
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${port}/${options.framed ? 'desk' : ''}`);
  const in_ = options.framed ? p.frameLocator('iframe') : p;
  await in_.locator('#other').waitFor();
  const tab = async (press) => {
    const [n] = await Promise.all([c.waitForEvent('page'), press()]);
    await n.waitForLoadState();
    return n;
  };
  return { p, c, in_, box: in_.locator('#leave'), tab, landed, errors, own, other };
}
const settle = (p) => p.waitForTimeout(650); // a press right after the question comes doesn't count

test('it asks before another site, not before one’s own, and the new tab is a page of its own', async (t) => {
  const { p, c, box, tab, landed, errors } = await start(t, 'away');
  let n = await tab(() => p.locator('#own').click());
  assert.match(n.url(), /there\/own/);
  await n.close();
  await p.locator('#other').click();
  await box.waitFor();
  assert.match(await box.innerText(), /another site\s+127\.0\.0\.1:\d+\/there\/other\s+It opens in a new tab/);
  await box.getByRole('link', { name: 'Open' }).click({ delay: 0 });
  assert.equal(c.pages().length, 1, 'a double click on the link answers nothing');
  await settle(p);
  n = await tab(() => box.getByRole('link', { name: 'Open' }).click());
  assert.equal(await n.title(), 'kept', 'it isn’t in the page’s sandbox');
  assert.equal(await n.evaluate(() => window.opener), null);
  assert.equal(landed.at(-1).from, null, 'nor told where it came from');
  await box.waitFor({ state: 'hidden' });
  assert.match(p.url(), /localhost:\d+\/$/, 'the page stays');
  assert.deepEqual(errors, []);
});

test('Stay here, Escape and a press beside it stay, and the keyboard can open it', async (t) => {
  const { p, c, box, tab } = await start(t, 'all');
  for (const leave of [
    () => box.getByRole('button', { name: 'Stay here' }).click(),
    () => p.keyboard.press('Escape'),
    () => p.mouse.click(5, 5),
  ]) {
    await p.locator('#own').click();
    await box.getByText('This link opens another page').waitFor();
    await settle(p);
    await leave();
    await box.waitFor({ state: 'hidden' });
  }
  assert.equal(c.pages().length, 1);
  await p.locator('#own').focus();
  await p.keyboard.press('Enter');
  await box.waitFor();
  await settle(p);
  const n = await tab(() => p.keyboard.press('Enter'));
  assert.match(n.url(), /there\/own/);
});

test('never asks: a new tab at once, also from a card’s own code, which gets no hold on it', async (t) => {
  const { p, box, tab } = await start(t, 'never');
  await (await tab(() => p.locator('#other').click())).close();
  await (await tab(() => p.locator('#code').click())).close();
  assert.equal(await p.locator('#code').innerText(), 'null');
  assert.equal(await box.count(), 0);
});

test('an email link is left as it is: no question, no new tab, and nothing stops it', async (t) => {
  const { p, c, box, errors } = await start(t, 'all'),
    told = p.waitForEvent('console', (m) => m.text().startsWith('mail '));
  await p.evaluate(() => {
    const a = document.createElement('a');
    a.id = 'mail';
    a.href = 'mailto:someone@example.com';
    a.textContent = 'mail';
    a.style.cssText = 'position:fixed;top:60px;left:8px;z-index:9';
    document.body.append(a);
    window.addEventListener('click', (e) => {
      console.log('mail', JSON.stringify([e.defaultPrevented, a.target, a.rel, !!document.getElementById('leave')]));
    });
  });
  await p.locator('#mail').click();
  assert.equal((await told).text(), 'mail [false,"","",false]');
  await p.waitForTimeout(400);
  assert.match(p.url(), /localhost:\d+\/$/, 'the page stays');
  assert.equal(await box.count(), 0);
  assert.equal(c.pages().length, 1);
  assert.deepEqual(errors, []);
});

test('a card’s own code is asked about as a link is, and so is the middle button', async (t) => {
  const { p, c, box } = await start(t, 'away');
  await p.locator('#code').click();
  await box.waitFor();
  await settle(p);
  await p.evaluate(() => document.querySelector('#leave a').click());
  await p.waitForTimeout(200);
  assert.ok(await box.isVisible(), 'a press made by code answers nothing');
  await p.keyboard.press('Escape');
  await box.waitFor({ state: 'hidden' });
  await p.locator('#other').click({ button: 'middle' });
  await box.waitFor();
  assert.equal(c.pages().length, 1);
});

test('the preview opens nothing, and says so', async (t) => {
  const { p, c, in_, box } = await start(t, 'away', { framed: true });
  await in_.locator('#own').click();
  await box.getByText('The preview opens no links').waitFor();
  await settle(p);
  await box.getByRole('button', { name: 'Close' }).click();
  await in_.locator('#other').click();
  await settle(p);
  await box.getByRole('link', { name: 'Open' }).click();
  await box.getByText('The preview opens no links').waitFor();
  assert.equal(c.pages().length, 1);
});

test('a card that is the page itself opens a new tab, whatever its link asks for', async (t) => {
  const { p, tab } = await start(t, 'never', { card: true });
  const n = await tab(() => p.locator('#other').click());
  assert.match(n.url(), /there\/other/);
  assert.match(p.url(), /localhost:\d+\/$/);
});

test('the link button on the Website card sets it, and one undo takes it back', async (t) => {
  const { page, saved, errors } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', x: 0, y: 0, w: 480, h: 360 }], cables: [] }]],
    { env: () => ({ SITES_HOST: 'hetu.example.com' }) },
  );
  const now = async () => (await saved('b')).layout.panes[0].leaving,
    until = async (v) => {
      for (let i = 0; i < 60 && (await now()) !== v; i++) await page.waitForTimeout(100);
      assert.equal(await now(), v);
    };
  await page.locator('.tab[data-board="b"]').first().click();
  await page.getByRole('button', { name: 'When links ask first' }).click();
  await page.getByRole('menuitemradio', { name: 'Before every link' }).click();
  await until('all');
  await page.getByRole('button', { name: 'When links ask first' }).click();
  assert.equal(
    await page.getByRole('menuitemradio', { name: 'Before every link' }).getAttribute('aria-checked'),
    'true',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await until(undefined);
  assert.deepEqual(errors, []);
});
