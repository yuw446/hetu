// Naming something on another board in a chat (desk/agents/talk-links.js, src/agents/elsewhere.js): the list, the chips with their board, what was read, and
// a plan that goes there. With PICTURES=<folder> it leaves pictures there, and SIZE=<width>x<height> and DARK=1 say how.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { tab } from './use.js';

const slider = (id, name, y) => ({ id, app: 'slider', name, value: 0.5, x: 0, y, w: 288, h: 168 });
const FIRST = { panes: [slider('dial', 'Brightness', 0), slider('low', 'Speed', 264)], cables: [] },
  THIRD = { panes: [slider('rose', 'Rose', 0)], cables: [] },
  OTHER = { panes: [slider('lamp', 'Lamp', 0), slider('stairs', 'Stairs', 264)], cables: [] };
const [width, height] = (process.env.SIZE || '1440x900').split('x').map(Number);

test('a card and a board elsewhere are named with @ or a link, and a plan goes there', async (t) => {
  const d = await openWithMac(
      t,
      [
        ['first', 'Morning board', FIRST],
        ['other', 'Studio plans', OTHER],
        ['third', 'Garden', THIRD],
      ],
      { scale: 2, passkey: true, viewport: { width, height } },
    ),
    { page, say, use, next } = d,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DARK) await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  const panel = page.locator('.board-panel'),
    field = panel.locator('.chat-field'),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      if (process.env.DARK) await page.evaluate(() => (document.documentElement.dataset.scheme = 'dark'));
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await field.pressSequentially('Make Brightness fade like @Lam');
  await panel.getByRole('option', { name: /Lamp.*Studio plans/ }).waitFor();
  await shot('1-list');
  await field.press('Enter');
  await field.pressSequentially('does. The rest is on ');
  // An address of this Hetu that's pasted becomes a chip with the board's name.
  await field.evaluate((n, href) => {
    const data = new DataTransfer();
    data.setData('text/plain', href);
    n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, `${d.base}/?board=other`);
  assert.equal(
    await field.evaluate((n) => n.value),
    'Make Brightness fade like Lamp does. The rest is on Studio plans ',
  );
  assert.deepEqual(await field.locator('.talk-card').allTextContents(), ['LampStudio plans', 'Studio plans']);
  await shot('2-named');
  await field.pressSequentially('and @Ros');
  await panel.getByRole('option', { name: /Rose.*Garden/ }).waitFor();
  await field.press('Enter');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  const tool = async (name, args) => JSON.parse((await use(job, name, args)).result.content[0].text);
  await say(job, { text: 'I’ll look at how Lamp fades on Studio plans first.', new: true });
  assert.equal((await tool('card_read', { card: 'lamp' })).on_another_board, 'Studio plans');
  assert.equal((await tool('card_read', { elsewhere: 'other' })).cards.length, 2);
  const plan = 'Both boards should fade in the same time.\n\n[[card:lamp]]: give out its fade time.';
  assert.ok((await tool('card_suggest', { plan, for_board: 'other' })).waits);
  await say(
    job,
    {
      text: '[[card:lamp]] fades in 3 seconds, and [[card:dial]] at once. The plan below lets both use one time.',
      new: true,
    },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  const box = panel.getByRole('region', { name: 'A plan for Studio plans' });
  await box.waitFor();
  await box.getByText('It may read Rose on Garden.').waitFor();
  await shot('3-answer');
  await panel.locator('.talk-roll button').last().click();
  await panel.getByText('Read Lamp, on Studio plans').waitFor();
  await panel.getByText('Read the board Studio plans').waitFor();
  await shot('4-steps');
  await page.waitForTimeout(1200);
  await box.getByRole('button', { name: 'Go on there' }).click();
  await panel.getByText('The plan you said yes to').waitFor();
  assert.equal(await tab(page, 'other').getAttribute('aria-current'), 'page', 'the other board is open');
  await shot('5-there');
  // What it then suggests for this board says where else it read, and so does a list for several cards.
  const there = await next(1);
  await say(there, { took: true });
  const does = async (name, args) => JSON.parse((await use(there, name, args)).result.content[0].text);
  await does('card_read', {});
  await does('card_read', { card: 'rose' });
  const step = { tool: 'board_add_card', args: { kind: 'button' } };
  const got = await does('card_suggest', { board: [step], why: 'One press starts both.' });
  assert.ok(got.suggested, JSON.stringify(got));
  await say(there, { text: 'A button can start both.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await panel.getByText('It read from Morning board and Garden.').waitFor();
  await shot('6-suggested-there');
  assert.deepEqual(errors, []);
});
