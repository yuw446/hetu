// What every connected AI is told (desk/agents/front-door.js), in a real browser. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

test('the front door: its empty cards, one of one’s own, and the very text beside them', async (t) => {
  const { page } = await openWithMac(t, [['first', 'First', { panes: [], cables: [] }]], { scale: 2 });
  const errors = [],
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    };
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluate(() =>
    fetch('/desk/api/steps', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
  );
  await page.reload();
  const claude = `c-${'a'.repeat(16)}`,
    ais = [
      { conn: claude, name: 'Claude' },
      { conn: `c-${'b'.repeat(16)}`, name: 'ChatGPT' },
    ];
  await page.route('**/desk/api/steps', async (route) => {
    const r = await route.fetch({ maxRetries: 2 }),
      d = await r.json();
    await route.fulfill({ response: r, json: { ...d, ...(d.jobs ? { ais } : {}) } });
  });
  const board = page.locator('.tab, [role=tab]', { hasText: 'How agents work' }).first();
  await board.click();
  await page.getByRole('button', { name: 'Add instructions for connected AIs' }).dispatchEvent('click');
  const reader = card(page, 't-door'),
    who = card(page, 't-my-who');
  await reader.getByText('Nothing yet.').waitFor();
  await page.waitForTimeout(1500);
  await shot('door-1-empty');
  await who.locator('textarea').fill('Call me Sam. I write in English and Chinese.');
  await who.locator('textarea').blur();
  await reader.getByText('Call me Sam.').waitFor();
  await reader.getByRole('button', { name: 'New instruction' }).dispatchEvent('click');
  const mine = page.locator('.pane', { has: page.getByPlaceholder('What should it keep to?') });
  await until(
    'there’s one more',
    () => mine.count(),
    (n) => n === 1,
  );
  await mine.locator('textarea').fill('Dry, and a little silly. '.repeat(40));
  await mine.locator('textarea').blur();
  await reader.getByText('Right after, with start_here').waitFor();
  await who.getByRole('button', { name: 'Who reads it' }).dispatchEvent('click');
  await who.getByLabel('Every AI I connect').dispatchEvent('click');
  await who.getByRole('button', { name: 'Who reads it: Nobody' }).waitFor();
  await until(
    'the reader leaves it out',
    () => reader.getByText('Call me Sam.').count(),
    (n) => n === 0,
  );
  await who.getByLabel('Claude').dispatchEvent('click');
  await who.getByRole('button', { name: 'Who reads it: Only Claude' }).waitFor();
  await reader.getByLabel('Whose text to show').selectOption({ label: 'Claude' });
  await reader.getByText('Call me Sam.').waitFor();
  if (process.env.PICTURES) {
    await page.setViewportSize({ width: 1700, height: 1500 });
    await page.mouse.move(900, 1450);
    for (let i = 0; i < 40 && !((await who.boundingBox())?.y > 60); i++) await page.mouse.wheel(0, 60);
    await shot('door-2-kept');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('door-2-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await who.getByLabel('Every AI I connect').dispatchEvent('click');
  await reader.getByText('Call me Sam.').waitFor();
  await who.getByRole('button', { name: 'Who reads it' }).dispatchEvent('click');
  await shot('door-3-own');
  await page.waitForTimeout(1200); // saved
  await page.reload();
  await board.click();
  await reader.getByText('Call me Sam.').waitFor();
  assert.ok(await tab(page, 'first').count());
  await page.setViewportSize({ width: 390, height: 844 });
  // more than 8 cards: a phone opens the board as a list of names
  await shot('door-4-phone-list');
  await page.getByRole('button', { name: 'Open all cards' }).click();
  await who.getByRole('button', { name: 'Who reads it' }).click();
  await who.getByLabel('Every AI I connect').waitFor();
  await shot('door-4-phone-card');
  await reader.getByText('Call me Sam.').scrollIntoViewIfNeeded();
  await shot('door-4-phone-reader');
  assert.deepEqual(errors, []);
});
