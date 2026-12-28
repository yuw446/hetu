// A Browser card with a pretend computer behind it: what its page asks, a page that leads to another site, and what closes it (desk/cards/browser.js, page.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClients } from '../src/system/clients.js';
import { comeOn } from './mac.js';
import { ME, openDesk } from './open.js';
import { until } from './use.js';

const BOARD = [
  [
    'web',
    'Web',
    { camera: { x: 0, y: 0, scale: 1 }, panes: [{ id: 'b1', app: 'browser', x: 40, y: 40, w: 560, h: 460 }] },
  ],
];
const STEADY = 700; // ms until a press on something that just came up counts

/** The desk with a page open on the pretend computer. tell(event): something happened there. did(type): the commands of that kind it got. */
async function openPage(t, how = {}, board = BOARD) {
  let token;
  const d = await openDesk(t, board, {
      ...how,
      seed(db, desk) {
        const c = makeClients({ db });
        token = c.pair({ code: c.code(ME).code, name: 'Fran’s Mac', abilities: ['browser', 'model', 'read'] }).token;
        const { id } = db.prepare('SELECT id FROM desk_computers').get();
        desk.change(ME, 'web', (l) => {
          for (const p of l.panes) if (p.app === 'paint') p.model = `${id}/klein`;
        });
      },
    }),
    mac = await comeOn(t, d.base, token, [
      { engine: 'browser', id: 'browser', name: 'Chrome', reads: true },
      { engine: 'picture', id: 'klein', name: 'FLUX.2 klein 4B', joins: 6 },
    ]),
    { page } = d;
  await page.route('**/desk/api/page', (r) => r.fulfill({ json: { shows: false, why: 'refuses', far: 'Fran’s Mac' } }));
  await page.click('.tab[data-board="web"]');
  const where = page.locator('.web-where input');
  await where.fill('shop.example');
  await where.press('Enter');
  await page.getByRole('button', { name: 'Open on Fran’s Mac' }).click();
  const job = await mac.next(mac.jobs.length ? mac.jobs.length - 1 : 0);
  await mac.say(job, { took: true }, { ready: true });
  await mac.say(job, { event: { kind: 'at', text: 'https://shop.example/' } });
  const picture = Buffer.from(
    (
      await page.evaluate(() => {
        const c = Object.assign(document.createElement('canvas'), { width: 560, height: 380 });
        return c.toDataURL('image/jpeg');
      })
    ).split(',')[1],
    'base64',
  );
  await fetch(`${d.base}/desk/client/live/${job.job}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' },
    body: picture,
  });
  await page.locator('.web-page > img').waitFor();
  return {
    ...d,
    mac,
    tell: (event) => mac.say(job, { event }),
    did: (type) =>
      mac.more
        .filter((x) => x.type === 'do')
        .map((x) => x.do)
        .filter((x) => x.type === type || x.event?.type === type),
    stopped: () => mac.more.some((x) => x.type === 'stop' && x.job === job.job),
    state: () => page.locator('.web-page.on').count(),
  };
}

test('a list and a question come up on the card, and a press counts once they’ve been seen', async (t) => {
  const { page, tell, did, errors } = await openPage(t),
    ask = page.locator('.web-ask');
  await tell({
    kind: 'ask',
    n: 1,
    why: 'list',
    host: 'shop.example',
    choices: [{ text: 'Small' }, { text: 'Medium', no: true }, { text: '<b>Large' }],
  });
  const large = ask.getByRole('button', { name: '<b>Large' });
  await large.click();
  assert.deepEqual(did('answer'), [], 'too soon');
  assert.ok(await ask.getByRole('button', { name: 'Medium' }).isDisabled());
  assert.equal(await ask.locator('[aria-pressed="true"]').innerText(), 'Small');
  await page.waitForTimeout(STEADY);
  await large.click();
  await until(
    'the choice goes back',
    () => did('answer')[0]?.event,
    (e) => e?.n === 1 && e.pick === 2 && e.yes,
  );
  assert.ok(!(await ask.isVisible()));

  await tell({ kind: 'ask', n: 2, why: 'prompt', host: 'shop.example', text: 'Your name?', first: 'Li' });
  await ask.getByText('shop.example asks:').waitFor();
  assert.equal(await ask.getByRole('button', { name: 'Close the page' }).count(), 0);
  await page.waitForTimeout(STEADY);
  await ask.locator('input').fill('Mei');
  await ask.locator('input').press('Enter');
  await until(
    'the words go back',
    () => did('answer')[1]?.event,
    (e) => e?.text === 'Mei',
  );

  await tell({ kind: 'ask', n: 3, why: 'alert', host: 'shop.example', text: 'Again', on: true });
  await ask.getByRole('button', { name: 'Close the page' }).waitFor();
  await tell({ kind: 'asked', n: 3 });
  await until(
    'it goes when it’s over there',
    () => ask.isVisible(),
    (v) => !v,
  );
  await tell({ kind: 'said', why: 'download' });
  await page.getByText('Downloads stay off here.').waitFor();
  assert.deepEqual(errors, []);
});

test('out of sight it asks for no pictures', async (t) => {
  const { page, did } = await openPage(t),
    show = (v) => page.locator('.web-page').evaluate((e, v) => (e.style.display = v), v);
  await show('none');
  await until(
    'none are made',
    () => did('look').at(-1)?.on,
    (on) => on === false,
  );
  await show('');
  await until(
    'and again',
    () => did('look').at(-1)?.on,
    (on) => on === true,
  );
});

test('signing out in another browser closes the page at once', async (t) => {
  const { page, base, stopped, state } = await openPage(t),
    other = await page.context().browser().newContext(),
    p = await other.newPage();
  await p.goto(`${base}/login?rd=/`);
  const out = (everywhere) =>
    p.evaluate(
      (e) =>
        fetch('/logout', { method: 'POST', body: new URLSearchParams(e ? { everywhere: '1' } : {}) }).then(
          (r) => r.status,
        ),
      everywhere,
    );
  assert.equal(await out(false), 200);
  await page.waitForTimeout(200);
  assert.ok(!stopped() && (await state()), 'only that one signed out');
  await p.goto(`${base}/login?rd=/`);
  assert.equal(await out(true), 200);
  await until('it ends at the computer', stopped, Boolean);
});

test('so does Stop everything', async (t) => {
  const { page, stopped } = await openPage(t, { ai: true });
  assert.equal(
    await page.evaluate(() =>
      fetch('/desk/api/halt', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"on":true}',
      }).then((r) => r.status),
    ),
    200,
  );
  await until('it ends at the computer', stopped, Boolean);
  await page.getByText('You stopped everything, so the page was closed.').waitFor();
});

test('a page that leads to another site says where, and opens that site’s first page only', async (t) => {
  const { page, errors } = await openDesk(t, BOARD),
    ways = page.locator('.web-ways'),
    where = page.locator('.web-where input'),
    gone = [];
  await page.route('**/desk/api/page', (r) =>
    r.fulfill({ json: { shows: true, to: new URL(r.request().postDataJSON().url).hostname } }),
  );
  await page.route(/^https:\/\/[a-z0-9-]+\.example\//, (r) => {
    gone.push(r.request().url());
    const own = r.request().url().includes('shop.example');
    return r.fulfill({
      contentType: 'text/html',
      body: own ? '<script>location.href = "https://xn--pple-43d.example/steal?me=1"</script>' : 'there',
    });
  });
  await page.click('.tab[data-board="web"]');
  await where.fill('shop.example');
  await where.press('Enter');
  await ways.waitFor();
  assert.match(await page.locator('.web-says').innerText(), /leads to xn--pple-43d\.example\./);
  await ways.getByRole('button', { name: 'Open it' }).click();
  assert.ok(await ways.isVisible(), 'too soon');
  await page.waitForTimeout(STEADY);
  await ways.getByRole('button', { name: 'Open it' }).click();
  await until(
    'the first page',
    () => gone.at(-1),
    (u) => u === 'https://xn--pple-43d.example/',
  );
  assert.ok(!gone.some((u) => u.includes('steal')));
  assert.deepEqual(errors, []);
});

test('a site that didn’t say whether it may be shown can open on the computer instead', async (t) => {
  const { page } = await openDesk(t, BOARD),
    mac = page.getByRole('button', { name: 'Open on Fran’s Mac' }),
    where = page.locator('.web-where input');
  await page.route('**/desk/api/page', (r) => r.fulfill({ json: { shows: null, far: 'Fran’s Mac' } }));
  await page.route(/^https:\/\/shop\.example\//, (r) => r.fulfill({ contentType: 'text/html', body: 'there' }));
  await page.click('.tab[data-board="web"]');
  await where.waitFor();
  assert.ok(!(await mac.isVisible()));
  await where.fill('shop.example');
  await where.press('Enter');
  await mac.waitFor();
  await page.locator('.pane:has(.web-card)').screenshot({ path: process.env.SHOT || undefined });
});

test('a second offer or question, in the same place, waits as long as the first', async (t) => {
  const { page, tell, did } = await openPage(t),
    ok = page.locator('.web-ask').getByRole('button', { name: 'OK' }),
    ask = { kind: 'ask', n: 1, why: 'confirm', host: 'shop.example', text: 'Save?' };
  await tell(ask);
  await ok.waitFor();
  await page.waitForTimeout(STEADY);
  await tell({ kind: 'asked', n: 1 });
  await until(
    'it goes',
    () => ok.isVisible(),
    (v) => !v,
  );
  await tell({ ...ask, text: 'Both?' }); // the same number, as after the browser was opened anew
  await page.getByText('Both?').waitFor();
  await ok.click();
  await page.waitForTimeout(200);
  assert.deepEqual(did('answer'), [], 'too soon');
  await page.waitForTimeout(STEADY);
  await ok.click();
  await until(
    'then it counts',
    () => did('answer').length,
    (n) => n === 1,
  );
});

test('and so does a second site that a page leads to', async (t) => {
  const { page } = await openDesk(t, BOARD),
    where = page.locator('.web-where input'),
    open = page.locator('.web-ways').getByRole('button', { name: 'Open it' }),
    gone = [];
  await page.route('**/desk/api/page', (r) =>
    r.fulfill({ json: { shows: true, to: new URL(r.request().postDataJSON().url).hostname } }),
  );
  await page.route(/^https:\/\/[a-z]+\.example\//, (r) => {
    const site = new URL(r.request().url()).hostname.split('.')[0];
    gone.push(site);
    const to = { one: 'aaa', two: 'bbb' }[site];
    return r.fulfill({
      contentType: 'text/html',
      body: to ? `<script>location.href = 'https://${to}.example/'</script>` : 'there',
    });
  });
  await page.click('.tab[data-board="web"]');
  for (const [site, to] of [
    ['one', 'aaa'],
    ['two', 'bbb'],
  ]) {
    await where.fill(`${site}.example`);
    await where.press('Enter');
    await page.locator('.web-says b', { hasText: to }).waitFor();
    if (site === 'one') await page.waitForTimeout(STEADY);
  }
  await open.click();
  await page.waitForTimeout(200);
  assert.ok(!gone.includes('bbb') && (await open.isVisible()), 'too soon');
  await page.waitForTimeout(STEADY);
  await open.click();
  await until('then it counts', () => gone.includes('bbb'), Boolean);
});

test('the mouse at rest, its right button, Forward and Copy reach the page', async (t) => {
  const { page, tell, did, errors } = await openPage(t),
    box = await page.locator('.web-page > img').boundingBox(),
    menu = page.locator('.menu:visible');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  for (let i = 0; i < 20; i++) await page.mouse.move(box.x + 50 + i * 3, box.y + 60);
  await until(
    'one place is told',
    () => did('move').length,
    (n) => n === 1,
  );
  await page.mouse.click(box.x + 80, box.y + 90, { button: 'right' });
  await until(
    'the right button',
    () => did('right').length,
    (n) => n === 1,
  );
  assert.equal(did('press').length, 0);
  assert.equal(await menu.count(), 0, 'not the card’s own menu');
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  await until(
    'forward',
    () => did('go').at(-1)?.to,
    (x) => x === 'forward',
  );
  await page.mouse.click(box.x + 80, box.y + 90);
  await page.keyboard.press('Control+c');
  const { n } = await until('it asks for the words', () => did('copy')[0]?.event, Boolean);
  await tell({ kind: 'copied', n, text: 'One\ntwo' });
  await until(
    'they’re in the clipboard',
    () => page.evaluate(() => navigator.clipboard.readText()),
    (x) => x === 'One\ntwo',
  );
  await page.keyboard.press('Control+c');
  await until(
    'it asks again',
    () => did('copy').length,
    (x) => x === 2,
  );
  await tell({ kind: 'copied', n: n + 1, text: '' });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'One\ntwo', 'nothing marked: it stays');
  await page.locator('.pane:has(.web-card)').screenshot({ path: process.env.SHOT || undefined });
  assert.deepEqual(errors, []);
});

test('Take gives the page’s words and picture to the cards plugged in, and only a press does it', async (t) => {
  const board = structuredClone(BOARD);
  board[0][2].panes.push({ id: 'a1', app: 'paint', who: 'client', x: 640, y: 40, w: 336, h: 376 });
  board[0][2].v = 78;
  board[0][2].cables = [
    { from: 'b1', out: 'text', to: 'a1', in: 'text' },
    { from: 'b1', out: 'image', to: 'a1', in: 'image' },
  ];
  const { page, mac, tell, did, errors } = await openPage(
      t,
      { env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }) },
      board,
    ),
    take = page.locator('.web-take');
  await take.evaluate((b) => b.click());
  await page.waitForTimeout(STEADY);
  await take.evaluate((b) => b.click());
  await page.waitForTimeout(200);
  assert.equal(did('take').length, 0, 'not from a script');
  await take.click();
  const { n } = await until('it asks for the words', () => did('take')[0]?.event, Boolean);
  await tell({ kind: 'taken', n, host: 'shop.example', text: 'A lantern, folded by hand.' });
  await until(
    'it says so',
    () => take.getAttribute('title'),
    (x) => /^Taken from shop\.example at/.test(x),
  );
  const got = await page.evaluate(async () => {
    const r = await fetch('/desk/api/browser/b1/taken');
    return (await r.json()).taken;
  });
  assert.deepEqual([got.host, got.text], ['shop.example', 'A lantern, folded by hand.']);
  assert.ok(got.picture.length > 100);
  // A Picture card gets both: the picture from this page, and the words from the server.
  await page.locator('[data-id="a1"] .paint-go').click();
  const drawn = await until(
    'the Picture card is made',
    () => mac.jobs.find((j) => j.engine === 'picture'),
    Boolean,
    20_000,
  );
  assert.match(JSON.stringify(drawn), /A lantern, folded by hand/);
  assert.match(JSON.stringify(drawn), /\/9j\//, 'a JPEG goes along');
  await page.locator('.pane:has(.web-card)').screenshot({ path: process.env.SHOT || undefined });
  // Another site under their finger: that press counts for nothing.
  await tell({ kind: 'at', text: 'https://other.example/' });
  await until(
    'the other site is there',
    () => page.locator('.web-where input').inputValue(),
    (x) => x.includes('other'),
  );
  await take.click();
  await page.waitForTimeout(150);
  assert.equal(did('take').length, 1);
  assert.deepEqual(errors, []);
});

test('the eye lets agents read the page: only by a press that was meant for this site, and it says so until it’s over', async (t) => {
  const { page, tell, did, errors } = await openPage(t),
    eye = page.locator('.web-let'),
    line = page.locator('.web-lets'),
    box = line.locator('input'),
    lets = () => did('let').map((x) => x.event.at);
  await eye.click();
  await line.getByText('Agents can read shop.example here for an hour, also what only you can see there.').waitFor();
  await box.click();
  await page.waitForTimeout(STEADY);
  await box.evaluate((b) => b.click());
  await page.waitForTimeout(150);
  assert.deepEqual(lets(), [], 'too soon, and not from a script');
  await box.click();
  await until('the computer hears of it', lets, (x) => x.length === 1);
  assert.deepEqual(lets(), ['https://shop.example']);
  await until('it’s on', () => box.isChecked(), Boolean);
  await line.getByText(/^Until .*No agent has read it yet\.$/).waitFor();
  await eye.click();
  assert.ok(!(await line.isVisible()));
  assert.match(await eye.getAttribute('title'), /^Agents can read shop\.example until/);
  assert.ok(await eye.evaluate((b) => b.classList.contains('held')));
  // Another site ends it, and a press on the switch that names the old one doesn't count for the new.
  await eye.click();
  await tell({ kind: 'at', text: 'https://other.example/' });
  await line.getByText('Agents can read other.example here').waitFor();
  await box.click();
  await page.waitForTimeout(150);
  assert.ok(!(await box.isChecked()));
  assert.deepEqual(lets(), ['https://shop.example', '']);
  assert.ok(!(await eye.evaluate((b) => b.classList.contains('held'))));
  await page.waitForTimeout(STEADY);
  await box.click();
  await until('on again', () => box.isChecked(), Boolean);
  await box.click();
  await until(
    'and off by a press',
    () => box.isChecked(),
    (x) => !x,
  );
  assert.equal(lets().at(-1), '');
  assert.deepEqual(errors, []);
});
