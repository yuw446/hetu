// What a Work chat passed on to Hetu's feedback (agents/talk-passed.js), on a desk in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const pause = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
const TITLE = 'Style card: give its pictures out by an outlet';

test('what Hetu lacks stands under the answer with where its ticket is, and is taken back with a press', async (t) => {
  const { page, say, use, next, errors } = await openWithMac(
    t,
    [['first', 'First', { panes: [{ id: 'look', app: 'style', name: 'Red', x: 0, y: 0, w: 360, h: 420 }] }]],
    { scale: 2 },
  );
  await tab(page, 'first').click();
  await card(page, 'look').locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.talk-write .chat-field'),
    line = chat.locator('.talk-passed'),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await pause(400);
      await chat.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    },
    states = async (name) => {
      if (!process.env.PICTURES) return;
      await shot(name);
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot(`${name}-dark`);
      await page.emulateMedia({ colorScheme: 'light' });
      const was = await chat.evaluate((n) => [n.style.width, (n.style.width = '240px')][0]);
      await shot(`${name}-narrow`);
      await chat.evaluate((n, w) => (n.style.width = w), was);
    };
  const ask = async (n, words) => {
    await field.fill(words);
    await field.press('Enter');
    const job = await next(n);
    await say(job, { took: true });
    await use(job, 'card_read');
    await use(job, 'card_suggest', {
      lacks: {
        title: TITLE,
        missing:
          'The Style card has one outlet, for the style. Its pictures can’t go into a Picture card by themselves.',
      },
    });
    await say(
      job,
      {
        text: 'The Style card can’t do that yet. Until it can, an Image card beside it gives out one picture.',
        new: true,
      },
      { done: true },
    );
  };
  await ask(0, 'consider giving this card an image pass through outlet');
  await line.getByText('New').waitFor();
  assert.equal(await line.locator('q').textContent(), TITLE);
  assert.ok(await line.evaluate((n) => n.scrollWidth <= n.clientWidth));
  await states('1-new');
  const tickets = () => page.evaluate(async () => (await (await fetch('/desk/api/feedback')).json()).tickets);
  const [{ id, text }] = await tickets();
  assert.match(text, /image pass through outlet/);
  // Moved along on the Feedback card, the line follows.
  const move = (state) =>
    page.evaluate(
      ([x, s]) =>
        fetch(`/desk/api/feedback/${x}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ state: s }),
        }),
      [id, state],
    );
  await move('doing');
  await line.getByText('Being fixed').waitFor({ timeout: 30_000 });
  assert.equal(await line.getByRole('button').count(), 0);
  await shot('2-being-fixed');
  await move('new');
  const back = line.getByRole('button', { name: 'Take back' });
  await back.waitFor({ timeout: 30_000 });
  await pause(700); // a press right as it comes counts for nothing
  await back.click();
  await until(
    'the line goes',
    () => line.count(),
    (n) => !n,
  );
  assert.equal((await tickets()).length, 0);
  // With the day's tickets used up it waits, with all that would go.
  for (let i = 1; i < 10; i++) {
    await ask(i, `Wish ${i}`);
    await until(
      `ticket ${i}`,
      async () => (await tickets()).length,
      (n) => n === i,
    );
  }
  await ask(10, 'And one more, an outlet for the words alone');
  const waits = chat.locator('.talk-unsent');
  await waits.getByText('agents have sent all they may today').waitFor();
  if (process.env.PICTURES) await chat.evaluate((n) => (n.style.height = '640px'));
  await states('3-waits');
  await waits.getByText('And one more').waitFor();
  await pause(700);
  await waits.getByRole('button', { name: 'Send it' }).click();
  await until(
    'it stands as sent',
    () => waits.count(),
    (n) => !n,
  );
  await line.last().getByText('New').waitFor();
  assert.equal((await tickets()).length, 10);
  assert.deepEqual(errors, []);
});
