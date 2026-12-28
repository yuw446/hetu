// The sections before the boards (desk/boards/shelf.js): pinned boards, from the menu, by hand, on every device, and by an agent; and the ones that run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const wave = (id) => ({ id, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 }),
  BOARDS = ['one', 'two', 'three', 'four'].map((id) => [id, id, { panes: [wave(`${id}-s`)] }]);
const rows = (page, set = 'pins') =>
    page.locator(`.shelf-${set} .shelf-row`).evaluateAll((l) => l.map((x) => x.dataset.top).join(' ')),
  shows = (page, want, set) =>
    until(
      `${set || 'pins'}: ${want}`,
      () => rows(page, set),
      (x) => x === want,
      20_000,
    ),
  row = (page, id, set = 'pins') => page.locator(`.shelf-${set} [data-top="${id}"]`);
async function pin(page, at, name = 'Pin to the top') {
  await at.click({ button: 'right' });
  await page.getByRole('menuitem', { name, exact: true }).click();
}
const settings = (desk, data) =>
  desk.page.request.put(`${desk.base}/desk/api/settings`, { headers: { origin: desk.base }, data });
const keptPins = async (desk) =>
  (await (await desk.page.request.get(`${desk.base}/desk/api/state`)).json()).settings.pins?.join(' ') || '';

test('boards are pinned from their menu, put in order, and are the same on another device', async (t) => {
  const desk = await openDesk(t, BOARDS, { ai: true }),
    { page, base, errors, agent, browser } = desk;
  await tab(page, 'one').waitFor();
  assert.equal(await page.locator('.tab-shelf').count(), 0, 'nothing is pinned');
  for (const id of ['one', 'two', 'three']) await pin(page, tab(page, id));
  await shows(page, 'one two three');
  assert.equal(await tab(page, 'one').count(), 1, 'it also keeps its place');
  // With a mouse, and with the keys.
  const from = await middle(row(page, 'three'));
  await drag(page, from, { x: from.x, y: (await middle(row(page, 'one'))).y - 4 });
  await shows(page, 'three one two');
  await row(page, 'three').locator('.tab').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await shows(page, 'one three two');
  assert.equal(await page.evaluate(() => document.activeElement.closest('.shelf-row')?.dataset.top), 'three');
  // Letting go didn't open it, and a press does.
  await row(page, 'two').locator('.tab').click();
  await until(
    'two is open',
    () => page.locator('.tabs [aria-current="page"]').getAttribute('data-board'),
    (x) => x === 'two',
  );
  await until(
    'it’s saved',
    () => keptPins(desk),
    (x) => x === 'one three two',
  );
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await other.goto(`${base}/login?rd=/`);
  await shows(other, 'one three two');
  await pin(other, row(other, 'three'), 'Unpin');
  await shows(other, 'one two');
  await shows(page, 'one two');
  // An agent's reaches the open desk too.
  assert.equal((await agent('board_pin', { board: 'four', before: 'one' })).pinned, true);
  await shows(page, 'four one two');
  assert.deepEqual(errors, []);
});

test('a finger that holds a pinned board moves it, and one that lets go gets its menu', async (t) => {
  const desk = await openDesk(t, BOARDS),
    { base, browser } = desk;
  for (const board of ['one', 'two', 'three']) await settings(desk, { pin: { board, on: true } });
  const page = await (await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } })).newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/login?rd=/`);
  await shows(page, 'one two three');
  const cdp = await page.context().newCDPSession(page),
    touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  const a = await middle(row(page, 'one')),
    b = await middle(row(page, 'three'));
  await touch('touchStart', a);
  await page.waitForTimeout(450);
  for (const part of [0.3, 0.7, 1]) await touch('touchMove', { x: a.x, y: a.y + (b.y - a.y) * part + 6 });
  await touch('touchEnd');
  await shows(page, 'two three one');
  await touch('touchStart', a);
  await page.waitForTimeout(450);
  await touch('touchEnd');
  await page.getByRole('menuitem', { name: 'Unpin', exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('a board that runs in the background stands under Running, nothing moves as they leave it, and Stop ends it', async (t) => {
  const { page, errors, agent } = await openDesk(t, BOARDS, { ai: true }),
    own = await agent('artifact_make', {
      board: 'one',
      name: 'Own',
      about: 'Runs',
      code: '<main class="card-root"><p>here</p></main>',
    });
  await page.reload();
  await tab(page, 'one').click();
  await card(page, own.card).frameLocator('iframe').getByText('here').waitFor();
  await tab(page, 'one').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Run in background' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await shows(page, 'one', 'runs');
  assert.equal(await page.getByRole('button', { name: 'Stop one' }).count(), 0, 'it’s open');
  await page.waitForTimeout(400); // the rows below slid down
  const y = (await tab(page, 'two').boundingBox()).y;
  await tab(page, 'two').click();
  await page.getByRole('button', { name: 'Stop one' }).waitFor();
  assert.equal((await tab(page, 'two').boundingBox()).y, y);
  assert.equal(await page.locator('.bar-runs').isVisible(), false, 'said once');
  await page.getByRole('button', { name: 'Stop one' }).click();
  await shows(page, '', 'runs');
  assert.deepEqual(errors, []);
});
