// The line round a board while an AI is on it (desk/boards/rim.js) goes round what shows of the board, also beside the open chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithMac } from './mac.js';
import { tab, until } from './use.js';

const LAYOUT = { panes: [{ id: 'one', app: 'slider', value: 0.2, x: 40, y: 120, w: 288, h: 168 }] };
/** Where the line, the board's room and what's at its top are now. */
const places = (page) =>
  page.evaluate(() => {
    const box = (s) => {
        const r = [...document.querySelectorAll(s)].map((n) => n.getBoundingClientRect()).find((x) => x.width);
        return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null;
      },
      name = document.querySelector('.rim > span');
    return {
      line: box('.rim'),
      board: box('.stage') || box('.deck'),
      chat: box('.xray'),
      name: getComputedStyle(name).clipPath === 'none' ? box('.rim > span') : null,
      lock: box('.board-access') || box('.goes'),
      who: box('.who'),
    };
  });
/** Wait until the line goes round the board, whose right edge is there or further left. */
const same = (page, what, right = Infinity) =>
  until(
    what,
    () => places(page),
    (p) => String(p.line) === String(p.board) && p.line[2] <= right,
  );
async function open(t, viewport) {
  const d = await openWithMac(t, [['own', 'Own', LAYOUT]], { viewport });
  await d.agent('board_get', { board: 'own' });
  if (viewport.width < 700) await d.page.goto(`${d.base}/?board=own`);
  else {
    await d.page.reload();
    await tab(d.page, 'own').click();
  }
  await d.page.locator('.rim.on').waitFor();
  return d;
}

test('the line ends where the chat begins, at any width, and goes back when it closes', async (t) => {
  const { page } = await open(t, { width: 1280, height: 800 });
  const before = await same(page, 'round the whole board');
  assert.equal(before.line[2], 1280);
  await page.locator('.board-talk').click();
  await page.locator('.xray').waitFor();
  const beside = await same(page, 'round what the chat leaves');
  assert.equal(beside.line[2], beside.chat[0]);
  assert.ok(beside.name[0] >= beside.lock[2], 'the name is clear of the buttons');
  assert.ok(beside.name[2] <= beside.who[0], 'and of the icons');
  const grip = await page.locator('.xray-grip:visible').boundingBox(),
    x = grip.x + 2; // the part outside the panel
  await page.mouse.move(x, 400);
  await page.mouse.down();
  await page.mouse.move(x - 150, 400, { steps: 4 });
  await page.mouse.up();
  const wider = await same(page, 'and a wider one', beside.line[2] - 100);
  assert.equal(wider.name, null, 'with no room for the name, the icons say who');
  await page.locator('.xray').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.xray').waitFor({ state: 'detached' });
  assert.deepEqual((await same(page, 'round it all again')).line, before.line);
});

test('on a phone the line ends above the chat', async (t) => {
  const { page } = await open(t, { width: 390, height: 844 });
  await page.evaluate(() => document.querySelector('.board-talk').click());
  await page.locator('.xray').waitFor();
  const p = await same(page, 'round the cards');
  assert.equal(p.line[3], p.chat[1]);
});
