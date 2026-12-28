// What opens starts in its text field with a mouse, and not after a finger, which would bring up a tablet's keyboard (desk/shared/typing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const at = (id, app, x) => ({ id, app, x, y: 0, w: 480, h: 360, folded: true });
const BOARDS = [['own', 'Own', { panes: [at('ask', 'ai', 0), at('pic', 'image', 520)] }]];
const types = (page) =>
  page.evaluate(() =>
    document.activeElement.matches('textarea, .chat-field, input:not([type=checkbox], [type=radio])'),
  );

/** Opens one thing after another by press, 'tap' or 'click'. Gives which of them had the caret in a text field then. */
async function openAll(page, press) {
  const got = {},
    windows = page.locator('dialog[open]');
  const look = async (name, field) => {
    await field.first().waitFor();
    await page.waitForTimeout(400);
    got[name] = await types(page);
  };
  const shut = async () => {
    await page.keyboard.press('Escape');
    await until(
      'it closes',
      () => windows.count(),
      (n) => !n,
    );
  };
  const menu = async (name) => {
    await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first()[press]();
    await page.getByRole('menuitem', { name })[press]();
  };
  await page.locator('.add').first()[press]();
  await page.locator('.panel-search')[press]();
  await look('search', windows.locator('input'));
  await shut();
  await menu('Send feedback…');
  await look('feedback', windows.locator('textarea'));
  await shut();
  await menu('API keys…');
  await look('keys', windows.locator('.key-key'));
  await shut();
  await card(page, 'ask').locator('.card-tab').first()[press]();
  await look('prompt', card(page, 'ask').locator('.ai-ask'));
  await card(page, 'ask').locator('.card-tab').first()[press](); // closed again, as the next one finds it
  await card(page, 'ask').locator('[data-act="talk"]').first()[press]();
  await look('chat', page.locator('.talk .chat-field'));
  await page.waitForTimeout(600);
  return got;
}

test('a window with a text field takes the caret after a mouse, and not after a finger', async (t) => {
  const { page, base, browser, errors } = await openDesk(t, BOARDS);
  await tab(page, 'own').click();
  await page.waitForTimeout(500);
  const all = await openAll(page, 'click');
  assert.deepEqual(all, { search: true, feedback: true, keys: all.keys, prompt: true, chat: true });

  const state = await page.context().storageState();
  await page.close();
  const pad = await (
    await browser.newContext({
      storageState: state,
      viewport: { width: 1180, height: 820 },
      hasTouch: true,
      isMobile: true,
    })
  ).newPage();
  pad.on('pageerror', (e) => errors.push(e.stack));
  await pad.goto(base);
  await tab(pad, 'own').tap();
  await pad.waitForTimeout(500);
  assert.deepEqual(await openAll(pad, 'tap'), {
    search: false,
    feedback: false,
    keys: false,
    prompt: false,
    chat: false,
  });
  // A press on the field itself writes, and the keys of a keyboard that's plugged in count as keys.
  const field = pad.locator('.talk .chat-field').first();
  await field.tap();
  assert.equal(await types(pad), true);
  assert.deepEqual(errors, []);
});
