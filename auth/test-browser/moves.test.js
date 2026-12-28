// A board that's choppy only while they move it (boards/moves.js): a line is kept and says what the frames went to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

test('a choppy move leaves a line, and a smooth one none', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true });
  await tab(page, 'own').click();
  const lines = async () => (await agent('board_performance', { board: 'own' })).lines;
  await page.waitForFunction(() => document.querySelector('.load-chip')); // the part that looks came
  await page.waitForTimeout(13_000); // a board that was just opened isn't judged
  /** The view goes to and fro for about two seconds. */
  const pan = async () => {
    const { x, y, width, height } = await page.locator('.stage').boundingBox(),
      end = Date.now() + 2000;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    for (let i = 1; Date.now() < end; i++) {
      await page.mouse.move(x + width / 2 + 10 * i, y + height / 2);
      await page.waitForTimeout(10);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
  };
  for (let i = 0; i < 3; i++) await pan();
  assert.deepEqual(await lines(), []);
  await page.evaluate(() => {
    addEventListener('pointermove', (e) => {
      const until = performance.now() + 70;
      while (e.buttons && performance.now() < until);
    });
  });
  for (let i = 0; i < 3; i++) await pan();
  const [l] = await until('a line for the move', lines, (all) => all.length > 0);
  assert.deepEqual([l.why, l.fran_was], ['move', 'moving the view']);
  assert.ok(l.latest.frames_a_second < 20 && l.latest.late > 500, JSON.stringify(l.latest));
  assert.ok(l.latest.page_code > 400, JSON.stringify(l.latest));
  assert.deepEqual(errors, []);
});
