// Work that a board's Claude Code hands to several cards (desk/agents/shares-view.js), in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { tab, until } from './use.js';

const page_ = (color, words) =>
  `<style>body{margin:0;display:grid;place-items:center;height:100vh;font:600 1.5rem system-ui;color:${color}}</style><p>${words}</p>`;

const WORDS = [
  'rain when it rains',
  'sun when it is clear',
  'snow when it snows',
  'fog when it is foggy',
  'wind when it blows',
  'hail when it hails',
  'cloud when it is grey',
  'storm when it thunders',
  'heat when it is hot',
  'frost when it freezes',
];

test('a list with Start, how each card is doing, and what came of it', async (t) => {
  const d = await openWithMac(t, [['first', 'Morning', { panes: [], cables: [] }]], {
      scale: 2,
      passkey: true,
    }),
    { page, say, use, next, jobs } = d,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const make = async (name, words, x) => {
    const got = await d.agent('artifact_make', {
      about: 'in',
      name,
      board: 'first',
      code: page_('#a4508b', words),
      at: { x, y: 0 },
      inlets: [{ name: 'in', type: 'text' }],
      outlets: [{ name: 'out', type: 'text' }],
    });
    assert.ok(got.card, JSON.stringify(got));
    return got.card;
  };
  const one = await make('Weather', '12°', 0),
    two = await make('Greeting', 'Good morning', 480);
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  const panel = page.locator('.board-panel'),
    field = panel.locator('.chat-field');
  await field.fill('Let the greeting fit the weather');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read');
  const got = await use(job, 'card_suggest', {
    give: [
      {
        card: one,
        note: 'It gives out the weather as one word, for the greeting to use.',
        part: `Give out the weather as one plain word, on a new text outlet called sky.\n${WORDS.map((x) => `- ${x}`).join('\n')}\nKeep the look of the card as it is.`,
      },
      { card: two, part: 'Take that word on a new text inlet called sky, and choose the greeting by it.' },
    ],
    why: 'One card knows the weather and the other one speaks, so both need new code.',
  });
  assert.ok(!got.result.isError, got.result.content[0].text);
  await say(
    job,
    {
      text: `[[card:${one}]] would give out the weather, and [[card:${two}]] would greet by it. Press Start if that’s right.`,
      new: true,
    },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  const list = panel.getByRole('region', { name: 'Work for several cards' });
  await list.getByText('Takes 3 runs of Claude Code').waitFor();
  await until(
    'the cards have the answer’s numbers',
    () => list.locator('.talk-card > .xray-n').allTextContents(),
    (n) => n.join() === '1,2',
  );
  await page.waitForTimeout(700);
  assert.equal(jobs.length, 1, 'nothing begins by itself');
  const parts = list.locator('.brief-whole'),
    more = list.locator('.brief-more'),
    seen = () => parts.evaluateAll((all) => all.map((n) => n.checkVisibility()));
  assert.deepEqual(await list.locator('.brief-note').allTextContents(), [
    'It gives out the weather as one word, for the greeting to use.',
    'Take that word on a new text inlet called sky, and choose the greeting by it.',
  ]);
  assert.deepEqual(await seen(), [false], 'a part that’s one sentence has no details of its own');
  await shot('shares-0-list');
  await more.first().click();
  assert.deepEqual(await seen(), [true]);
  assert.ok(!(await list.textContent()).includes('U+'), 'line ends are line ends');
  assert.match(await parts.first().innerText(), /sky\.\n- rain when it rains\n/);
  await shot('shares-1-list');
  // The same list, and its Start, in the window of all that waits.
  await page.locator('.bar-waits').click();
  const waits = page.locator('dialog.waiting');
  await waits.getByRole('button', { name: 'Start', exact: true }).waitFor();
  assert.equal(await waits.locator('.brief-note').count(), 2);
  await shot('shares-1-waiting');
  await page.waitForTimeout(700);
  await waits.getByRole('button', { name: 'Start', exact: true }).click();
  await waits.waitFor({ state: 'detached' });
  const [a, b] = [await next(1), await next(2)];
  await say(a, { took: true });
  await say(b, { took: true });
  await list.getByText('At work').first().waitFor();
  assert.deepEqual(await seen(), [false], 'folded once it began');
  await more.first().click();
  assert.deepEqual(await seen(), [true]);
  assert.equal(await more.first().getAttribute('aria-expanded'), 'true');
  await use(a, 'card_read');
  const change = await use(a, 'card_suggest', {
    edits: [{ old: '12°', new: '12°, sun' }],
    outlets: [
      { name: 'out', type: 'text' },
      { name: 'sky', type: 'text' },
    ],
    changes: 'It gives out the weather as a word.',
  });
  assert.ok(!change.result.isError, change.result.content[0].text);
  await say(a, { text: 'It has a text outlet called sky now.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await list.getByText('Change ready').waitFor();
  assert.deepEqual(await seen(), [true], 'it stays as Fran left it');
  await shot('shares-2-open');
  await more.first().click();
  assert.deepEqual(await seen(), [false]);
  await shot('shares-2-at-work');
  await say(b, { text: 'It greets by sky.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const last = await next(3);
  await panel.getByText('All cards are done').waitFor();
  await say(last, { took: true });
  await say(
    last,
    {
      text: `Both parts fit. Use the change in [[card:${one}]] first, and then plug its new socket into [[card:${two}]].`,
      new: true,
    },
    { done: true, tokens: { in: 1, out: 1 } },
  );
  await panel.getByText('Both parts fit.').waitFor();
  await panel.getByText('Handed work to 2 cards').waitFor();
  assert.equal(await panel.getByText('Let the greeting fit the weather').count(), 1, 'Fran’s words stand there once');
  await shot('shares-3-over');
  // In a card's own chat the part stands as the agent's words, beside Fran's.
  await page.locator(`.pane[data-id="${one}"] [data-act="talk"]`).click();
  const chat = page.locator('.leaf.talk:not(.leaving):not(.of-board)');
  await chat.getByText('This card’s part, from the board’s Claude Code').waitFor();
  const asked = chat.locator('.talk-asked');
  await asked.getByText('It gives out the weather as one word').waitFor();
  assert.equal(await asked.locator('.brief-whole').isVisible(), false);
  await asked.evaluate((n) => n.scrollIntoView()); // in one step, since the chat may be drawn anew meanwhile
  await shot('shares-4-card');
  await asked.getByRole('button', { name: 'Details' }).click();
  assert.ok(await asked.getByText('Keep the look of the card as it is.').isVisible());
  await shot('shares-5-card-open');
  assert.deepEqual(errors, []);
});

test('a long message of Fran’s shows its first lines, and a part without a note its first sentence', async (t) => {
  const d = await openWithMac(t, [['first', 'Morning', { panes: [], cables: [] }]], { scale: 2, passkey: true }),
    { page, say, use, next } = d,
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  const cards = [];
  for (const [i, name] of ['Channels', 'Lamplight screen'].entries()) {
    const got = await d.agent('artifact_make', {
      about: 'in',
      name,
      board: 'first',
      code: page_('#4a7a6a', name),
      at: { x: i * 480, y: 0 },
      inlets: [{ name: 'in', type: 'text' }],
      outlets: [{ name: 'out', type: 'text' }],
    });
    cards.push(got.card);
  }
  await page.reload();
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  const panel = page.locator('.board-panel'),
    field = panel.locator('.chat-field');
  await field.fill(Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of what I want.`).join('\n'));
  await field.press('Enter');
  const all = panel.getByRole('button', { name: 'Show all' }),
    words = panel.locator('.talk-you .talk-words'),
    tall = () => words.evaluate((n) => n.getBoundingClientRect().height);
  await all.waitFor();
  const short = await until('it stands there', tall, (n) => n > 0);
  await shot('long-1-cut');
  await all.click();
  await until('all of it', tall, (n) => n > short + 40);
  const job = await next(0);
  await say(job, { took: true });
  await panel.getByRole('button', { name: 'Show less' }).waitFor(); // it stays open once the message is sent
  await panel.getByRole('button', { name: 'Show less' }).click();
  await until('its first lines again', tall, (n) => n === short);
  await use(job, 'card_read');
  await use(job, 'card_suggest', {
    give: cards.map((card) => ({
      card,
      part: 'In START.draw, let up to 6 mouse touches glow at once, so that earlier light goes on fading. Right after “spot = 0” add “brush2 = 99”.\nEach touch sends its wave at 0.4.',
    })),
    why: 'They fit together.\nBoth need new code.',
  });
  await say(job, { text: 'Press Start if that’s right.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const list = panel.getByRole('region', { name: 'Work for several cards' });
  await list.waitFor();
  assert.equal(
    await list.locator('.brief-note').first().textContent(),
    'In START.draw, let up to 6 mouse touches glow at once, so that earlier light goes on fading.',
  );
  await shot('long-2-no-note');
  if (process.env.PICTURES) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('long-3-phone-dark');
    await list.locator('.brief-more').first().click();
    await shot('long-4-phone-dark-open');
  }
});
