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

const told = (r) => JSON.parse(r.result.content[0].text);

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

test('an offer to make a slider yours does it, says yes, and leaves its place, settings and cords', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(
    t,
    [
      [
        'first',
        'First',
        { panes: [{ id: 'speed', app: 'slider', name: 'Speed', value: 0.3, x: 500, y: 0, w: 288, h: 168 }] },
      ],
    ],
    { scale: 2 },
  );
  await tab(page, 'first').click();
  await card(page, 'speed').locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    mine = chat.getByRole('button', { name: 'Make it yours, then go on', exact: true }),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  await field.fill('Can this be a dial?');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_suggest', {
    offer: 'Shall I make this slider yours and draw it as a dial?',
    make_yours: 'speed',
  });
  await say(job, { text: 'Its settings can’t draw a dial, but its code can.', new: true }, { done: true });
  await mine.waitFor();
  await shot('5-make-yours');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('6-make-yours-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await pause(700);
  await mine.click();
  const more = await next(1);
  assert.match(
    more.request.words,
    /^Fran wrote:\nYes, do that: “Shall I make this slider yours and draw it as a dial\?”\n/,
  );
  assert.match(more.request.words, /a custom card, with code of its own/, 'it was made theirs before the yes');
  assert.equal(await mine.count(), 0);
  const read = await use(more, 'card_read');
  assert.match(JSON.stringify(read), /hetu\./);
  await shot('7-made');
  assert.deepEqual(errors, []);
});

test('in the chat of a board the button names the card it makes yours, and the chat goes on there', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(
    t,
    [
      [
        'first',
        'First',
        { panes: [{ id: 'speed', app: 'slider', name: 'How fast the waves come in', x: 500, y: 0, w: 288, h: 168 }] },
      ],
    ],
    { scale: 2 },
  );
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  const chat = page.locator('.leaf.talk:not(.leaving), .of-board').first(),
    field = page.locator('.talk-write .chat-field'),
    mine = page.getByRole('button', { name: /^Make “How fast the…” yours, then go on$/ });
  await field.fill('Can the slider be a dial?');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  const seen = told(await use(job, 'card_read'));
  assert.equal(seen.cards.find((c) => c.card === 'speed').can_be_made_yours, true);
  await use(job, 'card_suggest', { offer: 'Shall I make it yours and draw it as a dial?', make_yours: 'speed' });
  await say(job, { text: 'Its code can.', new: true }, { done: true });
  await mine.waitFor();
  if (process.env.PICTURES) {
    await chat.evaluate((n) => (n.style.width = '240px'));
    await pause(400);
    await page.screenshot({ path: path.join(process.env.PICTURES, '8-board.png') });
  }
  await pause(700);
  await mine.click();
  const more = await next(1);
  assert.match(more.request.words, /^Fran wrote:\nYes, do that: “Shall I make it yours/);
  const now = told(await use(more, 'card_read'));
  assert.equal(now.cards.find((c) => c.card === 'speed').kind, 'artifact');
  assert.deepEqual(errors, []);
});
