// X-ray's tour of a board (agents/xray-tour.js), on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, x, y) => ({
  id,
  app: 'slider',
  name: id[0].toUpperCase() + id.slice(1),
  value: 0.2,
  x,
  y,
  w: 288,
  h: 168,
});
const LAYOUT = {
  panes: [
    slider('third', 0, 0),
    slider('far', 6000, 5000),
    { id: 'second', app: 'wave', name: 'Second', x: 400, y: 0, w: 288, h: 168 },
  ],
  cables: [{ from: 'far', out: 'level', to: 'second', in: 'speed' }],
};

test('a tour goes from card to card by Next and Back, and the view moves by nothing else', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', LAYOUT]]);
  await tab(page, 'first').click();
  await card(page, 'third').waitFor();
  await page.waitForTimeout(500);
  const asked = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/xray')) asked.push(r.url());
  });
  const at = () => page.locator('.world').evaluate((n) => n.style.transform),
    stop = page.locator('.xray-tour h3'),
    next = page.locator('.xray-tour .tour-main'),
    back = page.locator('.xray-tour .tour-word');
  await page.locator('.board-xray').click();
  const before = await at();
  await page.getByRole('button', { name: 'Show me round', exact: true }).click();
  await stop.waitFor();
  assert.equal(await stop.innerText(), 'Far');
  await until('the view comes to the first stop', at, (x) => x !== before);
  assert.equal(await page.locator('.stage .xray-n:not(.leaving, .leaving *)').count(), 1);
  assert.equal(await back.isDisabled(), true);

  // A question that the move brings under the pointer takes no press at first, and then it does.
  await next.click();
  assert.equal(await stop.innerText(), 'Second');
  await card(page, 'second').evaluate((n) => {
    const box = document.createElement('div'),
      yes = document.createElement('button');
    box.dataset.asks = '';
    yes.onclick = () => (window.said = (window.said || 0) + 1);
    box.append(yes);
    n.append(box);
    window.press = () => yes.click();
    window.press();
  });
  assert.equal(await page.evaluate(() => window.said), undefined);
  await page.waitForTimeout(1300);
  await page.evaluate(() => window.press());
  assert.equal(await page.evaluate(() => window.said), 1);

  await next.click();
  assert.equal(await stop.innerText(), 'Third');
  assert.equal(await next.innerText(), 'Done');
  await back.click();
  assert.equal(await stop.innerText(), 'Second');
  await next.click();
  await next.click();
  assert.equal(await page.locator('.xray-tour').count(), 0);
  assert.equal(await page.locator('.xray').count(), 1);
  assert.equal(await page.locator('.stage :is(.xray-n, .xray-on):not(.leaving, .leaving *)').count(), 0);
  assert.deepEqual(asked, []);
  assert.deepEqual(errors, []);
});
