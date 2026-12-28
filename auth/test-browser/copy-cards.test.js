// Cards copied on one board and pasted on another, in a browser (desk/boards/copying.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const pane = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 336, h: 264, ...more });

test('cards are copied and pasted, on the same board and on another', async (t) => {
  const { page, errors, saved } = await openDesk(
    t,
    [
      [
        'one',
        'One',
        {
          panes: [
            pane('a', 'ai', 0, 0, { title: 'Ask it' }),
            pane('b', 'ai', 0, 400, { title: 'And then' }),
            pane('w', 'wave', 500, 0, { value: 0.8 }),
          ],
          cables: [{ from: 'a', out: 'text', to: 'b', in: 'text' }],
        },
      ],
      ['two', 'Two', { panes: [pane('z', 'wave', 0, 0)] }],
    ],
    { ai: true },
  );
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const shot = async (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}-${name}.png` }),
    bar = (id) => card(page, id).locator('.pane-bar .title').first(),
    clip = () => page.evaluate(() => navigator.clipboard.readText()),
    on = async (id) => (await saved(id)).layout,
    many = (id, n) =>
      until(
        `${n} cards on ${id}`,
        () => on(id),
        (l) => l.panes.length === n,
      );
  await tab(page, 'one').click();

  // Two with a cord between them, to another board, where the mouse is.
  for (const id of ['a', 'b']) await bar(id).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+c');
  await page.getByText('2 cards copied').waitFor();
  await shot('1-copied');
  await until('their names are on the clipboard', clip, (x) => x === 'Ask it\nAnd then');
  await tab(page, 'two').click();
  await page.mouse.move(900, 400);
  await page.keyboard.press('Control+v');
  const two = await many('two', 3);
  await until(
    'the cord between them is drawn',
    () => page.locator('.cord').count(),
    (n) => n >= 1,
  );
  await page.waitForTimeout(400);
  await shot('2-pasted');
  assert.equal(two.cables.length, 1);
  assert.ok(!two.panes.some((p) => ['a', 'b'].includes(p.id)), 'they are new cards');
  assert.equal(await page.locator('.pane.chosen').count(), 2);
  await page.locator('.undo').getByText('2 cards pasted').waitFor();
  const { camera } = two,
    stage = await page.locator('.stage').boundingBox(),
    made = two.panes.filter((p) => p.id !== 'z'),
    mid = {
      x: (Math.min(...made.map((p) => p.x)) + Math.max(...made.map((p) => p.x + p.w))) / 2,
      y: (Math.min(...made.map((p) => p.y)) + Math.max(...made.map((p) => p.y + p.h))) / 2,
    };
  assert.ok(Math.abs(mid.x * camera.scale + camera.x + stage.x - 900) < 60, `beside the mouse: ${JSON.stringify(mid)}`);
  // Again at the same place: beside those, not on them.
  await page.keyboard.press('Control+v');
  const more = (await many('two', 5)).panes;
  for (const p of more)
    for (const q of more)
      if (p !== q)
        assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, 'none covers another');
  await page.keyboard.press('Control+z');
  await many('two', 3);
  assert.equal((await on('one')).panes.length, 3, 'the first ones stay');

  // Something else was copied since: the keys are for that.
  await page.evaluate(() => navigator.clipboard.writeText('A recipe'));
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(700);
  assert.equal((await on('two')).panes.length, 3);

  // By menu, as with a finger.
  await tab(page, 'one').click();
  await page.keyboard.press('Escape');
  await bar('w').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
  await shot('3-menu');
  await page.getByRole('menuitem', { name: /^Copy, to paste anywhere/ }).click();
  await page.mouse.click(1000, 700, { button: 'right' });
  await shot('4-paste-menu');
  await page.getByRole('menuitem', { name: /^Paste “/ }).click();
  const one = await many('one', 4);
  assert.deepEqual(
    one.panes.filter((p) => p.app === 'wave').map((p) => p.value),
    [0.8, 0.8],
  );
  await page.waitForTimeout(400);

  // Words that are chosen are what's copied, and a field keeps the keys.
  await page.keyboard.press('Escape');
  const field = card(page, 'a').locator('textarea').first();
  await field.fill('Some words');
  await field.press('Control+a');
  await field.press('Control+c');
  await until('the words', clip, (x) => x === 'Some words');
  await field.press('End');
  await field.press('Control+v');
  assert.equal(await field.inputValue(), 'Some wordsSome words');
  assert.equal((await on('one')).panes.length, 4);

  // Words chosen before a card's bar is pressed are let go of, so the card is copied.
  await page.evaluate(() => {
    const words = document.createRange();
    words.selectNodeContents(document.querySelector('.pane[data-id="a"] .pane-body'));
    getSelection().removeAllRanges();
    getSelection().addRange(words);
  });
  assert.ok(await page.evaluate(() => String(getSelection())));

  // A card that was closed since can't be pasted, and says so.
  await bar('w').click();
  await page.keyboard.press('Control+c');
  await page.getByText(/copied$/).waitFor();
  await page.keyboard.press('Delete');
  await many('one', 3);
  await page.mouse.move(1000, 700);
  await page.keyboard.press('Control+v');
  await page.getByText('That card was closed since, so nothing was pasted.').waitFor();
  await shot('5-gone');
  assert.deepEqual(errors, []);
});
