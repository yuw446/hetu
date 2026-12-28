// Modes, turned on in the Hetu menu: what each does on the open desk (desk/settings/modes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, x) => ({ id, app: 'slider', value: 0.2, x, y: 0, w: 288, h: 168 });
const BOARDS = ['one', 'two', 'three'].map((id) => [id, id, { panes: [slider(`${id}-s`, 0), slider(`${id}-t`, 480)] }]);
/** The desk with a custom card on its first board. */
async function withCard(t) {
  const desk = await openDesk(t, BOARDS, { ai: true }),
    made = await desk.agent('artifact_make', {
      board: 'one',
      name: 'Counter',
      about: 'Counts',
      code: `<main class="card-root"><p id="n"></p></main><script>let n = 0; setInterval(() => { document.getElementById('n').textContent = ++n; hetu.send('n', n); }, 100);</script>`,
      outlets: [{ name: 'n', type: 'number', label: 'Count' }],
    });
  assert.ok(made.card, JSON.stringify(made));
  await desk.page.reload();
  await tab(desk.page, 'one').click();
  await card(desk.page, made.card).frameLocator('iframe').locator('#n').getByText(/\d/).waitFor();
  return { ...desk, made: made.card };
}
const PICS = process.env.PICS;
const pic = (page, name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });

async function turnOn(page, mode) {
  await page.locator('.mark').click();
  await page.locator(`[data-mode="${mode}"]`).click();
}
const held = (page) => page.evaluate(() => document.querySelector('.stage').classList.contains('fixed'));
const settings = (desk, data) =>
  desk.page.request.put(`${desk.base}/desk/api/settings`, { headers: { origin: desk.base }, data });

test('playing holds every board, Edit opens one, and their own play mode stays as it was', async (t) => {
  const desk = await openDesk(t, BOARDS),
    { page, errors } = desk;
  await tab(page, 'one').click();
  await page.getByRole('button', { name: 'Play mode', exact: false }).first().click(); // their own, on this board
  assert.equal(await held(page), true);
  await tab(page, 'two').click();
  assert.equal(await held(page), false);
  await page.locator('.mark').click();
  await pic(page, 'menu');
  await page.locator('[data-mode="playing"]').click();
  assert.equal(await held(page), true);
  assert.match(await page.locator('.mark').getAttribute('aria-label'), /Playing is on/);
  await pic(page, 'playing');
  await page.locator('.stage ~ button[aria-pressed="true"]').first().click(); // Edit, for this board
  assert.equal(await held(page), false);
  await tab(page, 'three').click();
  assert.equal(await held(page), true);
  await page.reload();
  await tab(page, 'two').waitFor();
  await tab(page, 'two').click();
  assert.equal(await held(page), false);
  await turnOn(page, 'everyday');
  assert.equal(await held(page), false);
  await tab(page, 'one').click();
  assert.equal(await held(page), true);
  assert.equal(await page.locator('.mark').getAttribute('aria-label'), 'Hetu menu');
  assert.deepEqual(errors, []);
});

test('in heavy work the board it began on goes on, and the others rest', async (t) => {
  const { page, errors } = await withCard(t);
  await turnOn(page, 'heavy');
  assert.equal(await page.evaluate(() => document.body.classList.contains('less-motion')), true);
  await tab(page, 'two').click();
  const runs = page.locator('.shelf-runs .shelf-row');
  await until('one goes on', () => runs.getByRole('button', { name: 'Stop one' }).isVisible(), Boolean);
  await tab(page, 'three').click();
  assert.deepEqual(await runs.evaluateAll((l) => l.map((x) => x.dataset.top)), ['one']);
  await pic(page, 'heavy');
  await turnOn(page, 'everyday');
  await until('it rests again', () => runs.isHidden(), Boolean);
  assert.equal(await page.evaluate(() => document.body.classList.contains('less-motion')), false);
  assert.deepEqual(errors, []);
});

test('heavy work turned off in one tab of the browser stops what it kept running in another', async (t) => {
  const { page, base, errors } = await withCard(t);
  await turnOn(page, 'heavy');
  await tab(page, 'two').click();
  const runs = page.locator('.shelf-runs');
  await until('one goes on', () => runs.isVisible(), Boolean);
  const other = await page.context().newPage();
  await other.goto(`${base}/`);
  await tab(other, 'three').click();
  await turnOn(other, 'everyday');
  await until('it rests in the first tab too', () => runs.isHidden(), Boolean);
  assert.deepEqual(errors, []);
});

test('developer mode goes off in playing and comes back, and building only offers it', async (t) => {
  const desk = await withCard(t),
    { page, errors } = desk;
  await turnOn(page, 'building');
  await page.locator('#set-dev').waitFor();
  assert.equal(await page.locator('#set-dev').getAttribute('aria-checked'), 'false');
  await pic(page, 'building');
  assert.equal((await settings(desk, { dev: true })).status(), 200);
  await page.reload();
  await tab(page, 'one').click();
  const tools = page.locator('[data-act="dev"]').first();
  await tools.waitFor({ state: 'attached' });
  await turnOn(page, 'playing');
  await until(
    'the page came again',
    () => tools.count(),
    (n) => n === 0,
  );
  assert.match(await page.evaluate(() => document.cookie), /hetu_no_dev=1/);
  await tab(page, 'one').click();
  await card(page, desk.made).waitFor();
  assert.equal(await tools.count(), 0);
  await turnOn(page, 'building');
  await tools.waitFor({ state: 'attached' });
  assert.doesNotMatch(await page.evaluate(() => document.cookie), /hetu_no_dev=1/);
  assert.deepEqual(errors, []);
});

test('what a mode sets is changed in Settings, X-ray too', async (t) => {
  const { page, errors } = await openDesk(t, BOARDS);
  await turnOn(page, 'playing');
  await page.locator('.mark').click();
  await page.locator('.mode-more').click();
  const ray = page.locator('#mode-xray');
  await ray.click();
  await until(
    'it is on',
    () => ray.getAttribute('aria-checked'),
    (x) => x === 'true',
  );
  await pic(page, 'modes');
  await page.keyboard.press('Escape');
  // It opens on each board, and turned off by hand it stays off until the next one.
  const pressed = page.locator('body.xraying'),
    button = page.getByRole('button', { name: /^X-ray/ }).first();
  await tab(page, 'one').click();
  await until(
    'it opens there',
    () => pressed.count(),
    (n) => n === 1,
  );
  await pic(page, 'xray');
  await button.click();
  await until(
    'it goes',
    () => pressed.count(),
    (n) => n === 0,
  );
  await page.waitForTimeout(400);
  assert.equal(await pressed.count(), 0);
  await tab(page, 'two').click();
  await until(
    'and comes on the next',
    () => pressed.count(),
    (n) => n === 1,
  );
  await turnOn(page, 'heavy');
  await until(
    'no X-ray in this one',
    () => pressed.count(),
    (n) => n === 0,
  );
  await page.locator('.mark').click();
  await page.locator('.mode-more').click();
  assert.equal(await ray.getAttribute('aria-checked'), 'false');
  await page.locator('[data-value="playing"]').click();
  assert.equal(await ray.getAttribute('aria-checked'), 'true');
  assert.deepEqual(errors, []);
});

test('in the narrow bar the mode’s icon is whole and clear of the logo, and the bar stays as high', async (t) => {
  const { page, errors } = await openDesk(t, []);
  await page.locator('.bar-narrow').click();
  await page.waitForFunction(() => document.body.matches('.side.narrow') && !document.body.matches('.folding'));
  await page.waitForFunction(() => !document.querySelector('.mark').getAnimations().length); // its height is still on its way for a frame
  const sizes = () =>
    page.evaluate(() => {
      const box = (n) => n.getBoundingClientRect(),
        all = document.querySelectorAll('.mark > svg *'),
        mark = box(document.querySelector('.mark')),
        icon = box(document.querySelector('.mark-more svg'));
      return {
        high: mark.height,
        over: icon.top - Math.max(...[...all].map((n) => box(n).bottom)),
        under: mark.bottom - icon.bottom,
      };
    });
  const { high } = await sizes();
  // Building last: it opens Settings over the bar.
  for (const name of ['Playing', 'Heavy work', 'Building']) {
    await page.locator('.mark').click();
    await page.getByRole('menuitemradio', { name }).click();
    await page.waitForFunction((x) => document.querySelector('.mark').title.includes(x), `${name} is on`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400); // the logo moves up a little
    const now = await sizes();
    assert.equal(now.high, high, name);
    assert.ok(now.over >= 0 && now.under >= 1, `${name}: ${JSON.stringify(now)}`);
  }
  assert.deepEqual(errors, []);
});
