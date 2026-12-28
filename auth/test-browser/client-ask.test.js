// The page of a question in Hetu's client (../client-front/page/ask.js) in a real browser. What the app does with what it says: ../client-front/asking_test.go.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { playwright } from './open.js';
import { until } from './use.js';

const part = (name) => fs.readFileSync(new URL(`../client-front/page/${name}`, import.meta.url), 'utf8');
const PAGE = part('ask.html')
  .replace('/*page.css*/', () => part('base.css') + part('ask.css'))
  .replace('/*page.js*/', () => part('ask.js').replace('/*icons*/ {}', () => part('icons.json')));

/** The page with a question in it, or a note. draws: whether the system draws it. Gives the page and what it told the app, in order. */
async function asked(t, draws, ask = { title: 'Render this scene?', no: 'No', yes: [{ title: 'Render' }] }) {
  const { chromium } = await playwright(),
    browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 500, height: 420 } });
  await page.addInitScript((draws) => {
    window.said = [];
    window.hetuTest = { postMessage: (text) => window.said.push(JSON.parse(text)) };
    if (!draws) window.requestAnimationFrame = () => 0;
  }, draws);
  await page.goto(`data:text/html;charset=utf-8;base64,${Buffer.from(PAGE).toString('base64')}`);
  await page.evaluate((ask) => window.hetu.ask({ key: 'k', from: 'Hetu', ...ask }), ask);
  return { page, said: async () => (await page.evaluate(() => window.said)).map((x) => x.do) };
}

test('a question says that it was drawn, and then read', async (t) => {
  const { page, said } = await asked(t, true);
  await until('it was read', said, (x) => x.includes('read'));
  assert.deepEqual(await said(), ['ready', 'shown', 'drawn', 'read']);
  assert.ok(await page.getByRole('button', { name: 'Render' }).isDisabled(), 'the app says when a yes can be pressed');
});

test('a note without a question is shown, and can only be closed', async (t) => {
  const { page, said } = await asked(t, true, { title: 'Hetu Client is updated', no: 'Close', yes: null });
  await until('it was read', said, (x) => x.includes('read'));
  assert.equal(await page.getByRole('button').count(), 1);
});

test('a question that is never drawn is never read, and only No can be pressed', async (t) => {
  const { page, said } = await asked(t, false);
  await page.waitForTimeout(1500);
  assert.deepEqual(await said(), ['ready', 'shown']);
  assert.ok(await page.getByRole('button', { name: 'Render' }).isDisabled());
  await page.getByRole('button', { name: 'No', exact: true }).click();
  assert.deepEqual(await said(), ['ready', 'shown', 'answer']);
});

test('a key in the first second answers nothing, and later it says no', async (t) => {
  const { page, said } = await asked(t, true);
  await until('it was read', said, (x) => x.includes('read'));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  assert.ok(!(await said()).includes('answer'), 'it was meant for the window before');
  await page.waitForTimeout(1100);
  await page.evaluate(() => dispatchEvent(new Event('focus'))); // it went behind another window and came back
  await page.keyboard.press('Enter');
  assert.ok(!(await said()).includes('answer'), 'the second begins again');
  await page.waitForTimeout(1100);
  await page.keyboard.press('Enter');
  assert.deepEqual((await page.evaluate(() => window.said)).pop(), { key: 'k', do: 'answer', at: 0 });
});
