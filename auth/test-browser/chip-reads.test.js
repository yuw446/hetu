// A name in a chat's message that Claude Code can't read is said before it's sent (desk/agents/talk-reads.js): an address inside pasted words, and a card
// that's closed to AIs. With PICTURES=<folder> it leaves pictures there, and SIZE=<width>x<height> and DARK=1 say how.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { ME } from './open.js';
import { tab } from './use.js';

const slider = (id, name, y) => ({ id, app: 'slider', name, value: 0.5, x: 0, y, w: 288, h: 168 });
const LAB = { panes: [slider('music', 'Neotype music', 0), slider('low', 'Speed', 264)], cables: [] },
  BACK = { panes: [slider('drums', 'Drums', 0), slider('pads', 'Pads', 264)], cables: [] };
const [width, height] = (process.env.SIZE || '1440x900').split('x').map(Number);

test('what a message names and can’t be read is said first, and one press lets it', async (t) => {
  const d = await openWithMac(
      t,
      [
        ['lab', 'Neotype Lab', LAB],
        ['back', 'Background music', BACK],
      ],
      {
        scale: 2,
        passkey: true,
        viewport: { width, height },
        seed: (db, desk) => desk.locks.set(ME, ['pads'], 'private'),
      },
    ),
    { page, say, use, next, jobs } = d,
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DARK) await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  const wide = width > 700;
  if (wide) {
    await tab(page, 'lab').click();
    await page.locator('.board-talk').click();
  } else {
    await page.locator('body.can-board-talk').waitFor();
    await page.getByRole('button', { name: 'Board settings' }).click();
    await page.getByRole('menuitem', { name: 'Chat', exact: true }).click();
  }
  const panel = page.locator('.leaf.talk.of-board'),
    field = panel.locator('.chat-field'),
    said = panel.locator('.talk-shut[role="status"]'),
    shot = async (name) => {
      if (!process.env.PICTURES) return;
      if (process.env.DARK) await page.evaluate(() => (document.documentElement.dataset.scheme = 'dark'));
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
    },
    paste = (text) =>
      field.evaluate((n, words) => {
        n.focus();
        n.setRangeText(words, n.selectionStart, n.selectionEnd, 'end');
        n.dispatchEvent(new Event('input', { bubbles: true }));
      }, text);
  // Fran's own question, with the board picked from the list: nothing to say, and it can be read.
  await field.pressSequentially('@Neotype mus');
  await panel.getByRole('option', { name: /Neotype music/ }).waitFor();
  await field.press('Enter');
  await field.pressSequentially('can we reuse @Background');
  await panel.getByRole('option', { name: /Background music/ }).waitFor();
  await field.press('Enter');
  await field.pressSequentially('stuff?');
  await page.waitForTimeout(400);
  assert.ok(await said.isHidden());
  await field.press('Enter');
  const first = await next(0);
  await say(first, { took: true });
  const read = async (job, args) => JSON.parse((await use(job, 'card_read', args)).result.content[0].text);
  assert.deepEqual(
    (await read(first, { elsewhere: 'back' })).cards.map((c) => c.name || c.closed),
    ['Drums', true],
  );
  await say(first, { text: 'Yes, its drums.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await panel.getByText('Yes, its drums.').waitFor();

  // The address inside other words shows as a name once it's sent, so the chat says that it opens nothing.
  await paste(`Can we reuse the drums of ${d.base}/?board=back here?`);
  await said.getByText('Claude Code can’t read Background music yet.').waitFor();
  await shot('1-said');
  await said.getByRole('button', { name: 'Let it read' }).click();
  assert.ok(await said.isHidden());
  assert.equal(await field.evaluate((n) => n.value), 'Can we reuse the drums of Background music here?');
  assert.deepEqual(await field.locator('.talk-card').allTextContents(), ['Background music']);
  await shot('1b-let');
  await field.press('Enter');
  const second = await next(1);
  await say(second, { took: true });
  assert.equal((await read(second, { elsewhere: 'back' })).cards.length, 2);
  await say(second, { text: 'They fit.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await panel.getByText('They fit.').waitFor();

  // Send pressed before that was said: the message stays, and the next press sends it without the right.
  await field.evaluate((n, words) => {
    n.value = words;
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.closest('.of-board').querySelector('[aria-label="Leave it here"]').click();
  }, `And ${d.base}/?board=back again.`);
  await said.getByText('Claude Code can’t read Background music yet.').waitFor();
  assert.equal(jobs.length, 2);
  await page.waitForTimeout(300);
  assert.match(await field.evaluate((n) => n.value), /again\.$/);
  await panel.getByRole('button', { name: 'Leave it here' }).click();
  const third = await next(2);
  await say(third, { took: true });
  assert.ok(
    (await use(third, 'card_read', { elsewhere: 'back' })).result.isError ||
      (await read(third, { elsewhere: 'back' })).problem,
  );
  await say(third, { text: 'I can’t.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await panel.getByText('I can’t.').waitFor();

  // A card that's closed to AIs, picked by hand.
  await field.pressSequentially('Like @Pad');
  await panel.getByRole('option', { name: /Pads/ }).waitFor();
  await field.press('Enter');
  await said.getByText('Pads is closed to AIs, so Claude Code can’t read it.').waitFor();
  await shot('2-closed');
  await paste(`and ${d.base}/?board=back `);
  await said.getByText('Claude Code can’t read Background music yet.').waitFor();
  await shot('3-both');
  // The full stop after an address stays, and so do the words round a link.
  await field.fill(`[This one](${d.base}/?board=back), or ${d.base}/?card=drums.`);
  await said.getByText('Claude Code can’t read Background music and Drums yet.').waitFor();
  await said.getByRole('button', { name: 'Let it read' }).click();
  assert.equal(await field.evaluate((n) => n.value), 'Background music, or Drums.');
  assert.equal(await field.locator('.talk-card').count(), 2);
  assert.deepEqual(errors, []);
});
