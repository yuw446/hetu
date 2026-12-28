// What AIs ask, and what Claude Code suggests in the chats, in the window of all that waits (desk/agents/ask-waits.js, chat-waits.js), in a real browser with a
// pretend Hetu client. With SHOTS=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePieces } from '../test/pieces.js';
import { joinNote, splitNote } from '../../pieces/src/store.js';
import { openWithMac } from './mac.js';
import { ME } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, name, y) => ({ id, app: 'slider', name, x: 0, y, w: 288, h: 168 }),
  wave = (id, name, y) => ({ id, app: 'wave', name, x: 480, y, w: 288, h: 168 });

test('questions of AIs and suggestions from chats wait in one window', async (t) => {
  const pieces = makePieces(),
    { store } = pieces,
    { id: note } = store.createNote(ME, {
      text: joinNote('Beach day', 'The 9:40 train.\n\n- [ ] Water, five bottles'),
      by: 'Fran',
    }),
    d = await openWithMac(
      t,
      [
        ['one', 'Trips', { panes: [{ id: 'a', app: 'note', piece: note, x: 0, y: 0, w: 440, h: 400 }, slider('speed', 'Speed', 440), wave('slow', 'Slow wave', 440)] }], // prettier-ignore
        ['two', 'Elsewhere', { panes: [slider('last', 'Last', 0)] }],
      ],
      { scale: process.env.SHOTS ? 2 : 1, pieces: await pieces.listen(t) },
    ),
    { page, agent, say, use, next, errors } = d,
    pause = () => page.waitForTimeout(700),
    shot = async (name) => {
      if (!process.env.SHOTS) return;
      await page.mouse.move(2, 2);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    },
    both = async (name) => {
      await shot(name);
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot(`${name}-dark`);
      await page.emulateMedia({ colorScheme: 'light' });
    };
  const way = page.locator('.bar-waits'),
    win = page.locator('dialog.waiting'),
    rows = win.locator('.win-item'),
    toast = page.locator('.toast'),
    body = () => splitNote(store.get(ME, note).content).body,
    count = (n) => until(`${n} wait`, () => way.getAttribute('aria-label'), (x) => x === (n ? `Waiting for you: ${n}` : 'Waiting for you'), 15_000), // prettier-ignore
    button = (name) => win.getByRole('button', { name, exact: true });

  // In one card's chat it suggests a change to the board, one to the note, and leaves a plan.
  await tab(page, 'one').click();
  await card(page, 'a').getByText('The 9:40 train.').waitFor();
  await card(page, 'a').locator('[data-act="talk"]').click();
  const field = page.locator('.talk .chat-field');
  await field.fill('We take the later train.');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true });
  await use(job, 'card_read', { board: true });
  for (const args of [
    { edit_note: { edits: [{ old: 'The 9:40 train.', new: 'The 10:10 train.' }] }, why: 'It has seats.' },
    {
      board: [{ tool: 'board_cords', args: { plug: [{ from: 'speed', out: 'level', to: 'slow', in: 'speed' }] } }],
      why: 'So the wave follows.',
    },
    { plan: 'Put the train times in one card.\n\n- [[card:speed]]: keeps them.' },
  ]) {
    const got = await use(job, 'card_suggest', args);
    assert.ok(!got.result.isError, got.result.content[0].text);
  }
  await say(job, { text: 'It waits below.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await count(3);

  // On another board they're still there, with where they come from.
  await tab(page, 'two').click();
  const refusal = /refusal "([\w-]+)"/.exec(
    (await agent('board_remove_card', { board: 'two', card: 'last' })).message,
  )[1];
  assert.equal((await agent('access_ask', { refusal, why: 'It’s there twice' })).waiting, true);
  const sent = await agent('board_send', {
    file: { format: 'hetu-board', version: 3, about: 'A slider.', code: [], boards: [{ id: 'b1', name: 'Tides', cords: [], cards: [{ id: 'c1', kind: 'slider', x: 0, y: 0, w: 336, h: 168 }] }] }, // prettier-ignore
  });
  assert.equal(sent.waiting, true, JSON.stringify(sent));
  await count(5);
  await way.click();
  await win.getByText('Claude Code suggested 1 change to “Trips”').waitFor();
  assert.deepEqual(await win.locator('.win-list h3').allInnerTexts(), ['Changes', 'Questions']);
  await both('chat-board');

  // Apply does it, with Undo, and the next one takes its place.
  await pause();
  await button('Apply').click();
  await toast.getByText('1 change made on “Trips”').waitFor();
  assert.equal((await d.saved('one')).layout.cables.length, 1);
  await toast.getByRole('button', { name: /^Undo/ }).click();
  await toast.getByText('“Trips” is as it was before').waitFor();
  assert.equal((await d.saved('one')).layout.cables.length, 0);
  await toast.getByRole('button', { name: 'Close this notice' }).click();

  await rows.filter({ hasText: 'Beach day1 change' }).click();
  await win.getByText('Its reason: “It has seats.”').waitFor();
  await both('chat-note');
  await pause();
  await button('Apply').click();
  await until('the note has it', body, (b) => b.includes('10:10'));
  await toast.getByText('1 change made in “Beach day”').waitFor();
  await toast.getByRole('button', { name: 'Close this notice' }).click();

  await rows.filter({ hasText: 'A plan' }).click();
  await win.getByText('Put the train times in one card.').waitFor();
  assert.equal(
    await win.locator('.waits-chat .talk-card').innerText(),
    'Speed',
    'without the board that’s in the title',
  );
  await both('chat-plan');
  await page.setViewportSize({ width: 820, height: 1180 });
  await shot('ipad');
  await page.setViewportSize({ width: 1440, height: 900 });
  await pause();
  await button('Leave it').click();
  await count(2);

  // A question has the words it has in the AI's row, and a yes there is the same yes.
  await rows.filter({ hasText: 'Take “Last”' }).click();
  await win.getByText('It says why: “It’s there twice”').waitFor();
  await both('ask');
  await pause();
  await button('Allow once').click();
  await toast.getByText('Allowed once').waitFor();
  assert.equal((await agent('board_remove_card', { board: 'two', card: 'last' })).removed, 'last');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone-list');
  await rows.filter({ hasText: 'Tides' }).click();
  await win.getByText('It sent you a board').waitFor();
  await shot('phone-sent');
  await page.setViewportSize({ width: 1440, height: 900 });

  // A board that was sent is only looked at from here.
  await pause();
  await button('Look at it').click();
  await win.waitFor({ state: 'detached' });
  await page.locator('dialog[open]').getByText('Sent by “Claude”, one of your AIs').waitFor();
  await page.keyboard.press('Escape');
  await count(1);
  await way.click();
  await pause();
  await button('No thanks').click();
  await win.waitFor({ state: 'detached' });
  await count(0);
  assert.equal((await agent('board_send', { sent: sent.sent })).is, 'not wanted');
  assert.deepEqual(errors, []);
});
