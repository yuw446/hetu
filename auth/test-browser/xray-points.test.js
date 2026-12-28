// X-ray points at what it explains (agents/xray-now.js, agents/xray-way.js), on a desk in a real browser. The answer is a made-up one: no AI is asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'near', app: 'tone', name: 'Near', x: 400, y: 0, w: 288, h: 320 },
    { id: 'far', app: 'wave', name: 'Far', x: 6000, y: 0, w: 288, h: 168 },
  ],
  cables: [],
};
const events = (...all) => all.map((x) => `data: ${JSON.stringify(x)}\n\n`).join('');

test('a name in an answer points at its card, and the view goes there only by a press', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]]);
  const minds = [{ who: 'claude', name: 'Claude', model: 'claude-opus-5-6', way: 'metered', ready: true }];
  await page.route(/\/desk\/api\/xray(\?.*)?$/, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { minds, first: minds[0], closed: [], strange: [], opens: [] } })
      : r.fulfill({
          contentType: 'text/event-stream',
          body: events(
            {
              names: {
                cards: { k1: 'speed', k2: 'far' },
                cords: {},
                parts: [],
                inside: { t1: { card: 'near', is: 'control', name: 'at-peak' } },
              },
            },
            { text: '[[k1]] is here, [[t1]] sets how high, and [[k2]] is over there.' },
            { done: true, cost: 0.01 },
          ),
        }),
  );
  await tab(page, 'first').click();
  await card(page, 'speed').waitFor();
  await page.waitForTimeout(500);
  await page.locator('.board-xray').click();
  const ask = page.locator('.xray-line .chat-field'),
    names = page.locator('.xray-log .xray-name'),
    way = page.locator('.xray-way'),
    at = () => page.locator('.world').evaluate((n) => n.style.transform),
    now = () => page.locator('.pane.xray-now').evaluateAll((all) => all.map((n) => n.dataset.id));
  await ask.fill('What is there?');
  await until('it can be asked', () => page.locator('.xray [aria-label="Ask"]').isEnabled(), Boolean);
  await ask.press('Enter');
  await page.locator('.xray-wish').waitFor();
  const before = await at();
  assert.deepEqual(await now(), []);
  await names.first().hover();
  assert.deepEqual(await now(), ['speed']);
  assert.equal(await way.count(), 0);
  await names.last().hover();
  assert.deepEqual(await now(), ['far']);
  assert.equal(await way.innerText(), 'Far');
  await names.nth(1).hover();
  const ring = page.locator('.xray-ring.is-now');
  assert.deepEqual(
    [await now(), await ring.count(), await way.count()],
    [['near'], 0, 0],
    'too far out to see a control, its card stands in',
  );
  await ask.hover();
  assert.deepEqual([await now(), await way.count(), await at()], [[], 0, before]);
  // With the keyboard, and then along the way.
  await names.last().focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await way.waitFor();
  assert.equal(await at(), before);
  await way.click();
  await until('the view goes there', at, (x) => x !== before);
  await way.waitFor({ state: 'detached' });
  // A press on a control's name goes close enough to see it.
  await names.nth(1).click();
  await ring.waitFor();
  assert.deepEqual(await now(), []);
  assert.deepEqual(errors, []);
});
