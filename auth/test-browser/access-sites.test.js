// Sites in Access (desk/custom/access-sites.js): the links of a board's cards in one list, allowed there and taken back there.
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
    source('seek', 864, { from: 'search', words: 'new pedestrian bridges' }),
    { id: 'tides', app: 'made', title: 'Tides', made, ports: { in: [], out: [] }, x: 1296, y: 0, w: 408, h: 336 },
  ];
  b.layout.cables = [];
  const r = desk.put(ME, 'one', b);
  assert.equal(r.status, 200, r.error);
};

test('every link waits, is allowed and is taken back in one list', async (t) => {
  const { page, base, errors } = await openDesk(t, [['one', 'Morning news', { panes: [] }]], { seed }),
    panel = page.locator('.board-cards .v-panel'),
    row = (text) => panel.locator('.a-site', { hasText: text }),
    ready = () => page.waitForTimeout(700); // a question that has only just come takes no press
  const yeses = async () =>
    Object.fromEntries(
      (await (await page.request.get(`${base}/desk/api/ai?board=one`)).json()).cards
        .filter((c) => 'allowed' in c)
        .map((c) => [c.card, c.allowed]),
    );
  const shot = async (name) => {
    if (!PICS) return;
    for (const scheme of ['light', 'dark'])
      for (const [w, h] of [
        [1280, 800],
        [390, 844],
      ]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${PICS}/${name}-${scheme}-${w}.png` });
      }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await ready();
  };
  await tab(page, 'one').click();
  await card(page, 'news').locator('[data-asks]').waitFor();
  const count = () => page.locator('.board-access').innerText();
  await until('three wait', count, (n) => n.trim() === '3');
  await page.locator('.board-access').click();
  await page.getByRole('tab', { name: /^Access/ }).click();
  await panel.getByRole('heading', { name: 'The whole board' }).waitFor();
  await shot('whole');
  await page.locator('.board-cards .v-item', { hasText: 'Sites' }).click();
  await panel.getByRole('heading', { name: 'Sites' }).waitFor();
  for (const x of [NEWS, '“new pedestrian bridges”', 'marine-api.open-meteo.com']) await row(x).waitFor();
  assert.equal(await row(OTHER).getByRole('button').count(), 1, 'only to take it back');
  await shot('sites');
  await panel.getByRole('button', { name: 'What these mean' }).click();
  await panel.getByText('the stricter of the two holds').waitFor();
  await shot('explained');
  await panel.getByRole('button', { name: 'What these mean' }).click();

  await ready();
  await row(NEWS).getByRole('button', { name: 'Allow' }).click();
  await row(NEWS).getByRole('button', { name: 'Take back' }).waitFor();
  assert.deepEqual(await yeses(), { news: true, had: true, seek: false }, 'that one and no other');
  await ready();
  await row(OTHER).getByRole('button', { name: 'Take back' }).click();
  await row(OTHER).getByRole('button', { name: 'Allow' }).waitFor();
  assert.deepEqual(await yeses(), { news: true, had: false, seek: false });
  await ready();
  await row('pedestrian').getByRole('button', { name: 'Not now' }).click();
  await panel.getByRole('heading', { name: 'You said not now' }).waitFor();
  assert.equal((await yeses()).seek, false);
  await shot('later');
  assert.equal((await count()).trim(), '2');
  await page.locator('.board-cards .v-item', { hasText: 'weather.example.org' }).last().click();
  await panel.getByText(`To read ${OTHER} and no other address.`).waitFor();
  await shot('card');
  assert.deepEqual(errors, []);
});
