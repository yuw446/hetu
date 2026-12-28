// The field of a chat (agents/chat-field.js): what's written shows its styling, and what's sent is what was typed, to the letter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const WAVE = ['waves', 'Waves', { panes: [{ id: 'wave', app: 'wave', x: 0, y: 0, w: 384, h: 240 }] }];
async function openChat(t, { engine = true, ...more } = {}) {
  const d = await openDesk(t, [WAVE], more),
    { page } = d;
  if (!engine) await page.route('**/writer/*/engine.js*', (r) => r.abort());
  await page.goto(d.base);
  await tab(page, 'waves').click();
  await card(page, 'wave').locator('[data-act="talk"]').first().click();
  const chat = page.locator('.leaf.talk'),
    field = chat.locator('.chat-field');
  await field.waitFor();
  if (engine) await chat.locator('.chat-field.ProseMirror').waitFor();
  return {
    ...d,
    chat,
    field,
    value: () => field.evaluate((n) => n.value),
    caret: () => field.evaluate((n) => [n.selectionStart, n.selectionEnd]),
  };
}
const MOD = 'ControlOrMeta';

test('it’s drawn as it’s written, and sent as it was typed', async (t) => {
  const { page, chat, field, value, errors } = await openChat(t);
  await field.click();
  await page.keyboard.type('Make it **bold** and `a*b`');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('- one');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('2 * 3 * 4, __init__.py');
  const text = 'Make it **bold** and `a*b`\n- one\n\n2 * 3 * 4, __init__.py';
  assert.equal(await value(), text);
  assert.equal(await field.locator('.m-strong').first().innerText(), 'bold');
  assert.ok(
    await field
      .locator('.m-strong')
      .first()
      .evaluate((n) => +getComputedStyle(n).fontWeight > 600),
  );
  assert.equal(await field.locator('.m-code').innerText(), 'a*b');
  assert.equal(await field.locator('.m-item').innerText(), '- one');
  const sent = page.waitForRequest((r) => r.url().endsWith('/desk/api/talks') && r.method() === 'POST');
  await page.keyboard.press('Enter');
  assert.equal((await sent).postDataJSON().words, text);
  assert.equal(await value(), '');
  // In the chat it's laid out the same way.
  assert.equal(await chat.locator('.talk-you strong').first().innerText(), 'bold');
  assert.equal(await chat.locator('.talk-you li').innerText(), 'one');
  assert.deepEqual(errors, []);
});

test('undo, bold by its key, the caret and pasting', async (t) => {
  const { page, field, value, caret, errors } = await openChat(t);
  const paste = (text) =>
    field.evaluate((n, words) => {
      const data = new DataTransfer();
      data.setData('text/plain', words);
      data.setData('text/html', `<b>${words}</b>`);
      n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  await field.click();
  await page.keyboard.type('one two');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('three');
  assert.deepEqual(await caret(), [13, 13]);
  await field.evaluate((n) => n.setSelectionRange(4, 7));
  assert.deepEqual(await caret(), [4, 7]);
  await page.keyboard.press(`${MOD}+b`);
  assert.equal(await value(), 'one **two**\nthree');
  await page.keyboard.press(`${MOD}+b`);
  assert.equal(await value(), 'one two\nthree');
  await page.keyboard.press(`${MOD}+z`);
  assert.equal(await value(), 'one **two**\nthree');
  await page.keyboard.press(`${MOD}+a`);
  assert.deepEqual(await caret(), [0, 17]);
  await paste('# A\r\n\r\n- *b*\n');
  assert.equal(await value(), '# A\n\n- *b*\n');
  assert.equal(await field.locator('.m-head').count(), 1);
  await page.keyboard.press(`${MOD}+z`);
  assert.equal(await value(), 'one **two**\nthree');
  await field.fill('- one\n\nlast');
  await page.keyboard.type(' word');
  assert.equal(await value(), '- one\n\nlast word', 'the caret is after several lines that came at once');
  await paste('x'.repeat(3000));
  assert.equal((await value()).length, 2000, 'no longer than a message can be');
  await page.keyboard.type('y');
  assert.equal((await value()).length, 2000);
  assert.deepEqual(errors, []);
});

test('Chinese through an input method, and Enter that only picks the words', async (t) => {
  const { page, field, value, errors } = await openChat(t);
  await field.click();
  await page.keyboard.type('**');
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['n', 'ni', 'nih', '你好'])
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await field.evaluate((n) =>
    n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true })),
  );
  assert.match(await value(), /^\*\*/, 'it wasn’t sent');
  await cdp.send('Input.insertText', { text: '你好' });
  await page.keyboard.type('**灯');
  assert.equal(await value(), '**你好**灯');
  await field.locator('.m-strong', { hasText: '你好' }).waitFor();
  assert.deepEqual(errors, []);
});

test('without the engine it’s a plain field that works', async (t) => {
  const { page, field, value, caret } = await openChat(t, { engine: false });
  await field.click();
  await page.keyboard.type('one');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two');
  assert.equal(await value(), 'one\ntwo');
  assert.deepEqual(await caret(), [7, 7]);
  const sent = page.waitForRequest((r) => r.url().endsWith('/desk/api/talks') && r.method() === 'POST');
  await page.keyboard.press('Enter');
  assert.equal((await sent).postDataJSON().words, 'one\ntwo');
});

test('what’s typed before the engine is here stays, with the caret', async (t) => {
  const d = await openDesk(t, [WAVE]),
    { page } = d;
  let go;
  const held = new Promise((r) => (go = r));
  await page.route('**/writer/*/engine.js*', async (r) => {
    await held;
    await r.continue();
  });
  await page.goto(d.base);
  await tab(page, 'waves').click();
  await card(page, 'wave').locator('[data-act="talk"]').first().click();
  const field = page.locator('.leaf.talk .chat-field');
  await field.click();
  await page.keyboard.type('a **b** d');
  await page.keyboard.press('ArrowLeft');
  go();
  await page.locator('.leaf.talk .chat-field.ProseMirror').waitFor();
  await page.keyboard.type('c');
  assert.equal(await field.evaluate((n) => n.value), 'a **b** cd');
  assert.equal(await field.locator('.m-strong').innerText(), 'b');
});
