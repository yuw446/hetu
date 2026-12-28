// The + in a chat's field (agents/talk-add.js): what a message can bring, by mouse, by keys and by finger.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const WAVE = ['waves', 'Waves', { panes: [{ id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 }] }];

test('the + brings a file, a link or a picture of the card, and leaves what’s written alone', async (t) => {
  const { page, base, errors } = await openDesk(t, [WAVE]);
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  await page.goto(base);
  await tab(page, 'waves').click();
  await card(page, 'wave').locator('[data-act="talk"]').first().click();
  const chat = page.locator('.leaf.talk'),
    field = chat.locator('.chat-field'),
    add = chat.getByRole('button', { name: 'Add to the message' }),
    menu = page.getByRole('menu', { name: 'Add to the message' }),
    item = (name) => menu.getByRole('menuitem', { name }),
    focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
  await field.fill('Like this video');
  await field.evaluate((n) => n.setSelectionRange(5, 15));

  // It stands over the field, so the words stay in sight, and a second press closes it.
  await add.click();
  await menu.waitFor();
  assert.equal(await menu.getByRole('menuitem').count(), 3);
  const over = await menu.boundingBox(),
    at = await field.boundingBox();
  assert.ok(over.y + over.height <= at.y, JSON.stringify([over, at]));
  assert.equal(await add.getAttribute('aria-expanded'), 'true');
  await add.click();
  assert.equal(await menu.count(), 0);
  assert.equal(await add.getAttribute('aria-expanded'), 'false');

  // The words that were chosen get the link.
  await add.click();
  await item('Link').click();
  await page.keyboard.type('example.com/a');
  await page.keyboard.press('Enter');
  await chat.locator('.talk-link').getByText('this video').waitFor();
  assert.equal(await field.evaluate((n) => n.value), 'Like this video');

  // The messages scroll by themselves while an answer comes in: the menu stays. It goes when what it stands by moves.
  await add.click();
  await chat.locator('.talk-log:not([hidden])').evaluate((n) => n.dispatchEvent(new Event('scroll')));
  assert.equal(await menu.count(), 1);
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  assert.equal(await menu.count(), 0);

  // By keys: into the menu, along it, and out again to the button.
  await add.focus();
  await page.keyboard.press('Enter');
  await menu.waitFor();
  assert.ok((await item('Picture or file').evaluate((n) => n === document.activeElement)) === true);
  await page.keyboard.press('Escape');
  assert.equal(await menu.count(), 0);
  assert.equal(await focused(), 'Add to the message');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await chat.locator('.talk-ask input').waitFor();
  await page.keyboard.press('Escape');

  const [files] = await Promise.all([
    page.waitForEvent('filechooser'),
    add.click().then(() => item('Picture or file').click()),
  ]);
  assert.ok(files.isMultiple());
  await add.click();
  await item('Picture of this card').click();
  await page.locator('dialog.marking').waitFor();
  assert.deepEqual(errors, []);
});
