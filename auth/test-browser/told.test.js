// What a board's agent is told (desk/agents/told.js), in a real browser with a pretend Hetu client. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 0, y: 0, w: 288, h: 168 }],
  cables: [],
};
test('from a board’s chat to its instructions, which go along with the next message', async (t) => {
  const { page, next } = await openWithMac(
    t,
    [
      ['first', 'First', LAYOUT],
      ['second', 'Second', { panes: [], cables: [] }],
    ],
    { scale: 2 },
  );
  const errors = [],
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  await tab(page, 'first').click();
  const chat = page.locator('.leaf.talk.of-board'),
    talk = page.locator('.board-talk');
  await talk.click();
  await page.locator('.board-panel').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'What it’s told' }).click();
  await chat.getByText('These are the words Hetu comes with').waitFor();
  await shot('told-1-chat');
  await chat.getByRole('button', { name: 'Write your own' }).click();
  const ask = card(page, 't-ask'),
    reader = card(page, 't-board');
  await reader.getByText('When to ask').waitFor();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await ask.locator('textarea').fill('Always ask before you suggest something new.');
  await ask.locator('textarea').blur();
  await reader.getByText('Always ask before you suggest something new.').waitFor();
  await card(page, 't-look').getByLabel('On which board').selectOption({ label: 'Only on Second' });
  await until(
    'the reader shows 3',
    () => reader.locator('.told-list li').count(),
    (x) => x === 3,
  );
  await shot('told-2-board');
  await card(page, 't-job').getByLabel('Give it to the agent').dispatchEvent('click'); // the bar of boards may lie over it
  await card(page, 't-job').getByText('Off', { exact: true }).waitFor();
  await until(
    'the reader shows 2',
    () => reader.locator('.told-list li').count(),
    (x) => x === 2,
  );
  await reader.getByRole('button', { name: 'New instruction' }).dispatchEvent('click');
  const mine = page.locator('.pane', { has: page.getByPlaceholder('What should it keep to?') }).last();
  await until(
    'there are five',
    () => page.getByPlaceholder('What should it keep to?').count(),
    (x) => x === 5,
  );
  await mine.locator('textarea').fill('Leave the lamps alone.');
  await mine.locator('textarea').blur();
  await reader.getByText('Leave the lamps alone.').waitFor();
  await page.waitForTimeout(1200); // saved
  await tab(page, 'first').click();
  await talk.click();
  await chat.locator('.talk-write .chat-field').fill('What’s here?');
  await chat.locator('.talk-write .chat-field').press('Enter');
  const { words } = (await next(0)).request;
  const told = JSON.parse(/^How Fran wants you to work \(JSON\):\n(.*)\n/.exec(words)[1]);
  assert.deepEqual(
    told.map((x) => x.name),
    ['When to ask', 'How to answer', 'Instruction'],
  );
  assert.equal(told[0].do, 'Always ask before you suggest something new.');
  await page.locator('.board-panel').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'What it’s told' }).click();
  await chat.getByText('Always ask before').waitFor();
  await shot('told-3-own');
  assert.deepEqual(errors, []);
});
