// Writing goes on in a chat's field after a picture was added to it (agents/talk-tray.js), whichever way it came. By finger the keyboard stays closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const WAVE = ['waves', 'Waves', { panes: [{ id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 }] }];

async function openChat(t) {
  const { page, base, errors } = await openDesk(t, [WAVE]);
  let n = 0;
  await page.route('**/desk/api/files**', async (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ json: { id: 'up', got: 0, part: 1e6 } });
    await new Promise((r) => {
      setTimeout(r, 300);
    });
    const id = String(++n).padStart(16, '0');
    return route.fulfill({ json: { file: { url: `/desk/files/${id}/p.jpg`, name: 'p.jpg', kind: 'image', size: 9 } } });
  });
  await page.route('**/desk/files/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    }),
  );
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), notes: true } });
  });
  await page.goto(base);
  await tab(page, 'waves').click();
  await card(page, 'wave').locator('[data-act="talk"]').first().click();
  const chat = page.locator('.leaf.talk'),
    field = chat.locator('.chat-field.ProseMirror');
  await field.waitFor();
  return { page, errors, chat, field, words: () => field.evaluate((x) => x.value) };
}
/** Let a picture of 40 by 40 go on the chat, or choose it. */
const give = (chat, how) =>
  chat.evaluate(async (root, by) => {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const blob = await new Promise((r) => {
        c.toBlob(r);
      }),
      all = new DataTransfer();
    all.items.add(new File([blob], 'p.png', { type: 'image/png' }));
    if (by === 'drop')
      return root.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: all }));
    const input = root.querySelector('input[type="file"]');
    input.files = all.files;
    return input.dispatchEvent(new Event('change', { bubbles: true }));
  }, how);

test('after a picture is added, the next letters go into the chat’s field', async (t) => {
  const { page, errors, chat, field, words } = await openChat(t),
    add = chat.getByRole('button', { name: 'Add to the message' }),
    marks = chat.locator('.talk-mark'),
    into = async (n) =>
      until(
        `picture ${n} is in`,
        () => marks.count(),
        (x) => x === n,
      );
  await field.fill('One');
  // Dropped, with the focus elsewhere, and while it's still on its way.
  await add.focus();
  await give(chat, 'drop');
  await page.keyboard.type(' two');
  assert.equal(await words(), 'One two');
  await into(1);

  // Chosen with the +.
  await add.focus();
  await give(chat, 'choose');
  await into(2);
  await page.keyboard.type(' three');
  assert.equal(await words(), 'One two three');

  // One that's in, marked up: its button is drawn anew.
  await marks.first().click();
  await page.locator('dialog.marking').getByRole('button', { name: 'Save' }).click();
  await page.locator('dialog.marking').waitFor({ state: 'detached' });
  await page.keyboard.type(' four');
  await into(2);
  await page.keyboard.type(' five');
  assert.equal(await words(), 'One two three four five');

  // Taken out again.
  await chat.locator('.talk-has .icon').first().click();
  await into(1);
  await page.keyboard.type(' six');
  assert.equal(await words(), 'One two three four five six');
  assert.equal(await page.locator('.ring').count(), 0);
  assert.deepEqual(errors, []);
});

test('by finger the field isn’t started in, so no keyboard comes up, and the board doesn’t get the keys', async (t) => {
  const { page, errors, chat } = await openChat(t);
  await page.evaluate(() => document.activeElement.blur());
  await chat
    .locator('.talk-log:not([hidden])')
    .evaluate((n) => n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));
  await give(chat, 'choose');
  await chat.locator('.talk-mark').waitFor();
  assert.ok(await chat.evaluate((n) => n === document.activeElement));
  assert.deepEqual(errors, []);
});
