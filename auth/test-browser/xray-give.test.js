// X-ray gives work to a card's own chat (agents/xray-give.js), on a desk in a real browser. The answer is a made-up one: no AI is asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const LAYOUT = {
  panes: [
    { id: 'speed', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', name: 'Wave', x: 400, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'speed', out: 'level', to: 'wave', in: 'speed' }],
};
const events = (...all) => all.map((x) => `data: ${JSON.stringify(x)}\n\n`).join('');

test('what X-ray found goes to a card’s chat by one press, with Fran’s own words apart, and X-ray stays on', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]]);
  const minds = [{ who: 'claude', name: 'Claude', model: 'claude-opus-5-6', way: 'metered', ready: true }];
  await page.route(/\/desk\/api\/xray(\?.*)?$/, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { minds, first: minds[0], closed: [], strange: [], opens: [] } })
      : r.fulfill({
          contentType: 'text/event-stream',
          body: events(
            { names: { cards: { k1: 'speed', k2: 'wave' }, cords: {}, parts: [], inside: {} } },
            { text: '[[k1]] is set low, so [[k2]] is slow.' },
            { done: true, cost: 0.01 },
          ),
        }),
  );
  let presses = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/xray/hand')) presses++;
  });
  await tab(page, 'first').click();
  await card(page, 'wave').waitFor();
  await page.locator('.board-xray').click();
  const ask = page.locator('.xray-line .chat-field'),
    give = page.locator('.xray-give'),
    go = give.locator('.tour-main');
  await ask.fill('Why is it slow?');
  await until('it can be asked', () => page.locator('.xray [aria-label="Ask"]').isEnabled(), Boolean);
  await ask.press('Enter');
  await page.locator('.xray-wish').click();
  await page.locator('.ctx .ctx-item', { hasText: 'Speed' }).click();
  await give.waitFor();
  assert.equal(await give.locator('textarea').inputValue(), 'Why is it slow?');
  assert.match(await give.innerText(), /“Speed” is set low, so “Wave” is slow\./);
  await go.evaluate((n) => n.click());
  assert.equal(presses, 0, 'a press in the first moment does nothing');
  await page.waitForTimeout(700);
  await give.locator('textarea').fill('Set it higher');
  await go.dblclick();
  await give.waitFor({ state: 'detached' });
  assert.equal(presses, 1);
  await until(
    'it’s in the list',
    () => page.locator('.xray-given').innerText(),
    (x) => /Speed\s+Waits for your AI/.test(x),
  );
  const said = await page.evaluate(async () => (await (await fetch('/desk/api/talks')).json()).talks);
  assert.deepEqual(
    said.flatMap((x) => x.said.map((m) => [x.card, m.words, m.came.from, m.came.found])),
    [['speed', 'Set it higher', 'xray', '“Speed” is set low, so “Wave” is slow.']],
  );
  assert.equal(await page.locator('.xray').count(), 1);
  assert.deepEqual(errors, []);
});
