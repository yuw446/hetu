// The side bar's edge (desk/boards/bar-edge.js): pulled wider and narrower, with the cards staying where they are on the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const BOARDS = Array.from({ length: 14 }, (_, i) => [
  `b${i}`,
  `Board ${i}`,
  { panes: [{ id: `s${i}`, app: 'slider', value: 0.2, x: 500, y: 100, w: 288, h: 168 }] },
]);
const wide = (page) => page.evaluate(() => document.querySelector('.bar').getBoundingClientRect().width);
const narrow = (page) => page.evaluate(() => document.body.classList.contains('narrow'));
const is = (page, w) =>
  until(
    `it is ${w} wide`,
    () => wide(page),
    (x) => Math.abs(x - w) < 1,
  );

async function pull(page, to, { drop = true } = {}) {
  const x = await wide(page);
  await page.mouse.move(x, 500);
  await page.mouse.down();
  await page.mouse.move((x + to) / 2, 505, { steps: 4 });
  await page.mouse.move(to, 505, { steps: 4 });
  if (drop) await page.mouse.up();
}

test('the side bar is pulled wider, narrower and to only its icons, and the cards stay put', async (t) => {
  const { page, errors, saved } = await openDesk(t, BOARDS);
  await page.locator('.bar-edge').waitFor();
  await tab(page, 'b0').click();
  await card(page, 's0').waitFor();
  const at = async () => Math.round((await card(page, 's0').boundingBox()).x),
    was = 600; // 500 on a board at 60%, 60 from its left, beside a bar of 240
  await until('the card has settled', at, (x) => x === was);

  await pull(page, 340, { drop: false });
  await is(page, 340);
  assert.equal(await at(), was, 'while it is pulled');
  await page.mouse.up();
  await is(page, 340);
  assert.equal(await at(), was);
  assert.equal(
    await page.evaluate(() => Math.round(document.querySelector('.stage').getBoundingClientRect().left)),
    340,
  );
  await until(
    'the board has it',
    async () => (await saved('b0')).layout.camera.x,
    (x) => x === -40,
  );
  await page.reload();
  await page.locator('.bar-edge').waitFor(); // it comes after the board
  await is(page, 340);

  await pull(page, 160);
  await is(page, 208);
  await pull(page, 2000);
  await is(page, 480);
  await pull(page, 80);
  await is(page, 52);
  assert.equal(await narrow(page), true);
  assert.equal(await at(), was);
  await pull(page, 300);
  await is(page, 300);
  assert.equal(await narrow(page), false);
  assert.equal(await at(), was);

  await page.locator('.bar-edge').dblclick();
  await is(page, 240);
  await page.locator('.bar-edge').focus();
  await page.keyboard.press('ArrowRight');
  await until(
    'a key makes it wider',
    () => wide(page),
    (x) => x > 240,
  );
  await page.keyboard.press('Enter');
  await is(page, 240);
  for (let i = 0; i < 9 && !(await narrow(page)); i++) await page.keyboard.press('ArrowLeft');
  await is(page, 52);
  await page.keyboard.press('ArrowRight');
  await is(page, 208);
  // The button for a narrow bar gives back the width it had.
  await pull(page, 300);
  await page.locator('.bar-narrow').click();
  await is(page, 52);
  await page.locator('.bar-narrow').click();
  await is(page, 300);
  assert.equal(await at(), was);
  assert.equal(await page.evaluate(() => document.body.className.includes('pull')), false);
  assert.deepEqual(errors, []);
});
