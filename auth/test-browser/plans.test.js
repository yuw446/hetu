// A plan in a card's Work chat, and the press that takes it to the board's chat (desk/agents/plans-view.js), in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab } from './use.js';

for (const [size, dark] of [
  ['wide', false],
  ['phone', true],
])
  test(`one press takes a plan to the board’s chat (${size})`, async (t) => {
    const d = await openWithMac(t, [['first', 'Evening', { panes: [], cables: [] }]], { scale: 2 }),
      { page, say, use, next, jobs } = d;
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    const shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `plan-${size}-${name}.png`) });
    };
    const make = async (name, x) =>
      (
        await d.agent('artifact_make', {
          about: 'level',
          name,
          board: 'first',
          code: `<main class="card-root"><p>${name}</p></main>`,
          at: { x, y: 0 },
          inlets: [{ name: 'level', type: 'number', label: 'Brightness' }],
        })
      ).card;
    const room = await make('Room', 0),
      times = await make('Evening times', 480),
      hall = await make('Hallway', 960);
    await page.reload();
    await tab(page, 'first').click();
    await card(page, room).locator('[data-act="talk"]').click();
    const chat = page.locator('.talk'),
      field = chat.locator('.chat-field');
    await field.fill('Room and Evening times get out of step. And the Hallway should go by the same times.');
    await field.press('Enter');
    const job = await next(0);
    await say(job, { took: true });
    const got = await use(job, 'card_suggest', {
      plan: `Room and Evening times both keep the evening times, so you have to set them twice.\n\n- [[card:${times}]]: the only place you set them. It gives out a brightness.\n- [[card:${room}]]: follows that brightness. Its own times go.\n- [[card:${hall}]]: the same code, with a cord from Evening times.`,
    });
    assert.ok(!got.result.isError, got.result.content[0].text);
    await say(
      job,
      { text: 'Two cards keep the same times. The plan below puts them in one.', new: true },
      { done: true, tokens: { in: 1, out: 1 } },
    );
    const plan = page.getByRole('region', { name: 'A plan for the board' }),
      go = plan.getByRole('button', { name: 'Go on with the board' });
    await page.getByText('The plan below puts them in one.').waitFor();
    if (size === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    await chat.getByText('Left a plan').waitFor();
    await go.scrollIntoViewIfNeeded();
    await shot('1-plan');
    assert.equal(jobs.length, 1);
    await page.waitForTimeout(700);
    await go.click();
    const on = await next(1);
    await say(on, { took: true }, { text: 'I’m reading the three cards first.', new: true });
    await page.getByText('The plan you said yes to').waitFor();
    assert.equal(await page.locator('.board-panel .talk-you', { hasText: 'get out of step' }).count(), 1);
    await shot('2-in-the-board');
    if (size === 'wide') {
      await card(page, room).locator('[data-act="talk"]').click();
      const went = page.locator('.leaf.talk:not(.leaving)').getByText('Went on in'); // the leaf that just closed is still fading
      await went.waitFor();
      await page.waitForTimeout(3500); // the chat has been asked for again by then
      assert.equal(await went.count(), 1);
      await shot('3-where-it-went');
    }
    assert.deepEqual(d.errors ?? [], []);
  });
