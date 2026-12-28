// What a board says about sites, in Access, Sites (desk/custom/access-board.js): its setting, its own list and what's blocked there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeMade } from '../src/custom/made.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const NEWS = 'https://news.example.com/town/today?from=hetu',
  OTHER = 'https://weather.example.org/';
const source = (id, x, more) => ({ id, app: 'source', x, y: 0, w: 408, h: 336, ...more });
const seed = (db, desk) => {
  db.exec(
    `CREATE TABLE IF NOT EXISTS desk_web_pages (email TEXT NOT NULL, card TEXT NOT NULL, url TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))`,
  );
  db.prepare('INSERT INTO desk_web_pages VALUES (?, ?, ?, ?)').run(ME, 'had', OTHER, Date.now() - 3600_000);
  const made = makeMade({ db, desk }).tool(ME, 'artifact_make', {
    name: 'Tides',
    code: `<main class="card-root"><p>Tides runs</p></main><script>hetu.fetch('https://marine-api.open-meteo.com/v1').catch(() => {});</script>`,
    hosts: ['marine-api.open-meteo.com'],
    board: 'one',
    author: 'claude',
    conn: 'c',
  }).artifact;
  const b = structuredClone(desk.list(ME).find((x) => x.id === 'one'));
  b.layout.panes = [
    source('news', 0, { from: 'web', url: NEWS }),
    source('had', 432, { from: 'web', url: OTHER }),
    { id: 'tides', app: 'made', title: 'Tides', made, ports: { in: [], out: [] }, x: 864, y: 0, w: 408, h: 336 },
  ];
  b.layout.cables = [];
  const r = desk.put(ME, 'one', b);
  assert.equal(r.status, 200, r.error);
};

test('a board has a setting, a list of its own and blocked sites', async (t) => {
  const { page, base, errors } = await openDesk(t, [['one', 'Morning news', { panes: [] }]], { seed, passkey: true }),
    panel = page.locator('.board-cards .v-panel'),
    row = (text) => panel.locator('.a-site', { hasText: text }),
    ready = () => page.waitForTimeout(700); // a question that has only just come takes no press
  const press = async (name, within = panel) => {
    await ready();
    await within.getByRole('button', { name, exact: true }).click();
  };
  // Whatever lets cards ask more takes a check of its own, each time.
  const check = () => page.getByRole('button', { name: 'Use your passkey' }).click();
  const said = async () => (await (await page.request.get(`${base}/desk/api/sites`)).json()).boards.one;
  const shot = async (name) => {
    if (!PICS) return;
    for (const scheme of ['light', 'dark'])
      for (const [w, h] of [
        [1280, 800],
        [390, 844],
      ]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${PICS}/${name}-${scheme}-${w}.png` });
      }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await ready();
  };
  await tab(page, 'one').click();
  await card(page, 'news').locator('[data-asks]').waitFor();
  const count = () => page.locator('.board-access').innerText();
  await until('two wait', count, (n) => n.trim() === '2');
  await page.locator('.board-access').click();
  await page.getByRole('tab', { name: /^Access/ }).click();
  await page.locator('.board-cards .v-item', { hasText: 'Sites' }).click();
  const way = (name) => panel.getByRole('button', { name, exact: true });
  await way('As usual').waitFor();
  assert.equal(await way('As usual').getAttribute('aria-pressed'), 'true');
  await shot('1-usual');

  // Blocked by what's typed: nothing asks for it any more, and the page says why.
  const site = panel.getByRole('textbox', { name: 'Site' });
  await site.fill('news.example.com');
  await press('Block');
  await row(NEWS).getByText('Blocked on this board').waitFor();
  assert.equal(await row(NEWS).getByRole('button').count(), 0);
  await until('one waits', count, (n) => n.trim() === '1');
  assert.equal(await site.inputValue(), '');
  assert.deepEqual(await said(), { way: 'usual', open: [], blocked: ['news.example.com'] });

  // The list opens a site to the custom cards here, after a check.
  await press('For this board', row('marine-api'));
  await check();
  await row('marine-api').getByText('Custom cards here, to read').waitFor();
  assert.deepEqual((await said()).open, ['marine-api.open-meteo.com']);
  await until('none waits', count, (n) => n.trim() === '');
  await shot('2-lists');

  // What's in use starts the list, if they say so.
  await press('Only listed');
  await row('weather.example.org').waitFor();
  await shot('3-starting');
  await press('Cancel');
  assert.equal((await said()).way, 'usual');
  await press('Only listed');
  await press('Leave them off');
  await row(OTHER).getByText('Not on this board’s list').waitFor();
  assert.deepEqual(await said(), {
    way: 'listed',
    open: ['marine-api.open-meteo.com'],
    blocked: ['news.example.com'],
  });
  await shot('4-listed');
  await press('Add weather.example.org to this board’s list');
  await check();
  await row(OTHER).getByRole('button', { name: 'Take back' }).waitFor();

  await press('None');
  await panel.getByRole('heading', { name: 'Allowed' }).waitFor({ state: 'detached' });
  await panel.getByText('still go online').waitFor();
  await shot('5-none');
  await press('As usual');
  await check();
  await until('as usual again', said, (x) => x.way === 'usual');
  await press('Unblock news.example.com on this board');
  await check();
  await row(NEWS).getByRole('button', { name: 'Allow' }).waitFor();
  assert.deepEqual(errors, []);
});
