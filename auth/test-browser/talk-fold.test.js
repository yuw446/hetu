// What was said more than two hours ago folds in a board's chat (desk/agents/talk-fold.js). With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTalks } from '../src/agents/talks.js';
import { makeWishes } from '../src/agents/wishes.js';
import { openWithMac } from './mac.js';
import { ME } from './open.js';
import { tab, until } from './use.js';

const MIN = 60_000,
  LAYOUT = {
    panes: [{ id: 'speed', app: 'slider', name: 'Speed', x: 0, y: 0, w: 288, h: 168 }],
    cables: [],
  },
  LONG =
    'The slider sets how fast the wave runs. It gives a number from 0 to 1, and the wave takes 1 as its own full speed, so the middle is half as fast.';
/** Talk in the board's chat. said: [minutes ago, what was asked, the answer or null while there's none]. */
const seeded = (said) => (db, desk) => {
  const wishes = makeWishes({ db, desk });
  makeTalks({ db, desk, wishes });
  const ask = db.prepare(
      'INSERT INTO desk_wishes (id, email, board, place, text, state, conn, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    say = db.prepare('INSERT INTO desk_talks (email, card, conn, wish, words, seen, at) VALUES (?, ?, ?, ?, ?, 1, ?)');
  said.forEach(([ago, text, words], i) => {
    const id = `${i}`.padStart(16, '0'),
      at = Date.now() - ago * MIN;
    ask.run(
      ...[id, ME, 'first', JSON.stringify({ x: 0, y: 0, card: 'board-first' }), text],
      ...[words ? 'kept' : 'waiting', words ? 'agent' : '', at, at],
    );
    if (words) say.run(ME, 'board-first', 'agent', id, words, at + 1000);
  });
};
const OLD = [
  [1500, 'What is this board for?', 'It tries out how a slider sets a wave.'],
  [400, 'How does the slider work?', LONG],
  [300, 'Is anything on it broken?', 'No. Every card runs, and nothing is unplugged that needs a cord.'],
  [200, 'What would you add?', LONG],
];
const NEW = [30, 'Which card should I look at first?', 'Begin with [[card:speed]].'];
const open = async (t, said, how = {}) => {
  const d = await openWithMac(t, [['first', 'First', LAYOUT]], { scale: 2, passkey: true, ...how, seed: seeded(said) }),
    { page } = d;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  const shot = async (name) => {
    if (!process.env.PICTURES) return;
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
  };
  const log = page.locator('.of-board .talk-log:not(.talk-story)');
  return { ...d, errors, shot, log, line: log.locator('.talk-older'), said: log.locator('.talk-you, .talk-ai') };
};

test('older talk is one line, which opens in place and folds again', async (t) => {
  const { page, errors, shot, log, line, said } = await open(t, [...OLD, NEW]);
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  await line.waitFor();
  assert.equal((await line.textContent()).trim(), '8 earlier messages');
  assert.equal(await said.count(), 2);
  assert.equal(await line.getAttribute('aria-expanded'), 'false');
  await shot('1-folded');
  await line.hover();
  await shot('1-hover');
  const lies = () => line.evaluate((n) => n.getBoundingClientRect().y), // boundingBox has nothing for one that’s drawn anew just then
    was = await lies();
  await line.press('Enter');
  await until(
    'all of it shows',
    () => said.count(),
    (n) => n === 10,
  );
  assert.ok(Math.abs((await lies()) - was) < 2, 'the line stays where it was pressed');
  assert.ok(await line.evaluate((n) => n === document.activeElement));
  await shot('2-opened');
  await log.evaluate((n) => (n.scrollTop = 0));
  await shot('2-opened-top');
  await log.evaluate((n) => (n.scrollTop = n.scrollHeight));
  await line.click();
  await until(
    'it’s folded again',
    () => said.count(),
    (n) => n === 2,
  );
  assert.deepEqual(errors, []);
});

test('what was said last stays, what waits stays, and a new message folds nothing', async (t) => {
  const { page, errors, shot, line, said, next, say } = await open(t, OLD);
  await tab(page, 'first').click();
  await page.locator('.board-talk').click();
  await line.waitFor();
  assert.equal((await line.textContent()).trim(), '6 earlier messages');
  assert.equal(await said.count(), 2, 'the last question and its answer');
  await shot('3-all-old');
  const field = page.locator('.of-board .chat-field');
  await field.fill('Yes, add that.');
  await field.press('Enter');
  const job = await next(0);
  await say(job, { took: true }, { text: 'Done.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await page.locator('.of-board').getByText('Done.').first().waitFor();
  await until(
    'the answer is in',
    () => said.count(),
    (n) => n === 4,
  );
  assert.equal((await line.textContent()).trim(), '6 earlier messages', 'what they answered to is still there');
  // Back at the page after three hours: the talk before the last exchange folds too.
  await page.evaluate(() => {
    const real = Date.now;
    let on = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
    window.leave = () => ((on = true), document.dispatchEvent(new Event('visibilitychange')));
    window.back = () => {
      Date.now = () => real() + 3 * 60 * 60_000;
      on = false;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    window.leave();
    window.back();
  });
  await until(
    'it folds',
    () => line.textContent(),
    (x) => x.trim() === '8 earlier messages',
  );
  assert.deepEqual(errors, []);
});

test('on a phone', async (t) => {
  const { page, base, line, shot } = await open(t, [...OLD, NEW], { viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/?board=first`);
  await page.locator('.pane:visible').first().waitFor(); // the board it leads to is there
  await page.locator('body.can-board-talk').waitFor();
  // A menu that's opened while the page still settles is closed again, so it's pressed until it stays.
  const item = page.getByRole('menuitem', { name: 'Chat', exact: true });
  await until(
    'the menu stays',
    async () => {
      if (!(await item.count())) await page.getByRole('button', { name: 'Board settings' }).click();
      await page.waitForTimeout(300);
      return item.count();
    },
    (n) => n === 1,
  );
  await shot('4-phone-menu');
  await item.click();
  await line.waitFor();
  await shot('4-phone');
  await line.click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('4-phone-dark-opened');
});
