// The line where Claude Code summed a chat up, and "Summarize and go on" (agents/talk-summed.js, talk-who.js), on a desk in a real browser with a pretend
// Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

test('a long chat can be summed up, and says where it was', async (t) => {
  const { agent, page, say, use, next, errors } = await openWithMac(
    t,
    [['first', 'First', { panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 500, y: 0, w: 288, h: 168 }] }]],
    { scale: 2 },
  );
  const made = await agent('artifact_make', { about: 'Breath', name: 'Breath', code: '<p>one</p>', board: 'first' });
  await page.reload();
  await tab(page, 'first').click();
  await card(page, made.card).locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    line = chat.locator('.talk-summed'),
    pause = (ms) => new Promise((r) => setTimeout(r, ms)),
    shot = async (name, what = chat) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await pause(100);
        await what.screenshot({ path: path.join(process.env.PICTURES, `${name}-${colorScheme}.png`) });
      }
      await page.emulateMedia({ colorScheme: 'light' });
    };
  const send = async (words, n) => {
    await field.fill(words);
    await field.press('Enter');
    const job = await next(n);
    await say(job, { took: true });
    return job;
  };
  const menu = () => chat.locator('.talk-set').click(),
    item = page
      .getByRole('menuitem', { name: 'Summarize and go on' })
      .or(page.getByRole('menuitemcheckbox', { name: 'Summarize and go on' }));
  let job = await send('What does it do?', 0);
  await say(job, { text: 'It shows a breath that comes and goes.', new: true }, { done: true, held: 30_000 });
  await chat.getByText('It shows a breath').waitFor();
  await menu();
  await page.getByText('Start fresh').waitFor();
  assert.equal(await item.count(), 0, 'a short chat has nothing to sum up');
  await page.keyboard.press('Escape');
  job = await send('Can it be slower?', 1);
  await say(job, { text: 'Yes, by its speed.', new: true }, { done: true, held: 182_000 });
  await chat.getByText('Yes, by its speed').waitFor();
  await pause(300);
  await menu();
  await item.waitFor();
  await shot('1-menu', page);
  await item.click();
  await page.getByText('It summarizes the earlier messages first').waitFor();
  await menu();
  await shot('2-asked', page);
  await page.keyboard.press('Escape');
  job = await send('Make it green, then', 2);
  assert.equal(job.request.sum, true);
  await say(job, { sums: 'begins' });
  await chat.getByText('Summarizing earlier messages').waitFor();
  await shot('3-summarizing');
  await say(job, { sums: 'done', from: 182_000, to: 9400 });
  await line.waitFor();
  await say(job, { text: 'I’ll read the card first.', new: true });
  await use(job, 'card_read');
  await pause(300);
  await shot('4-going');
  await say(job, { text: 'It’s green now, and as slow as before.', new: true }, { done: true, held: 14_000 });
  await chat.getByText('It’s green now').waitFor();
  await chat.locator('.talk-live').waitFor({ state: 'detached' });
  await shot('5-done');
  assert.deepEqual(
    await chat
      .locator('.talk-steps > ul')
      .last()
      .locator(':scope > li')
      .evaluateAll((all) => all.map((x) => x.className.split(' ').at(-1))),
    ['talk-summed', 'talk-says', 'talk-roll'],
    'where it was',
  );
  // Behind the info icon.
  if (!(await line.isVisible())) await chat.locator('.chat-fold').last().click();
  const press = line.locator('button');
  await press.focus();
  await page.keyboard.press('Enter');
  await line.getByText('now 9.4k tokens instead of 182k').waitFor();
  assert.equal(await press.getAttribute('aria-expanded'), 'true');
  await shot('6-more');
  // On a phone, by touch, and one that failed.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await pause(500);
  job = await send('And round', 3);
  await say(
    job,
    { sums: 'begins' },
    { sums: 'failed' },
    { text: 'It’s round.', new: true },
    { done: true, held: 90_000 },
  );
  await chat.getByText('It’s round.').waitFor();
  await chat.locator('.talk-live').waitFor({ state: 'detached' });
  await shot('7-phone');
  assert.deepEqual(errors, []);
});
