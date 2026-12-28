// The bar of a pressed card or cord and the one of chosen cards (boards/movable.js): put elsewhere, kept there, and put back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { drag, middle, tab, until } from './use.js';

const panes = ['a', 'b', 'c'].map((id, i) => ({ id, app: 'wave', title: '', x: i * 500, y: 200, w: 400, h: 300 })),
  cables = ['b', 'c'].map((id) => ({ from: 'a', out: 'level', to: id, in: 'speed' })),
  board = [['own', 'Own', { panes, cables, camera: { x: 60, y: 80, scale: 0.6 } }]];
const barOf = (page) => page.locator('.picked:not([hidden], .undo)');
async function boxOf(page) {
  await barOf(page).evaluate((n) => Promise.all(n.getAnimations().map((a) => a.finished.catch(() => {}))));
  return barOf(page).boundingBox();
}
const press = (page, id, how = {}) =>
  page.locator(`.pane[data-id="${id}"] > .pane-bar`).click({ position: { x: 60, y: 12 }, ...how });
const stageOf = (page) => page.locator('.stage').boundingBox();
const centre = (b) => b.x + b.width / 2;

test('the bar of a pressed card is dragged to the top middle, stays there for all of them, and goes back', async (t) => {
  const { page, errors } = await openDesk(t, board);
  await tab(page, 'own').click();
  await press(page, 'a');
  await barOf(page).waitFor();
  const home = await boxOf(page),
    stage = await stageOf(page),
    mid = centre(stage),
    grip = barOf(page).locator('.picked-grip');
  await drag(page, await middle(grip), {
    x: mid - home.width / 2 + 10 + 12,
    y: stage.y + 40,
  });
  const top = await boxOf(page);
  assert.ok(Math.abs(centre(top) - mid) <= 1, `drawn to the middle: ${JSON.stringify([top, stage])}`);
  assert.ok(top.y < stage.y + 30, JSON.stringify(top));

  // The menu of its downstream cards opens away from the top.
  await barOf(page).locator('[data-way="down"]').click();
  const menu = await page.locator('.ctx').boundingBox();
  assert.ok(menu.y >= top.y + top.height, JSON.stringify([menu, top]));
  await page.keyboard.press('Escape');

  // Another card's, of another width, and that of chosen cards are there too, in the middle.
  await press(page, 'b');
  assert.ok(Math.abs(centre(await boxOf(page)) - mid) <= 1 && (await boxOf(page)).y === top.y);
  await press(page, 'a', { modifiers: ['Shift'] });
  await until(
    'chosen cards',
    () => barOf(page).innerText(),
    (s) => /cards/.test(s),
  );
  const chosen = await boxOf(page);
  assert.ok(Math.abs(centre(chosen) - mid) <= 1 && chosen.y === top.y, JSON.stringify([chosen, top]));

  await page.reload();
  await tab(page, 'own').click();
  await press(page, 'a');
  assert.deepEqual(await boxOf(page), top, 'kept');

  // A drag that begins on one of its buttons doesn't press it. Let go of near where it was, it's back there, and so is the other bar.
  const close = await middle(barOf(page).locator('button').last());
  await drag(page, close, { x: close.x + home.x - top.x + 9, y: close.y + home.y - top.y - 9 });
  assert.deepEqual(await boxOf(page), home);
  assert.equal(await page.evaluate(() => localStorage.getItem('hetu-desk:picked-place')), null);
  assert.equal(await page.locator('.picked.moved').count(), 0);
  await press(page, 'b', { modifiers: ['Shift'] });
  assert.equal((await boxOf(page)).y, home.y);
  assert.deepEqual(errors, []);
});

test('the arrow keys move it by its grip, and it keeps clear of the board’s buttons', async (t) => {
  const { page, errors } = await openDesk(t, board);
  await tab(page, 'own').click();
  await press(page, 'a');
  const home = await boxOf(page);
  await barOf(page).locator('.picked-grip').focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.ok((await boxOf(page)).y < home.y - 10);
  const add = await page.locator('.add').boundingBox();
  await drag(page, await middle(barOf(page).locator('.picked-grip')), { x: add.x - home.width + 40, y: add.y + 26 });
  const by = await boxOf(page);
  assert.ok(
    by.x + by.width <= add.x - 7 || by.y + by.height <= add.y - 7,
    `beside or over the +: ${JSON.stringify([by, add])}`,
  );
  assert.deepEqual(errors, []);
});
