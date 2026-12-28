// The Hetu menu says where boards open without internet, since only the Mac app can open them (desk/settings/menu-says.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

async function withMacs(t, keepers) {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]);
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), keepers } });
  });
  await page.reload();
  await page.locator('.mark').click();
  return { page, errors, item: page.getByRole('menuitem', { name: 'Open without internet…' }) };
}

test('the Hetu menu says where the offline boards are', async (t) => {
  const { page, errors, item } = await withMacs(t, [{ id: 'pc-1', name: 'My Mac', boards: ['own'] }]);
  await item.click();
  const box = page.getByLabel('Open boards without internet');
  await box.getByText('On My Mac, click the Hetu icon').waitFor();
  await box.getByRole('button', { name: 'Close' }).click();
  await box.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('with no board kept yet it says how to keep one', async (t) => {
  const { page, item } = await withMacs(t, [{ id: 'pc-1', name: 'My Mac', boards: [] }]);
  await item.click();
  await page.getByText('Keep on My Mac').waitFor();
});

test('without a computer that keeps boards there is no such line', async (t) => {
  const { page, item } = await withMacs(t, []);
  await page.getByRole('menuitem', { name: 'Settings…' }).waitFor();
  assert.equal(await item.count(), 0);
});
