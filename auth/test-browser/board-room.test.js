// What floats over the board stands in the board's own room (desk/boards/room.css), beside the open chat and not under it. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { tab, until } from './use.js';

const LAYOUT = { panes: [{ id: 'one', app: 'slider', value: 0.2, x: 40, y: 120, w: 288, h: 168 }] };
/** Everything that floats over the board and may be there while the chat is open. */
const FLOATS = [
  ...[
    'toast',
    'load-note',
    'starts-bar',
    'picked',
    'picked undo',
    'picked news-bar',
    'tour',
    'card-root gate',
    'judge',
    'doing-bar',
  ],
  ...['spend', 'spend who-card', 'spend wrong', 'panel', 'trouble', 'hold-keys right', 'zoom', 'load-panel spend'],
];
const shot = async (page, name) => {
  if (!process.env.PICTURES) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
};
/** A board on which an agent put two cards that wait for Start. */
async function open(t, viewport) {
  const d = await openWithMac(t, [['own', 'Own', LAYOUT]], { viewport });
  for (let i = 0; i < 2; i++)
    await d.agent('board_add_card', { board: 'own', kind: 'claude', prompt: 'Write a line.' });
  if (viewport.width < 700) await d.page.goto(`${d.base}/?board=own`);
  else {
    await d.page.reload();
    await tab(d.page, 'own').click();
  }
  await d.page.locator('.risk-line', { hasText: ', with ' }).waitFor(); // the AIs come last and make it wider
  return d;
}
const box = (page, s) =>
  page
    .locator(s)
    .filter({ visible: true })
    .first()
    .evaluate((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
/** Stand-ins for all of them, straight on the page as the real ones are, with more words than fit: which go out of the board's room. */
const outside = (page) =>
  page.evaluate((all) => {
    const board = [...document.querySelectorAll('.stage, .deck')].find((n) => n.offsetWidth).getBoundingClientRect(),
      out = [];
    for (const name of all) {
      const n = document.createElement('div');
      n.className = name;
      n.textContent = /zoom|hold-keys/.test(name) ? '100%' : 'Words that go on for a while. '.repeat(12); // those two hold only buttons
      n.style.cssText = 'animation: none; transition: none; white-space: normal';
      document.body.append(n);
      const r = n.getBoundingClientRect();
      if (r.width && (r.left < board.left || r.right > board.right + 0.5 || r.bottom > board.bottom + 0.5))
        out.push([name, ...[r.left, r.top, r.right, r.bottom].map(Math.round)]);
      n.remove();
    }
    return out;
  }, FLOATS);

test('Start and all else that floats stands beside the chat, follows its edge, and goes back', async (t) => {
  const { page } = await open(t, { width: 1440, height: 900 });
  const mid = async (what) =>
      until(
        what,
        async () => ({ bar: await box(page, '.starts-bar'), board: await box(page, '.stage') }),
        ({ bar, board }) => bar.left >= board.left && bar.right <= board.right,
      ),
    before = await mid('in the middle of the board');
  await shot(page, 'closed');
  await page.locator('.board-talk').click();
  await page.locator('.xray').waitFor();
  const beside = await mid('beside the chat'),
    chat = await box(page, '.xray');
  assert.equal(beside.board.right, chat.left);
  assert.ok(beside.bar.right <= chat.left);
  assert.deepEqual(await outside(page), []);
  await shot(page, 'open');
  const grip = await page.locator('.xray-grip:visible').boundingBox();
  await page.mouse.move(grip.x + 2, 400);
  await page.mouse.down();
  await page.mouse.move(grip.x - 300, 400, { steps: 4 });
  const pulled = await until(
    'the chat is wider',
    () => mid('and while its edge is pulled'),
    (x) => x.board.right < beside.board.right - 100,
  );
  await page.mouse.up();
  assert.ok(pulled.bar.right <= pulled.board.right);
  assert.deepEqual(await outside(page), []);
  await shot(page, 'wide-chat');
  await page.locator('.xray').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.xray').waitFor({ state: 'detached' });
  assert.deepEqual(await mid('back in the middle'), before);
});

test('on a phone what floats stands over the chat', async (t) => {
  const { page } = await open(t, { width: 390, height: 844 });
  await shot(page, 'phone-closed');
  await page.evaluate(() => document.querySelector('.board-talk').click());
  await page.locator('.xray').waitFor();
  const chat = await box(page, '.xray'),
    bar = await box(page, '.starts-bar');
  assert.ok(bar.bottom <= chat.top, JSON.stringify({ bar, chat }));
  await shot(page, 'phone-open');
});
