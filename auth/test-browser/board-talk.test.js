// The Work chat of a whole board (desk/agents/board-talk.js), in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const slider = (id, name, x, y) => ({ id, app: 'slider', name, x, y, w: 288, h: 168 }),
  wave = (id, name, x, y) => ({ id, app: 'wave', name, x, y, w: 288, h: 168 });
const LAYOUT = {
  panes: [slider('speed', 'Speed', 0, 0), slider('depth', 'Depth', 0, 264), wave('slow', 'Slow wave', 480, 0)],
  cables: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }],
};
const shots = (page) => async (name) => {
  if (!process.env.PICTURES) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
};

test('a board’s chat lies beside it, answers, and its changes wait for Apply', async (t) => {
  const d = await openWithMac(
      t,
      [
        ['first', 'First', LAYOUT],
        ['second', 'Second', { panes: [slider('else', 'Else', 0, 0)], cables: [] }],
      ],
      { scale: 2, passkey: true },
    ),
    { page, say, use, next } = d,
    shot = shots(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  await tab(page, 'first').click();
  const sign = page.locator('.board-talk'),
    chat = page.locator('.leaf.talk.of-board');
  await sign.waitFor();
  await card(page, 'speed').evaluate((x) => Promise.all(x.getAnimations().map((a) => a.finished))); // it grows as the board opens
  const before = await card(page, 'speed').boundingBox();
  await sign.click();
  await chat.getByText('Ask about this board').waitFor();
  assert.deepEqual(await card(page, 'speed').boundingBox(), before, 'no card moves');
  assert.equal(await chat.getByRole('tab').count(), 0, 'a board has no Story');
  await shot('1-open');
  const field = chat.locator('.talk-write .chat-field');
  await field.fill('Let Depth set the wave’s speed instead');
  await field.press('Enter');
  const job = await next(0);
  assert.match(job.request.system, /chat of a board/);
  await say(
    job,
    { took: true },
    { text: 'You’d like Depth in place of Speed. I’ll look at the cords first.', new: true },
  );
  await use(job, 'card_read');
  await chat.getByText('Read the board').waitFor();
  await shot('2-at-work');
  const got = await use(job, 'card_suggest', {
    board: [
      {
        tool: 'board_cords',
        args: {
          unplug: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }],
          plug: [{ from: 'depth', out: 'level', to: 'slow', in: 'speed' }],
        },
      },
    ],
    why: 'Depth then sets it alone.',
  });
  assert.ok(!got.result.isError, got.result.content[0].text);
  await say(
    job,
    { text: '[[card:depth]] would set the speed of [[card:slow]] once you apply it.', new: true },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await chat.getByText('Claude Code suggested 2 changes').waitFor();
  await shot('3-suggested');
  await page.waitForTimeout(700); // it rests for a moment after it's drawn
  await chat.getByRole('button', { name: 'Apply' }).click();
  await until(
    'the cord is changed',
    async () => {
      const { boards } = await (await page.request.get(`${d.base}/desk/api/state`)).json();
      return boards.find((b) => b.id === 'first').layout.cables.map((c) => c.from);
    },
    (x) => x.join() === 'depth',
  );
  await shot('4-applied');

  // It goes with its board.
  await tab(page, 'second').click();
  await until(
    'the first board’s chat is away',
    () => chat.count(),
    (n) => n === 0,
  );
  await sign.click();
  await chat.getByText('Ask about this board').waitFor();
  await tab(page, 'first').click();
  await sign.click();
  await chat.getByText('Let Depth set').waitFor();

  // Work on a card goes on in that card's chat, which a press opens.
  await card(page, 'speed').locator('[data-act="talk"]').click();
  await page.locator('.pane .leaf.talk').waitFor();
  assert.equal(await chat.count(), 0);
  assert.deepEqual(errors, []);
});

test('it reaches the bottom, also once a card’s chat was made lower by its corner', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', LAYOUT]], { scale: 2 }),
    shot = shots(page),
    chat = page.locator('.leaf.talk.of-board');
  await page.evaluate(() => localStorage.setItem('hetu-desk:windows', JSON.stringify({ talk: [420, 560] })));
  await page.reload();
  await page.locator('.board-talk').click();
  await chat.locator('.talk-set').waitFor();
  for (const height of [1300, 900, 520]) {
    await page.setViewportSize({ width: 1400, height });
    const { y, height: high } = await chat.boundingBox(),
      field = await chat.locator('.talk-write').boundingBox();
    assert.equal(Math.round(y + high), height);
    assert.ok(field.y + field.height <= height && field.y + field.height > height - 20, 'the field is at its foot');
    await shot(`6-high-${height}`);
  }
});

test('on a phone it’s in the board’s menu, and covers the lower part', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', LAYOUT]], {
      viewport: { width: 390, height: 844 },
      scale: 2,
    }),
    shot = shots(page);
  await page.reload();
  await page.locator('body.can-board-talk').waitFor();
  await page.getByRole('button', { name: 'Board settings' }).click();
  await page.getByRole('menuitem', { name: 'Chat', exact: true }).click();
  await page.locator('.leaf.talk.of-board').getByText('Ask about this board').waitFor();
  const bar = await page.locator('.board-panel .xray-bar').boundingBox(),
    close = await page.locator('.board-panel').getByRole('button', { name: 'Close', exact: true }).boundingBox();
  assert.ok(close.x + close.width <= bar.x + bar.width, 'all of its bar fits');
  const aim = page.locator('.board-panel [data-act="aim"]');
  await aim.click(); // the handle to resize the panel lies over the bar's edge, not over its buttons
  assert.equal(await aim.getAttribute('aria-pressed'), 'true');
  await aim.click();
  await shot('5-phone');
});

test('without Claude Code on a computer there’s no button for it', async (t) => {
  const { openDesk } = await import('./open.js'),
    { page } = await openDesk(t, [['first', 'First', LAYOUT]], { ai: true });
  await tab(page, 'first').click();
  await card(page, 'speed').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.board-talk:visible').count(), 0);
});
