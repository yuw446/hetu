// "Let AIs read Hetu's code" in Connected AIs (agents/code-switch.js), on a desk in a real browser. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { until } from './use.js';

test('it goes off with one press, stays off, and comes back only after a check', async (t) => {
  const d = await openDesk(t, [['first', 'First', { panes: [] }]], { ai: 2, passkey: true, scale: 2 }),
    { page } = d,
    list = page.getByRole('dialog', { name: 'Connected AIs' }),
    box = list.getByLabel('Let AIs read Hetu’s code'),
    look = async () => {
      await page.locator('.who').getByRole('button', { name: /Codex/ }).click();
      await page.getByRole('button', { name: 'All AIs' }).click();
      await list.waitFor();
    },
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      for (const [as, colorScheme, width, height] of [
        ['light', 'light', 1280, 860],
        ['dark', 'dark', 1280, 860],
        ['phone', 'light', 390, 844],
        ['phone-dark', 'dark', 390, 844],
      ]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(process.env.PICTURES, `${name}-${as}.png`) });
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 1280, height: 860 });
    };
  await look();
  assert.equal(await box.isChecked(), true);
  await shot('on');
  await box.click();
  await until(
    'it’s off',
    async () => (await box.isChecked()) || (await box.isDisabled()),
    (x) => !x,
  );
  await shot('off');
  await page.reload();
  await look();
  await until(
    'it’s still off',
    () => box.isChecked(),
    (x) => !x,
  );
  await box.click();
  await page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).click();
  await until('it’s on again', () => box.isChecked(), Boolean);
  assert.deepEqual(d.errors, []);
});
