// A run that waits behind one that asks: its tag leads to the card that asks, and a double press answers nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

test('“Waits for your yes” goes to the card that asks, whose Yes rests for a moment', async (t) => {
  const { page, errors } = await openDesk(t, [
    [
      'own',
      'Own',
      {
        panes: [
          { id: 'go', app: 'button', x: 0, y: 0, w: 288, h: 192 },
          { id: 'q1', app: 'ask', x: 340, y: 0, w: 360, h: 288 },
          { id: 'q2', app: 'ask', x: 340, y: 340, w: 360, h: 288 },
        ],
        cables: [
          { from: 'go', out: 'trigger', to: 'q1', in: 'run' },
          { from: 'q1', out: 'text', to: 'q2', in: 'text' },
        ],
      },
    ],
  ]);
  await tab(page, 'own').click();
  const press = card(page, 'go').locator('.card-press'),
    yes = (id) => card(page, id).locator('.ai-yes'),
    tag = card(page, 'q1').locator('> .due-tag');
  await press.click();
  await yes('q1').waitFor();
  await page.waitForTimeout(700);
  await yes('q1').click();
  await yes('q2').waitFor();
  await page.waitForTimeout(700);
  await press.click();
  await until(
    'the second run says what it waits for',
    () => tag.innerText().catch(() => ''),
    (s) => s === 'Waits for your yes',
  );
  // Both presses in one go, as the second half of a double press would land on Yes.
  await page.evaluate(() => {
    document.querySelector('.pane[data-id="q1"] > .due-tag').click();
    document.querySelector('.pane[data-id="q2"] .ai-yes').click();
  });
  await page.waitForTimeout(900);
  assert.ok(await yes('q2').isEnabled(), 'the question still stands');
  await yes('q2').click();
  await yes('q2').waitFor({ state: 'detached' });
  await yes('q1').waitFor(); // the second run has begun
  assert.deepEqual(errors, []);
});
