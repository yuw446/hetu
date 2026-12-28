// The App page card (desk/cards/app-page.js): finding a page, showing it, what its cord gives, and trouble. The server's answers are stand-ins here;
// what it does is in test/agents/app-pages.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const NOTION = { id: `a-${'1'.repeat(16)}`, kind: 'notion', name: 'Notion', over: false },
  TEXT = `The river is **low** in July, and the otters move to the deep pool under the bridge.

## Who lives here

- Bramble, who fishes at dawn
- Moss, who is asleep by noon
- [ ] Find a name for the pup

> Keep the lamp off after ten.

| Name | Age | Den |
| --- | --- | --- |
| Bramble | 4 | Under the alder |
| Moss | 4 | Bridge, north side |

## The colours

Wet slate, moss green and one warm window. See [The old mill](https://www.notion.so/22222222222222222222222222222222).

(Picture: The pool in the evening)`,
  OTTERS = {
    app: 'Notion',
    kind: 'notion',
    id: '1'.repeat(32),
    title: 'Otters of the low river',
    url: `https://www.notion.so/${'1'.repeat(32)}`,
    text: TEXT,
    edited: Date.UTC(2026, 11, 20, 15),
    at: Date.now(),
  };
const FOUND = [
  { id: '1'.repeat(32), title: 'Otters of the low river', path: 'River book / Animals' },
  { id: '2'.repeat(32), title: 'The old mill', path: 'River book / Places' },
  { id: '3'.repeat(32), title: 'What the otters eat, and where they find it when the river is high', path: '' },
];
const at = (id, x, w, h = 552, y = 0) => ({ id, app: 'apppage', x, y, w, h });

/** Until a press counts: the page has to be in front for a moment first (steady in desk/shared/links.js). */
const counts = async (page) => {
  await page.waitForTimeout(700);
  await page.locator('html:not([data-steady])').waitFor();
};
/** The desk with these cards. has: card → the page it shows. asked: what the page asked for. */
async function open(t, panes, has = {}, { apps = [NOTION], cables = [], look, ...o } = {}) {
  const got = await openDesk(t, [['b1', 'River', { panes, cables, camera: { x: 40, y: 100, scale: 1 } }]], {
    ai: true,
    ...o,
  });
  const { page, base } = got,
    asked = [];
  await page.route('**/desk/api/app-pages/**', async (route) => {
    const r = route.request(),
      [, id, step = ''] = /app-pages\/([^/]+)(?:\/(\w+))?$/.exec(r.url()),
      b = r.postDataJSON();
    asked.push({ id, to: `${r.method()} ${step}`.trim(), b });
    const say = (status, json) => route.fulfill({ status, json });
    if (step === 'find') return say(200, { found: /ott/i.test(b.words) ? FOUND : [] });
    if (r.method() === 'PUT') {
      if (/example/.test(b.what)) return say(409, { error: 'That isn’t a link to a page in Notion.' });
      has[id] = OTTERS;
    }
    if (step === 'look' && look) return say(200, { apps, page: has[id] ?? null, ...look(id) });
    return say(200, { apps, page: has[id] ?? null });
  });
  await page.goto(`${base}/?board=b1`);
  await card(page, panes[0].id).locator('.card-root').waitFor();
  await counts(page);
  const pic = async (name) => {
    if (!PICS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PICS}/${name}.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PICS}/${name}-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
  };
  return { ...got, asked, has, pic };
}

test('a page is found, chosen and shown, and its text goes out by the cord', async (t) => {
  const { page, asked, errors, pic, saved } = await open(
    t,
    [at('one', 0, 480), { id: 'ai', app: 'ai', x: 600, y: 0, w: 480, h: 552 }],
    {},
    { cables: [{ from: 'one', out: 'text', to: 'ai', in: 'text' }] },
  );
  const one = card(page, 'one'),
    field = one.getByLabel('Find a page');
  await field.waitFor();
  await pic('1-empty');
  await field.fill('ott');
  await one.getByRole('button', { name: /The old mill/ }).waitFor();
  await pic('2-found');
  await one.getByRole('button', { name: /Otters of the low river/ }).click();
  await one.getByRole('heading', { name: 'Who lives here' }).waitFor();
  assert.equal(await one.locator('table td').first().innerText(), 'Bramble');
  assert.equal(await one.getByRole('link', { name: 'The old mill' }).getAttribute('title'), 'www.notion.so');
  assert.match(await one.innerText(), /Otters of the low river/, 'the card has the page’s name');
  await pic('3-page');
  assert.ok(asked.some((x) => x.to === 'PUT' && x.b.what === '1'.repeat(32) && x.b.app === NOTION.id));
  await until(
    'the board says nothing of the page',
    async () => JSON.stringify(await saved('b1')),
    (s) => s.includes('"apppage"') && !s.includes('Otters') && !s.includes('1'.repeat(32)),
  );
  // Another page, and back without one.
  await one.getByRole('button', { name: 'Choose another page' }).click();
  await field.fill('zebra');
  await one.getByText('No page by that name.').waitFor();
  await pic('4-none');
  await field.fill('https://example.com/x');
  await field.press('Enter');
  await one.getByText('That isn’t a link to a page in Notion.').waitFor();
  await pic('5-bad-link');
  await field.press('Escape');
  await one.getByRole('heading', { name: 'Who lives here' }).waitFor();
  assert.deepEqual(errors, []);
});

test('it can be read again and opened in Notion, and trouble leaves what was read', async (t) => {
  let trouble = '';
  const { page, asked, errors, pic } = await open(
    t,
    [at('one', 0, 480), at('slim', 520, 240)],
    { one: OTTERS, slim: OTTERS },
    {
      look: () => (trouble ? { trouble } : {}),
    },
  );
  const one = card(page, 'one');
  await one.getByRole('heading', { name: 'Who lives here' }).waitFor();
  await card(page, 'slim').getByRole('heading', { name: 'Who lives here' }).waitFor();
  await pic('6-wide-and-slim');
  trouble = 'Hetu’s sign-in to Notion ended. Sign in again in Settings, under Connected apps.';
  await one.getByRole('button', { name: 'Read it again now' }).click();
  await one.getByText('sign-in to Notion ended').waitFor();
  assert.ok(asked.some((x) => x.id === 'one' && x.to === 'POST look' && x.b.now === true));
  assert.equal(await one.getByRole('heading', { name: 'Who lives here' }).count(), 1);
  assert.match(await one.getByRole('status').innerText(), /^Read .*\d:\d\d/, 'how old it is');
  await pic('7-trouble');
  await page.evaluate(() => {
    window.open = (...a) => (window.went = a);
  });
  await one.getByRole('button', { name: 'Open in Notion' }).click();
  assert.deepEqual(await page.evaluate(() => window.went), [OTTERS.url, '_blank', 'noopener']);
  assert.deepEqual(errors, []);
});

test('with no app connected it leads to where one is, and a page with nothing in it says so', async (t) => {
  const { page, errors, pic } = await open(
    t,
    [at('one', 0, 480, 336), at('slim', 520, 240, 336), at('gone', 800, 480, 336)],
    { gone: { ...OTTERS, text: '' } },
    { apps: [] },
  );
  await card(page, 'gone').getByText('This page is empty.').waitFor();
  await pic('8-not-connected');
  await card(page, 'one').getByRole('button', { name: 'Connect Notion' }).click();
  await page.locator('dialog.linked-win').waitFor();
  assert.deepEqual(errors, []);
});

test('by finger, a page is found and chosen', async (t) => {
  const { browser, base, page } = await open(t, [at('one', 0, 336)]),
    ctx = await browser.newContext({
      viewport: { width: 834, height: 1112 },
      hasTouch: true,
      storageState: await page.context().storageState(),
    }),
    pad = await ctx.newPage(),
    errors = [];
  pad.on('pageerror', (e) => errors.push(String(e)));
  let has = null;
  await pad.route('**/desk/api/app-pages/**', (route) => {
    if (route.request().method() === 'PUT') has = OTTERS;
    return route.fulfill({
      json: route.request().url().endsWith('/find') ? { found: FOUND } : { apps: [NOTION], page: has },
    });
  });
  await pad.goto(`${base}/?board=b1`);
  const one = card(pad, 'one');
  await counts(pad);
  await one.getByLabel('Find a page').tap();
  await pad.keyboard.type('ott');
  const row = one.getByRole('button', { name: /The old mill/ });
  await row.waitFor();
  assert.ok((await row.boundingBox()).height >= 40, 'room for a finger');
  if (PICS) await pad.screenshot({ path: `${PICS}/9-touch-found.png` });
  await row.tap();
  await one.getByRole('heading', { name: 'Who lives here' }).waitFor();
  if (PICS) await pad.screenshot({ path: `${PICS}/9-touch-page.png` });
  assert.deepEqual(errors, []);
});
