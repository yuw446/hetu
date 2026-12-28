// Cards and boards in the field of a chat: each is one block, as in the sent message (agents/chat-field.js), and what's sent is what it always was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const pane = (id, app, y, more = {}) => ({ id, app, x: 0, y, w: 288, h: 160, ...more });
const BOARDS = [
  ['waves', 'Waves', { panes: [pane('wave', 'wave', 0), pane('lamp', 'slider', 200, { name: 'Lamp' })] }],
  ['other', 'Night garden', { panes: [pane('rose', 'slider', 0, { name: 'Rose **x' })] }],
];
const MOD = 'ControlOrMeta';
async function openChat(t) {
  const d = await openDesk(t, BOARDS),
    { page } = d;
  await page.goto(d.base);
  await tab(page, 'waves').click();
  const press = () => card(page, 'wave').locator('[data-act="talk"]').first().click();
  await press();
  const chat = page.locator('.leaf.talk:not(.leaving)'),
    field = chat.locator('.chat-field');
  await chat.locator('.chat-field.ProseMirror').waitFor();
  await field.click();
  return {
    ...d,
    chat,
    field,
    press,
    value: () => field.evaluate((n) => n.value),
    caret: () => field.evaluate((n) => [n.selectionStart, n.selectionEnd]),
    blocks: () => field.locator('.talk-card').allTextContents(),
    paste: (text) =>
      field.evaluate((n, words) => {
        const data = new DataTransfer();
        data.setData('text/plain', words);
        n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, text),
    async pick(words) {
      await page.keyboard.type(words);
      await chat.locator('.talk-pick [role="option"]').first().waitFor();
      await page.keyboard.press('Enter');
    },
    async send() {
      const sent = page.waitForRequest((r) => r.url().endsWith('/desk/api/talks') && r.method() === 'POST');
      await page.keyboard.press('Enter');
      return (await sent).postDataJSON();
    },
  };
}

test('a picked card is a block: one step for the caret, gone in one go, back with Undo', async (t) => {
  const { page, field, value, caret, blocks, pick, send, errors } = await openChat(t);
  await page.keyboard.type('Dim ');
  await pick('@Lam');
  assert.equal(await value(), 'Dim Lamp ');
  assert.deepEqual(await blocks(), ['Lamp']);
  await page.keyboard.type('now');
  await field.evaluate((n) => n.setSelectionRange(8, 8));
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await caret(), [4, 4]);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await caret(), [8, 8]);
  await page.keyboard.press('Backspace');
  assert.equal(await value(), 'Dim  now');
  assert.deepEqual(await blocks(), []);
  await page.keyboard.press(`${MOD}+z`);
  assert.equal(await value(), 'Dim Lamp now');
  assert.deepEqual(await blocks(), ['Lamp']);
  // Written round it, and moved by cutting it.
  await page.keyboard.press('Home');
  await page.keyboard.type('- ');
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press(`${MOD}+x`);
  assert.equal(await value(), '');
  await page.keyboard.type('Please ');
  await page.keyboard.press(`${MOD}+v`);
  assert.equal(await value(), 'Please - Dim Lamp now');
  assert.deepEqual(await blocks(), ['Lamp']);
  const { words, elsewhere } = await send();
  assert.equal(words, 'Please - Dim [[card:lamp]] now');
  assert.deepEqual(elsewhere, [{ card: 'lamp' }]);
  assert.deepEqual(errors, []);
});

test('undoing goes all the way back, and forward again', async (t) => {
  const { page, value, blocks, pick } = await openChat(t);
  await page.keyboard.type('Dim ');
  await pick('@Lam');
  for (let i = 0; i < 6; i++) await page.keyboard.press(`${MOD}+z`);
  assert.equal(await value(), '');
  for (let i = 0; i < 6; i++) await page.keyboard.press(`${MOD}+Shift+z`);
  assert.equal(await value(), 'Dim Lamp ');
  assert.deepEqual(await blocks(), ['Lamp']);
});

test('an address or [[card:…]] in the text shows as a block and is sent to the letter, but lets nothing be read', async (t) => {
  const { page, base, field, value, blocks, paste, send, errors } = await openChat(t);
  const text = `Like ${base}/?card=lamp, [that board](${base}/?board=other) and https://example.com/?card=lamp`;
  await paste(text);
  assert.deepEqual(await blocks(), ['Lamp', 'that board']);
  assert.equal(await value(), text);
  assert.equal(await field.locator('.m-link').innerText(), 'https://example.com/?card=lamp');
  // By hand it stays letters until the caret has left it.
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type(`${base}/?card=lam`);
  assert.equal((await blocks()).length, 2);
  await page.keyboard.type('p');
  assert.equal((await blocks()).length, 2);
  await page.keyboard.type(' [[card:nobody]] ');
  assert.deepEqual(await blocks(), ['Lamp', 'that board', 'Lamp']);
  const all = `${text}\n${base}/?card=lamp [[card:nobody]]`;
  assert.equal((await value()).trim(), all);
  const { words, elsewhere } = await send();
  assert.equal(words.trim(), all);
  assert.deepEqual(elsewhere, []);
  assert.deepEqual(errors, []);
});

test('Chinese beside a block, a draft that’s opened again, and a name with signs in it', async (t) => {
  const { page, chat, field, press, value, blocks, pick, send, errors } = await openChat(t);
  await page.keyboard.type('**(');
  await pick('@Ros');
  await page.keyboard.press('Backspace');
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['n', 'ni', '你好'])
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await cdp.send('Input.insertText', { text: '你好' });
  assert.equal(await value(), '**(Rose **x你好');
  assert.equal((await blocks()).length, 1);
  assert.equal(await field.locator('.m-strong').count(), 0, 'signs in a name style nothing');
  await chat.locator('.head [aria-label^="Close"], [aria-label="Close"]').first().click();
  await chat.waitFor({ state: 'detached' });
  await press();
  await field.locator('.talk-card').waitFor();
  assert.equal(await value(), '**(Rose **x你好');
  await field.click();
  await page.keyboard.press(`${MOD}+z`);
  assert.equal((await blocks()).length, 1, 'a draft’s blocks are no step to undo');
  await page.keyboard.press('End');
  await page.keyboard.type('**');
  assert.equal((await send()).words, '**([[card:rose]]你好**');
  assert.deepEqual(errors, []);
});
