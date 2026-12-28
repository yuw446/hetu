// Settings in Work: every switch there saves, Developer mode is Work's own, and what doesn't save says why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const PICS = process.env.PICS;
const slider = (id) => ({ id, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 });
const toWork = async (page) => {
  await page.locator('.mark').click();
  await page.locator('[data-profile="work"]').click();
  await page.getByRole('group', { name: 'Open Work?' }).getByRole('menuitem', { name: 'Open Work' }).click();
  await page.waitForFunction(() => document.querySelector('.mark')?.title.includes('Work is open'));
};
const settings = async (page, name) => {
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  const w = page.locator('dialog[open]');
  await w.locator('.win-item', { hasText: name }).first().click();
  return w;
};

test('in Work every switch in Settings saves', async (t) => {
  const { page, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    refused = [];
  await tab(page, 'diary').waitFor();
  await toWork(page);
  page.on(
    'response',
    (r) => r.status() >= 400 && r.status() !== 409 && refused.push(`${r.status()} ${r.request().method()} ${r.url()}`),
  );
  let w = await settings(page, 'Board');
  const names = await w.locator('.win-item').allInnerTexts(),
    pressed = [];
  for (const name of names) {
    const item = w.locator('.win-item', { hasText: name.split('\n')[0] }).first();
    if (await item.getAttribute('aria-haspopup')) continue;
    await item.click();
    await page.waitForTimeout(300);
    for (const id of await w.locator('[role="switch"][id]:enabled').evaluateAll((all) => all.map((b) => b.id))) {
      if (['set-safe', 'set-dev'].includes(id)) continue; // these load the page again
      const b = w.locator(`[id="${id}"]`);
      for (let n = 0; n < (id === 'sites-paused' ? 1 : 2); n++) {
        // going on again asks for a passkey
        const was = await b.getAttribute('aria-checked');
        await b.click();
        await until(
          `${id} turned`,
          async () => [await b.getAttribute('aria-checked'), await b.getAttribute('aria-busy')].join(),
          (now) => now === `${was !== 'true'},`,
        );
      }
      pressed.push(id);
    }
  }
  assert.ok(pressed.length > 6, pressed.join());
  assert.deepEqual(refused, []);
  assert.equal(await w.locator('.set-what .bad:visible').count(), 0);
  assert.deepEqual(errors, []);
});

test('in Work Developer mode turns on, its tools open on a card, and Personal’s stays off', async (t) => {
  const { page, base, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    missing = [];
  await tab(page, 'diary').waitFor();
  await toWork(page);
  page.on('response', (r) => r.status() >= 400 && r.status() !== 409 && missing.push(`${r.status()} ${r.url()}`));
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page.locator('.panel').getByText('Paste an artifact').first().click();
  await page.locator('dialog textarea').first().fill('<title>Plan</title><p>A plan</p>');
  await page.locator('dialog button.primary, dialog button[type=submit]').last().click();
  await page.locator('.pane').first().waitFor();
  const w = await settings(page, 'Developer');
  await Promise.all([page.waitForEvent('load'), w.locator('#set-dev').click()]);
  await page.locator('.pane').first().waitFor();
  const again = await settings(page, 'Developer');
  assert.equal(await again.locator('#set-dev').getAttribute('aria-checked'), 'true');
  if (PICS) await page.screenshot({ path: path.join(PICS, 'work-dev.png') });
  await page.keyboard.press('Escape');
  await page.locator('.pane').first().hover();
  const tools = page.getByRole('button', { name: /developer tools/i }).first();
  await tools.click();
  for (const name of ['Network', 'Storage', 'Cords', 'Log', 'Speed']) {
    await page.locator('.dev-page').waitFor();
    await page.getByRole('button', { name }).or(page.getByRole('tab', { name })).first().click();
    await page.waitForTimeout(200);
  }
  if (PICS) await page.screenshot({ path: path.join(PICS, 'work-tools.png') });
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
  await page.keyboard.press('Escape');
  await page.locator('.mark').click();
  await page.locator('[data-profile="personal"]').click();
  await page.waitForFunction(
    () =>
      document.querySelector('.mark')?.title.startsWith('Hetu menu') &&
      !document.querySelector('.mark').title.includes('Work'),
  );
  assert.equal((await (await page.request.get(`${base}/desk/api/state`)).json()).settings.dev, false);
});

test('a setting that doesn’t save says why, and what to do', async (t) => {
  const { page } = await openDesk(t, []);
  let how;
  await page.route('**/desk/api/settings', (r) => how(r));
  const w = await settings(page, 'Developer'),
    said = w.locator('.set-row', { has: page.locator('#set-dev') }).locator('.bad');
  for (const [name, answer, words] of [
    ['refused', (r) => r.fulfill({ status: 403, json: { error: 'That’s only in Personal.' } }), /only in Personal/],
    [
      'broken',
      (r) => r.fulfill({ status: 502, body: 'Bad gateway' }),
      /server had a problem \(502\).*Try again in a minute/,
    ],
    ['away', (r) => r.abort(), /can’t be reached.*Check your connection/],
  ]) {
    how = answer;
    await w.locator('#set-dev').click();
    await until(
      name,
      () => said.innerText(),
      (text) => words.test(text),
    );
    assert.equal(await w.locator('#set-dev').getAttribute('aria-checked'), 'false');
    if (PICS) await page.screenshot({ path: path.join(PICS, `why-${name}.png`) });
  }
});
