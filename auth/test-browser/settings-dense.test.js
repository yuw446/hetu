// Settings says much at once: the Board page has every switch in view without scrolling, and the list what there is on a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDesk } from './open.js';

test('the Board page shows all its switches at once, and the list counts', async (t) => {
  const { page } = await openDesk(t, [['own', 'Mine', { panes: [] }]], {
    passkey: true,
    viewport: { width: 1280, height: 860 },
  });
  await page.locator('.mark').first().click();
  await page.locator('.menu').getByText('Settings…').click();
  const win = page.locator('dialog.settings-win'),
    row = (name) => win.locator('.win-item', { hasText: name });
  await win.locator('#set-safe').waitFor();
  const [whole, seen] = await win.locator('.set-page').evaluate((n) => [n.scrollHeight, n.clientHeight]);
  assert.ok(whole <= seen, `${whole} in ${seen}`);
  for (const id of ['set-scheme', 'set-marks', 'set-strong', 'set-motion', 'set-sounds', 'set-volume', 'set-stable'])
    assert.ok(await win.locator(`#${id}`).isVisible(), id);
  const columns = await win.locator('.set-cols > div').evaluateAll((all) => all.map((n) => n.getBoundingClientRect()));
  assert.ok(columns[1].left > columns[0].right, 'beside each other');
  await row('Passkeys').locator('.win-now', { hasText: '1' }).waitFor();
  assert.equal(await row('Modes').locator('.win-now').textContent(), 'Everyday');

  await row('Developer').click();
  await win.locator('#set-mods').waitFor();
  assert.ok(await win.getByText('Use only ones you trust').isVisible(), 'the warning is there without a press');
  await row('Double-click menu').click();
  assert.equal(await win.locator('.quick-card[aria-pressed="true"]').count(), 7);
});

test('old addresses of the sounds and the mods still lead to them, and so does choosing the ring’s cards', async (t) => {
  const { page, base } = await openDesk(t, [['own', 'Mine', { panes: [] }]], {});
  for (const [word, id] of [
    ['sound', 'set-sounds'],
    ['mods', 'set-mods'],
    ['menu', 'set-quick'],
  ]) {
    await page.goto(`${base}/?settings=${word}`);
    await page.locator(`dialog.settings-win #${id}`).waitFor();
  }
});
