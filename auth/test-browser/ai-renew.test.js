// Bringing the AI cards up to date works the board out a few times, not once for each card (renew in agents/ai.js): with 35 of them it held the page for a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

test('many AI cards are brought up to date without working the board out for each', async (t) => {
  const panes = Array.from({ length: 16 }, (_, i) => ({
    id: `p-${String(i).padStart(12, '0')}`,
    app: i % 2 ? 'ai' : 'paint',
    x: (i % 4) * 520,
    y: Math.floor(i / 4) * 420,
    w: 480,
    h: 380,
  }));
  const { page, errors } = await openDesk(t, [['many', 'Many', { panes }]]);
  await tab(page, 'many').click();
  await card(page, panes[15].id).locator('textarea').first().waitFor();
  await page.waitForTimeout(1500); // what a board does as it opens is over
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const count = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'RecalcStyleCount').value;
  const before = await count(),
    asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/desk/api/ai');
  await page.evaluate(() => dispatchEvent(new Event('hetu:computers')));
  await asked;
  await page.waitForTimeout(400);
  const took = (await count()) - before;
  assert.ok(took < panes.length / 2, `the styles were worked out ${took} times for ${panes.length} cards`);

  // The layer over a prompt still lies over it, also when its words come with all the others.
  const box = await card(page, panes[15].id)
    .locator('.ask-box')
    .evaluate((n) => {
      const a = n.querySelector('textarea'),
        b = n.querySelector('.ask-ink');
      return [a.clientWidth, a.clientHeight, parseFloat(b.style.width), parseFloat(b.style.height)];
    });
  assert.deepEqual(box.slice(2), box.slice(0, 2));
  assert.ok(box[0] > 0);
  assert.deepEqual(errors, []);
});
