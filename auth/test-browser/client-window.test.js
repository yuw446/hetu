// The Settings page of Hetu's client (../client-front/page/page.js) in a real browser, when a chat had it opened: ../client-front/aside.go.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { playwright } from './open.js';
import { until } from './use.js';

const part = (name) => fs.readFileSync(new URL(`../client-front/page/${name}`, import.meta.url), 'utf8');
const PAGE = part('index.html')
  .replace('/*page.css*/', () => part('base.css') + part('page.css'))
  .replace('/*page.js*/', () => part('page.js').replace('/*icons*/ {}', () => part('icons.json')));
const GROUPS = [
  { id: 'general', name: 'General', icon: 'laptop', parts: [] },
  {
    id: 'ai',
    name: 'AI',
    icon: 'spark',
    parts: [
      {
        title: 'Claude',
        rows: [
          {
            kind: 'words',
            title: 'Chats',
            inside: [
              { kind: 'number', title: 'At most', value: 20, unit: 'a day', do: 'chats' },
              { kind: 'button', title: 'Stop', do: 'stop', icon: 'close' },
            ],
          },
        ],
      },
    ],
  },
];
const LEAD = { n: 1, group: 'ai', row: 'Claude/Chats' };

/** The page, opened by a chat. seen: whether the window is in sight. */
async function opened(t, seen = true) {
  const { chromium } = await playwright(),
    browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 820, height: 640 } });
  await page.addInitScript((seen) => {
    window.said = [];
    window.hetuTest = { postMessage: (text) => window.said.push(JSON.parse(text).do) };
    window.seen = seen;
    Object.defineProperty(document, 'visibilityState', { get: () => (window.seen ? 'visible' : 'hidden') });
  }, seen);
  await page.goto(`data:text/html;charset=utf-8;base64,${Buffer.from(PAGE).toString('base64')}`);
  const show = (n, lead) =>
    page.evaluate((x) => window.hetu.show({ dot: 'green', title: 'Connected', name: '', ...x }), {
      n,
      groups: GROUPS,
      lead,
    });
  await show(1);
  const rests = () => page.evaluate(() => document.body.inert);
  return { page, show, rests, said: () => page.evaluate(() => window.said) };
}

test('a window that a chat opened takes no press and no key until it was in sight for a moment', async (t) => {
  const { page, show, rests, said } = await opened(t);
  assert.equal(await rests(), false, 'one that was opened here can be pressed at once');
  const began = await page.evaluate(() => performance.now());
  await show(2, LEAD);
  const box = await page.getByText('Stop', { exact: true }).boundingBox();
  await page.mouse.click(box.x + 5, box.y + 5);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  // 'drawn' comes by itself, once the page was on the screen.
  if (await rests())
    assert.deepEqual(
      (await said()).filter((x) => x !== 'drawn'),
      ['ready'],
    );
  await page.waitForFunction(() => !document.body.inert);
  assert.ok((await page.evaluate(() => performance.now())) - began >= 600);
  await show(3, LEAD);
  assert.equal(await rests(), false, 'the same window, drawn again, doesn’t rest again');
  await page.mouse.click(box.x + 5, box.y + 5);
  await until('it was pressed', said, (x) => x.includes('stop'));
});

test('it rests for as long as it isn’t in sight', async (t) => {
  const { page, show, rests } = await opened(t, false);
  await show(2, LEAD);
  await page.waitForTimeout(1200);
  assert.equal(await rests(), true);
  await page.evaluate(() => (window.seen = true));
  await page.waitForTimeout(300);
  assert.equal(await rests(), true, 'counted from when it’s in sight');
  await page.waitForFunction(() => !document.body.inert);
});
