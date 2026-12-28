// The button under an answer that ends with an offer (agents/next-step.js), on a desk in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

test('one press says yes to what an answer offers, and the button goes with it', async (t) => {
  const { agent, page, say, use, next, errors } = await openWithMac(
    t,
    [['first', 'First', { panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 500, y: 0, w: 288, h: 168 }] }]],
    { scale: 2 },
  );
  const made = await agent('artifact_make', {
    about: 'Draws a breath',
    name: 'Breath',
    code: '<p>one</p>',
    board: 'first',
  });
  await page.reload();
  await tab(page, 'first').click();
  await card(page, made.card).locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    yes = chat.getByRole('button', { name: 'Yes, do that' }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      await chat.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await field.fill('Why does the breath always go at the same pace?');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read');
  await use(job, 'card_suggest', { offer: 'Shall I give it a speed inlet and plug [[card:speed]] into it?' });
  await say(
    job,
    { text: 'Its pace is written in the code, and nothing on the board can change it.', new: true },
    { done: true },
  );
  await yes.waitFor();
  assert.equal(await yes.count(), 1);
  await shot('1-offer');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('2-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    const was = await chat.evaluate((n) => n.style.width);
    await chat.evaluate((n) => (n.style.width = '240px'));
    await shot('3-narrow');
    await chat.evaluate((n, w) => (n.style.width = w), was);
  }
  await pause(700); // a button that just came takes no press for a moment
  await yes.click();
  const more = await next(1);
  assert.match(more.request.words, /^Fran wrote:\nYes, do that\.\n/);
  await chat.locator('.talk-you').getByText('Yes, do that.').waitFor();
  await until(
    'the button goes',
    () => yes.count(),
    (n) => n === 0,
  );
  await shot('4-pressed');
  await say(more, { took: true });
  await say(more, { text: 'I’ve added it.', new: true }, { done: true });
  await chat.getByText('I’ve added it.').waitFor();
  assert.equal(await yes.count(), 0);
  assert.deepEqual(errors, []);
});
