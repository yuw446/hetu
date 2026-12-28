// How a published website works, and how a card is set, asked in the board's panel (src/agents/websites.js, settings-told.js): Fran's own question about
// Neotype Lab, on a small copy of it. With PICTURES=<folder> it leaves pictures there, and SIZE=<width>x<height> and DARK=1 say how.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const [width, height] = (process.env.SIZE || '1440x900').split('x').map(Number);
const V = { name: 'video', type: 'video' },
  T = { name: 'colors', type: 'text' };
const PALETTE = `<style>body{margin:0;display:flex;height:100vh}i{flex:1}</style><i style="background:#e4572e"></i><i style="background:#17bebb"></i><i style="background:#ffc914"></i>
<script>hetu.on('next', () => hetu.send('colors', 'teal'));</script>`;
const LETTERS = `<style>body{margin:0;display:grid;place-items:center;height:100vh}</style><canvas id="view" width="240" height="120"></canvas><script>
const view = document.getElementById('view'), pen = view.getContext('2d'); let color = '#e4572e';
hetu.on('colors', (v) => { color = v; });
(function draw() { pen.fillStyle = color; pen.fillRect(0, 0, 240, 120); hetu.send('video', view); requestAnimationFrame(draw); })();</script>`;

test('how does the click work on the published site?', async (t) => {
  const d = await openWithMac(t, [['lab', 'Neotype Lab', { panes: [], cables: [] }]], {
      scale: 2,
      passkey: true,
      viewport: { width, height },
      env: () => ({ SITES_HOST: 'hetu.example.com' }),
    }),
    { page, say, use, next } = d,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DARK) await page.emulateMedia({ colorScheme: 'dark' });
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    if (process.env.DARK) await page.evaluate(() => (document.documentElement.dataset.scheme = 'dark'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const make = async (name, code, y, more) => {
    const got = await d.agent('artifact_make', { about: name, name, code, board: 'lab', at: { x: 0, y }, ...more });
    assert.ok(got.card, JSON.stringify(got));
    return got.card;
  };
  const palette = await make('Palette', PALETTE, 0, { inlets: [{ name: 'next', type: 'trigger' }], outlets: [T] }),
    letters = await make('Letters', LETTERS, 320, {
      inlets: [T],
      outlets: [V],
      cords: [{ from: palette, out: 'colors', to: 'this', in: 'colors' }],
    });
  await page.reload();
  await tab(page, 'lab').click();
  await card(page, letters).waitFor();
  // The cards from an agent are opened first, as Fran did before putting one online.
  for (let n = 0; n < 2; n++)
    await page
      .getByRole('button', { name: 'Run it' })
      .first()
      .click({ timeout: 3000 })
      .catch(() => {});
  const call = (method, at, body) =>
    page.evaluate(
      async ([m, p, b]) => {
        const r = await fetch(p, {
          method: m,
          ...(b ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}),
        });
        return r.json();
      },
      [method, at, body],
    );
  const look = await until(
    'it can go online',
    () => call('GET', `/desk/api/site?card=${letters}&name=lab`),
    (x) => x.hash && !x.no,
  );
  // Putting a page online asks that it's Fran, with their passkey, as from its window.
  const no = await page.evaluate(async (hash) => {
    const { usePasskey } = await import('/desk/settings/check.js');
    return usePasskey('publish', hash);
  }, look.hash);
  assert.ok(!no, no);
  const online = await call('POST', '/desk/api/site/online', { card: letters, name: 'lab', hash: look.hash });
  assert.equal(online.error, undefined, JSON.stringify(online));

  await page.locator('.board-talk').click();
  const panel = page.locator('.board-panel'),
    field = panel.locator('.chat-field');
  await field.fill('how does the click to change color work on the published site?');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  assert.match(job.request.words, /"website":"lab"/);
  const got = JSON.parse((await use(job, 'card_read', { website: 'lab' })).result.content[0].text);
  assert.match(JSON.stringify(got), /Palette/);
  await say(
    job,
    {
      text: `A click anywhere on the page sets off its own copy of [[card:${palette}]], which gives the next colors to [[card:${letters}]]. Nothing on your board changes by it.`,
      new: true,
    },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await panel.getByText('A click anywhere').waitFor();
  await panel.locator('.talk-roll button').last().click();
  await panel.getByText('Looked at the website').last().waitFor();
  await shot('1-website');

  // An AI without tools: how a card is set goes along once it's pointed at, and the panel says so.
  await page.route('**/desk/api/xray?board=*', async (r) => {
    const res = await r.fetch(),
      j = await res.json();
    j.minds.find((m) => !m.looks).ready = true;
    await r.fulfill({ response: res, json: j });
  });
  await panel.getByRole('button', { name: 'Close' }).first().click();
  await page.locator('.board-talk').click();
  await panel.getByRole('button', { name: 'Who answers in this chat' }).click();
  await page.getByRole('menuitem', { name: 'Another AI' }).click();
  await page.locator('.ctx [role="menuitemradio"]:not([disabled])').last().click();
  const other = page.locator('.xray:not(.board-panel)');
  await other.waitFor();
  const note = other.locator('.xray-note');
  assert.doesNotMatch(await note.textContent(), /goes along/);
  await shot('2-another');
  await card(page, palette).click({ position: { x: 60, y: 60 } });
  await until(
    'it says what goes along',
    () => note.textContent(),
    (x) => x.startsWith('How the card is set goes along with your question.'),
  );
  await shot('3-pointed');
  assert.deepEqual(errors, []);
});
