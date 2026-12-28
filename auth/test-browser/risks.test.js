// What a card may do, in symbols (desk/cards/risk-marks.js), on a desk in a real browser: on the cards' bars, in their list, and beside Start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const at = (id, app, x, y, more = {}) => ({ id, app, x, y, w: 384, h: 240, ...more });
const PANES = [
  at('words', 'ai', 0, 0, { title: 'Write the post', wait: true, h: 336 }),
  at('out', 'send', 480, 0, { wait: true }),
  at('cam', 'camera', 960, 0),
  at('level', 'slider', 0, 432, { w: 288, h: 168 }),
  at('small', 'gmail', 480, 432, { w: 240, title: 'Mail from the studio' }),
  at('door', 'hook', 960, 432),
];
const CABLES = [
  { from: 'words', out: 'text', to: 'out', in: 'text' },
  { from: 'small', out: 'text', to: 'words', in: 'text' },
];

for (const [where, viewport, scheme] of [
  ['the desk', null, 'light'],
  ['the desk in the dark', null, 'dark'],
  ['a phone', { width: 390, height: 844 }, 'light'],
])
  test(`cards show what they may do, and a press says why, on ${where}`, async (t) => {
    const { page, errors } = await openDesk(t, [['own', 'Own', { panes: PANES, cables: CABLES }]], {
      ai: true,
      scale: 2,
    });
    await page.emulateMedia({ colorScheme: scheme });
    const shot = async (name) => {
      if (PICS) await page.screenshot({ path: `${PICS}/risks-${name}-${viewport ? 'phone' : scheme}.png` });
    };
    await tab(page, 'own').click();
    if (viewport) await page.setViewportSize(viewport);
    await card(page, 'words').waitFor();
    const marks = (id) => card(page, id).locator('.pane-bar > .risks');
    await marks('words').waitFor();
    assert.equal(await marks('words').getAttribute('aria-label'), 'What it may do: Money');
    assert.equal(await marks('small').getAttribute('aria-label'), 'What it may do: Sends, Personal');
    assert.equal(await marks('door').getAttribute('aria-label'), 'What it may do: Access, Internet');
    assert.equal(await marks('level').count(), 0, 'nothing is said of a slider, and nothing calls it safe');
    const line = page.locator('.risk-line');
    assert.match(await line.innerText(), /Money[\s\S]*Write the post[\s\S]*Sends/);
    await page.waitForTimeout(500);
    await shot('board');
    await marks('words').click();
    const pop = page.locator('.risk-pop');
    await pop.waitFor();
    assert.deepEqual(await pop.locator('li b').allInnerTexts(), ['Money', 'Sends']);
    assert.match(await pop.innerText(), /“Send webhook”: Text goes to/, 'with the card that brings it');
    assert.match(await pop.locator('.risk-mix').innerText(), /what’s yours and can send it out/);
    await page.waitForTimeout(400);
    await shot('list');
    await page.keyboard.press('Escape');
    await pop.waitFor({ state: 'detached' });
    if (!viewport) assert.equal(await marks('words').evaluate((b) => b === document.activeElement), true);
    assert.deepEqual(errors, []);
  });
