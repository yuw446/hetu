// A custom card at a site that Settings opens to all cards: it reads there unasked, and asks before it changes something. Used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMade } from '../src/custom/made.js';
import { openDesk, ME } from './open.js';
import { card, tab, until } from './use.js';

const HOST = 'api.open-meteo.com';
const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const code = `<main class="card-root"><p id="said">Nothing yet</p><button type="button" id="send">Send</button></main>
<script>
  // hetu-key: ${HOST} none
  document.getElementById('send').addEventListener('click', async () => {
    const said = document.getElementById('said');
    said.textContent = 'Waiting';
    try { said.textContent = 'Sent ' + (await hetu.fetch('https://${HOST}/v1', { method: 'POST', body: { a: 1 } })).status; }
    catch (e) { said.textContent = e.message; }
  });
  hetu.fetch('https://${HOST}/v1').catch(() => {});
</script>`;

test('it reads unasked, asks before the first change, and sends that once it’s allowed', async (t) => {
  const seed = (db, desk) => {
    const a = makeMade({ db, desk }).tool(ME, 'artifact_make', {
      name: 'Log',
      code,
      hosts: [HOST],
      board: 'own',
      author: 'claude',
      conn: 'c',
    });
    const b = structuredClone(desk.list(ME).find((x) => x.id === 'own'));
    const pane = (id, x, w) => ({
      id,
      app: 'made',
      title: 'Log',
      made: a.artifact,
      ports: { in: [], out: [] },
      x,
      y: 0,
      w,
      h: 360,
    });
    b.layout.panes = [pane('log', 0, 432), pane('thin', 480, 240)];
    assert.equal(desk.put(ME, 'own', b).status, 200);
  };
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { seed });
  // The site itself is made up: what the desk sends is counted here, and the server's own rule is in test/custom/sites.test.js.
  const sent = [];
  await page.route('**/desk/api/sites/send', (r) => {
    sent.push(r.request().postDataJSON().method);
    return r.fulfill({ json: { reply: { status: 200, type: 'text/plain', body: 'ok' } } });
  });
  await page.route('**/desk/api/sites', async (r) => {
    const now = await (await r.fetch()).json();
    return r.fulfill({ json: { ...now, mode: 'any' } });
  });
  await page.reload();
  await tab(page, 'own').click();
  const log = card(page, 'log'),
    inside = log.frameLocator('iframe');
  await until(
    'both have read',
    () => sent.length,
    (n) => n === 2,
  );
  assert.equal(await log.getByText('change things at').count(), 0, 'reading asks nothing');
  await inside.locator('#send').click();
  await log.getByText(`Let “Log” change things at ${HOST}?`).waitFor();
  assert.deepEqual(sent, ['GET', 'GET'], 'nothing is sent before the yes');
  await card(page, 'thin').frameLocator('iframe').locator('#send').click();
  await page.waitForTimeout(700); // a button drawn less than 0.6 seconds ago takes no press
  await card(page, 'thin').getByText('change things at').waitFor({ state: 'attached' });
  if (PICS) {
    await page.screenshot({ path: `${PICS}/change.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PICS}/change-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await log.getByRole('button', { name: 'Allow', exact: true }).click();
  await inside.getByText('Sent 200').waitFor();
  assert.deepEqual(sent, ['GET', 'GET', 'POST']);
  const thin = card(page, 'thin');
  await thin.locator('.made-asks button').last().click(); // the shield, which opens Access at this card
  await page.locator('.v-panel').getByRole('button', { name: 'Not now' }).first().waitFor(); // its 0.6 seconds begin when it's there
  await page.waitForTimeout(700);
  if (PICS) await page.screenshot({ path: `${PICS}/change-access.png` });
  await page.locator('.v-panel').getByRole('button', { name: 'Not now' }).first().click();
  if (PICS) await page.screenshot({ path: `${PICS}/change-no.png` });
  await thin.frameLocator('iframe').getByText('haven’t allowed').waitFor();
  assert.deepEqual(sent, ['GET', 'GET', 'POST'], 'and a no sends nothing');
  await page.keyboard.press('Escape');
  if (PICS) {
    await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
    await page.getByRole('menuitem', { name: 'Settings…' }).click();
    await page.locator('.settings-win').getByRole('button', { name: 'Sites' }).click();
    await page.getByText('When a card asks a new site').waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${PICS}/change-settings.png` });
  }
  assert.deepEqual(errors, []);
});
