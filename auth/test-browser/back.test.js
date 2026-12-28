// A sign-in with Google, or a first passkey, that a risky step asks for: afterwards the same step goes on (settings/back.js). SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400); // it has come in
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const KEY = `sk-ant-${'x'.repeat(30)}h3Kq`;

/** A desk of someone without a passkey, with a typed API key about to be saved. sent: what the server answered to saving it. google(): lets the sign-in window go on. */
async function saving(t, { before, viewport, dark = false } = {}) {
  const it = await openDesk(t, [['first', 'First', { panes: [] }]], { passkey: 'none', scale: 2, viewport }),
    { page } = it,
    sent = [];
  if (dark) await page.emulateMedia({ colorScheme: 'dark' });
  let url = ''; // where Google would be asked
  // A stand-in for Google's page, which stays until the test signs in there.
  await page.context().route('**/login?check=*', (route) => {
    url = route.request().url();
    return route.fulfill({ contentType: 'text/html', body: '<title>Google</title>' });
  });
  const google = async () => {
    await page.context().unroute('**/login?check=*');
    await page
      .context()
      .pages()
      .at(-1)
      .evaluate((to) => void (location.href = to), url); // the newest: the window beside it, or the one there is
  };
  // Saving a key asks its service first, which a test doesn't: whatever gets past the check is answered here.
  await page.route('**/desk/api/keys', async (route) => {
    if (route.request().method() === 'GET') return route.continue();
    const r = await route.fetch({
      postData: JSON.stringify({ ...route.request().postDataJSON(), secret: '', key: '' }),
    });
    sent.push({ status: r.status(), body: route.request().postData() });
    await (r.status() === 428
      ? route.fulfill({ response: r })
      : route.fulfill({ status: 400, json: { error: 'It got there.' } }));
  });
  if (before) {
    await page.addInitScript(before);
    await page.reload();
  }
  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'API keys…' }).click();
  const keys = page.locator('dialog.keys-win'),
    ask = page.locator('dialog.sure');
  if (!(await keys.locator('.key-kinds').count())) await keys.locator('.win-last').click();
  await keys.locator('[data-kind=anthropic]').click();
  const typed = keys.getByLabel('Key', { exact: true });
  await typed.fill(KEY);
  await keys.getByRole('button', { name: 'Save' }).click();
  await ask.getByRole('button', { name: 'Only sign in again' }).waitFor();
  const press = (name) => ask.getByRole('button', { name }).click();
  return { ...it, keys, ask, typed, sent, press, google };
}

test('signed in again in a window beside it, the step goes on with what was typed', async (t) => {
  const { page, ask, keys, typed, sent, press, google, errors } = await saving(t);
  await shot(page, '1-asks');
  const opens = page.waitForEvent('popup');
  await press('Only sign in again');
  const beside = await opens;
  await ask.getByText('in the window that opened').waitFor();
  await shot(page, '2-waits');
  assert.equal(await typed.inputValue(), KEY);
  await google();
  assert.ok(beside.isClosed() || (await beside.waitForEvent('close')));
  await ask.waitFor({ state: 'detached' });
  await keys.getByText('It got there.').first().waitFor();
  assert.deepEqual(
    sent.map((x) => x.status === 428),
    [true, false],
  );
  assert.equal(sent[1].body, sent[0].body, 'the same request');
  assert.equal(await typed.inputValue(), KEY);
  assert.deepEqual(errors, []);
});

test('a passkey is added on the way, and the step goes on', async (t) => {
  const { page, ask, keys, sent, press, google, errors } = await saving(t);
  await press('Set up a passkey');
  await ask.getByText('in the window that opened').waitFor();
  await google();
  await ask.getByText('Now add your passkey').waitFor();
  await shot(page, '3-add');
  await press('Add a passkey');
  await ask.getByText('Your passkey is added').waitFor();
  await shot(page, '4-added');
  await press(/Touch ID|passkey|Windows Hello/);
  await ask.waitFor({ state: 'detached' });
  await keys.getByText('It got there.').first().waitFor();
  assert.deepEqual(
    sent.map((x) => x.status === 428),
    [true, false],
  );
  assert.deepEqual(errors, []);
});

test('closed while it waits, nothing is sent', async (t) => {
  const { page, ask, sent, typed, press } = await saving(t);
  const opens = page.waitForEvent('popup');
  await press('Only sign in again');
  const beside = await opens,
    gone = beside.waitForEvent('close');
  await press('Close');
  await gone;
  await ask.waitFor({ state: 'detached' });
  assert.equal(sent.length, 1);
  assert.equal(await typed.inputValue(), KEY);
});

test('where no window opens, the same window is there again after Google, with what to press', async (t) => {
  const { page, press, google, errors } = await saving(t, { before: () => (window.open = () => null) });
  await press('Only sign in again');
  await page.waitForURL(/login/);
  await google();
  await page.locator('dialog.keys-win').waitFor();
  await page.getByText('You’re signed in again.').waitFor();
  await page.getByText('Press “Save” once more to go on.').waitFor();
  await shot(page, '5-back');
  assert.equal(new URL(page.url()).search, '');
  assert.deepEqual(errors, []);
});

test('on a Home Screen it says so first, and goes back there once the passkey is added', async (t) => {
  const { page, ask, press, google, errors } = await saving(t, {
    before: () => Object.defineProperty(navigator, 'standalone', { value: true }),
    viewport: { width: 820, height: 1180 },
  });
  await ask.getByText('What you just typed isn’t kept.').waitFor();
  await shot(page, '6-home-screen');
  await press('Set up a passkey');
  await page.waitForURL(/login/);
  await google();
  const settings = page.locator('dialog.settings-win');
  await settings.waitFor();
  await page.getByText('then you go back to where you were').waitFor();
  await shot(page, '7-home-screen-add');
  await settings.getByRole('button', { name: 'Add a passkey' }).click();
  await page.locator('dialog.keys-win').waitFor();
  await page.locator('dialog.keys-win').getByText('Your passkey is added.').waitFor();
  await page.getByText('Press “Save” once more to go on.').waitFor();
  await settings.waitFor({ state: 'detached' });
  await shot(page, '8-home-screen-back');
  assert.deepEqual(errors, []);
});

test('a first passkey from Settings, on a phone in the dark', async (t) => {
  const { page, press, google, ask, keys, errors } = await saving(t, {
    viewport: { width: 390, height: 844 },
    dark: true,
  });
  await shot(page, '9-phone');
  await press('Close');
  await ask.waitFor({ state: 'detached' });
  await keys.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Close without saving' }).click();
  await keys.waitFor({ state: 'detached' });
  await page.goto(`${new URL(page.url()).origin}/?settings=passkeys`);
  const settings = page.locator('dialog.settings-win');
  await page.waitForTimeout(900); // a link's page takes no press at once
  await settings.getByRole('button', { name: 'Add a passkey' }).click();
  await press('Sign in with Google');
  await shot(page, '10-phone-waits');
  await google();
  await press('Add a passkey');
  await settings.getByText('Added. Hetu asks for it').first().waitFor();
  assert.deepEqual(errors, []);
});
