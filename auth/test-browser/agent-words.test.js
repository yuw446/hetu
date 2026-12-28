// "Agent instructions" in Settings (desk/settings/agent-words.js), in a real browser. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { card, until } from './use.js';

test('Settings shows what agents are told, and leads to the cards, the steps and the docs', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [], deck: [] }]], { ai: true, scale: 2 });
  const win = page.locator('dialog.settings-win:not(.fading)'),
    list = win.locator('.told-now li'),
    row = (name) => win.locator('.set-row', { hasText: name });
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const open = async () => {
    await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
    await page.getByRole('menuitem', { name: 'Settings…' }).click();
    await win.getByRole('button', { name: 'Agent instructions' }).click();
    await list.first().waitFor();
  };
  await open();
  await win.getByText('These are the words Hetu comes with').waitFor();
  await win.getByText('Off, so agents don’t get them.').waitFor();
  await shot('settings-1-usual');
  await row('A board’s agent').getByRole('button', { name: 'Change' }).click();
  await win.waitFor({ state: 'detached' });
  const ask = card(page, 't-ask').locator('textarea');
  await ask.fill('Always ask before you suggest something new.');
  await ask.blur();
  await page.waitForTimeout(1500); // saved
  await shot('settings-2-board');

  await open();
  await win.getByText('These are your own words.').waitFor();
  await win.getByText('Always ask before you suggest something new.').waitFor();
  await shot('settings-3-own');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('settings-4-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('settings-5-phone');
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await list.getByRole('button', { name: 'When to ask' }).click();
  await win.waitFor({ state: 'detached' });

  await open();
  await row('Steps for a work order').getByRole('button', { name: 'Open' }).click();
  await win.waitFor({ state: 'detached' });
  await until('the steps are there', () => page.locator('.steps-side').isVisible(), Boolean);

  await open();
  await row('Every AI you connect').getByRole('button', { name: 'Change' }).click();
  await win.waitFor({ state: 'detached' });
  await card(page, 't-door').getByText('Nothing yet.').waitFor();

  await open();
  await row('Docs').getByRole('button', { name: 'Open' }).click();
  await page.locator('dialog.docs-win, dialog[open]').first().waitFor();
  assert.equal(await win.count(), 0);
  await shot('settings-6-docs');
  assert.deepEqual(errors, []);
});
