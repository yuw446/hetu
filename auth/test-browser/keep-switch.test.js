// "Keep on <computer>" in a board's menu is a switch that shows whether the board is kept there (desk/boards/keep-switch.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

async function withMac(t) {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]);
  const mac = { kept: [], asked: [], fails: false, wait: null };
  const keepers = () => [{ id: 'pc-1', name: 'My Mac', boards: mac.kept }];
  await page.route('**/desk/api/state', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), keepers: keepers() } });
  });
  await page.route('**/desk/api/computers/pc-1/boards/*', async (route) => {
    const how = route.request().method();
    mac.asked.push(how);
    await mac.wait;
    if (mac.fails) return route.fulfill({ status: 500, json: { error: 'The Mac said no.' } });
    mac.kept = how === 'PUT' ? ['own'] : [];
    await route.fulfill({ json: { keepers: keepers() } });
  });
  await page.reload();
  const item = page.getByRole('menuitemcheckbox', { name: 'Keep on My Mac' });
  const says = (on) => page.getByRole('menuitemcheckbox', { name: 'Keep on My Mac', checked: on }).waitFor();
  const fromTab = async () => {
    await page.locator('.tab', { hasText: 'Own' }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  };
  return { page, errors, mac, item, says, fromTab };
}

test('the switch in a tab’s menu turns keeping on and off, and the menu stays', async (t) => {
  const { page, errors, mac, item, says, fromTab } = await withMac(t);
  await fromTab();
  await says(false);
  await item.click();
  await says(true);
  await page.getByText('Own is kept on My Mac').waitFor();
  await page.keyboard.press('Escape');
  await fromTab();
  await says(true);
  await item.click();
  await says(false);
  await assert.doesNotReject(async () => {
    while (mac.asked.length < 2) await page.waitForTimeout(20);
  });
  assert.deepEqual(mac.asked, ['PUT', 'DELETE']);
  assert.deepEqual(errors, []);
});

test('it goes back when that fails, also under the gear', async (t) => {
  const { page, mac, item, says } = await withMac(t);
  await page.locator('.tab', { hasText: 'Own' }).first().click();
  await page
    .getByRole('button', { name: /settings/i })
    .first()
    .click();
  let go;
  mac.fails = true;
  mac.wait = new Promise((r) => (go = r));
  await item.click();
  await says(true);
  go();
  await page.getByText('The Mac said no.').waitFor();
  await says(false);
});

test('two quick presses end as the last one says', async (t) => {
  const { page, mac, item, says, fromTab } = await withMac(t);
  await fromTab();
  let go;
  mac.wait = new Promise((r) => (go = r));
  await item.click();
  await item.click();
  await says(false);
  go();
  while (mac.asked.length < 2) await page.waitForTimeout(20);
  await says(false);
  assert.deepEqual(mac.asked, ['PUT', 'DELETE']);
});
