// The shelf of packs (desk/shelf/) in a browser: a pack from its public page onto the desk here, into somebody's own Hetu, and played without an account.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDesk } from './open.js';

const NAME = 'Fran’s Hetu Starter pack';

/** Someone who comes to the shelf without being signed in. */
async function visitor(t, d) {
  const context = await d.browser.newContext({ viewport: { width: 1280, height: 860 } });
  t.after(() => context.close().catch(() => {}));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => d.errors.push(e.stack || String(e)));
  await page.goto(`${d.base}/shelf`);
  await page.click('[data-install]');
  await page.locator('dialog.ask[open]').waitFor();
  return { context, page };
}

/** The window takes no press in its first moments, which could be meant for what was there before it. */
async function add(install) {
  await install.page().waitForTimeout(700);
  await install.getByRole('button', { name: 'Add this board' }).click();
  await install.waitFor({ state: 'hidden' });
}

test('a pack goes to the desk here after a sign-in, and shows what it asks for before it’s added', async (t) => {
  const d = await openDesk(t, [], { env: () => ({ SHELF: '1' }) }),
    { page } = await visitor(t, d);
  await page.click('[data-to=here]');
  const install = page.locator('dialog.share');
  await install.getByText('What it asks for').waitFor();
  assert.match(await install.innerText(), new RegExp(NAME));
  assert.equal(page.url(), `${d.base}/`, 'the pack is out of the address');
  await add(install);
  const { boards } = await (await page.request.get(`${d.base}/desk/api/state`)).json();
  assert.equal(boards.filter((b) => b.name === NAME).length, 1);
  assert.deepEqual(d.errors, []);
});

test('it opens in somebody’s own Hetu, which gets it from the shelf only once they’re signed in', async (t) => {
  const shelf = await openDesk(t, [], { env: () => ({ SHELF: '1' }) }),
    own = await openDesk(t, [], { env: () => ({ SHELF_FROM: `${shelf.base}/shelf/` }) }),
    { context, page } = await visitor(t, shelf),
    asked = [];
  context.on('request', (r) => {
    if (r.url().startsWith(`${shelf.base}/shelf/`)) asked.push(r.url());
  });
  await page.fill('.own input', 'https://me:secret@hetu.example.com');
  assert.ok(await page.locator('.own button').isDisabled(), 'no address with a password');
  await page.fill('.own input', own.base);
  assert.equal(await page.locator('.own button').innerText(), `Open ${new URL(own.base).host}`);
  const [there] = await Promise.all([context.waitForEvent('page'), page.click('.own button')]);
  await there.getByText('Sign in to look at this pack.').waitFor();
  assert.deepEqual(asked, [], 'nothing is fetched before the sign-in');
  assert.ok(await there.evaluate(() => !opener && !document.referrer));
  await there.locator('a[href="/login"]').first().click();
  const install = there.locator('dialog.share');
  await install.getByText('What it asks for').waitFor();
  assert.match(await install.innerText(), new RegExp(`from ${new URL(shelf.base).host}`));
  assert.ok(asked.length >= 2, 'the list, then the file');
  await add(install);
  const { boards } = await (await there.request.get(`${own.base}/desk/api/state`)).json();
  assert.ok(boards.some((b) => b.name === NAME));
});

test('without an account it can be played, and it’s only in this browser', async (t) => {
  const d = await openDesk(t, [], { env: () => ({ SHELF: '1' }) }),
    { page } = await visitor(t, d);
  await page.click('[data-to=play]');
  await page.locator('.tab, [role=tab]', { hasText: NAME }).first().waitFor();
  const { boards } = await (await d.page.request.get(`${d.base}/desk/api/state`)).json();
  assert.ok(!boards.some((b) => b.name === NAME), 'the server has nothing of it');
  assert.deepEqual(d.errors, []);
});
