// The cords that were just changed are marked: a new one lit, a pulled one dashed, longer when somebody else did it (cords/lately.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const pane = (id, app, x, y) => ({ id, app, name: id, x, y, w: 288, h: 168 }),
  cord = (from, to) => ({ from, out: 'level', to, in: 'speed' });
const layout = (b) => ({
  panes: [
    pane(`${b}a`, 'slider', 0, 0),
    pane(`${b}b`, 'slider', 360, 0),
    pane(`${b}c`, 'wave', 0, 360),
    pane(`${b}d`, 'wave', 360, 360),
    pane(`${b}low`, 'wave', 0, 2400),
    pane(`${b}low2`, 'wave', 480, 2760),
  ],
  cables: [cord(`${b}a`, `${b}c`)],
});
const count = (page, what) => () => page.locator(`.cords > ${what}:not([data-gone])`).count();
const none = (n) => n === 0;

test('an agent’s cord is lit until it was seen, and the one it took out is dashed', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['b', 'B', layout('')]], { ai: true });
  await tab(page, 'b').click();
  await page.locator('.cord').waitFor({ state: 'attached' });
  assert.equal(await count(page, '.cord-lit')(), 0, 'opening a board marks nothing');
  await agent('board_cords', { board: 'b', unplug: [cord('a', 'c')], plug: [cord('a', 'd')] });
  await page.locator('.cords > .cord-lit.theirs').waitFor({ state: 'attached' });
  assert.equal(await count(page, '.cord-pulled.theirs')(), 1);
  assert.equal(await count(page, '.cord.lately.theirs')(), 1);
  await page.locator('.rewired', { hasText: '1 cord plugged in, 1 unplugged' }).waitFor();
  assert.ok(await page.locator('.rewired button', { hasText: 'Show' }).isHidden(), 'both are in view');
  assert.equal(await page.locator('.changed').count(), 0, 'the cards needn’t say it too');
  await until('the marks go', count(page, ':is(.cord-lit, .cord-pulled, .lately)'), none);
  await until(
    'and the bar',
    () => page.locator('.rewired').isVisible(),
    (on) => !on,
    9000,
  );
  assert.deepEqual(errors, []);
});

test('one’s own cord shows briefly, also with Undo, and without a bar', async (t) => {
  const { page, errors } = await openDesk(t, [['b', 'B', layout('')]]);
  await tab(page, 'b').click();
  await page.locator('.cord').waitFor({ state: 'attached' });
  await drag(
    page,
    await middle(card(page, 'b').locator('.port.out').first()),
    await middle(card(page, 'd').locator('.pane-bar')),
  );
  await page.locator('.cords > .cord-lit.mine').waitFor({ state: 'attached' });
  await until('it goes', count(page, '.cord-lit'), none);
  await page.keyboard.press('ControlOrMeta+z');
  await page.locator('.cords > .cord-pulled.mine').waitFor({ state: 'attached' });
  await until('that too', count(page, '.cord-pulled'), none);
  assert.ok(await page.locator('.rewired').isHidden());
  assert.deepEqual(errors, []);
});

test('what changed out of view, on a board that isn’t open, waits there', async (t) => {
  const { page, agent, errors } = await openDesk(
    t,
    [
      ['b', 'B', layout('')],
      ['z', 'Z', layout('z')],
    ],
    { ai: true },
  );
  await tab(page, 'b').click();
  await page.locator('.cord').waitFor({ state: 'attached' });
  await agent('board_cords', { board: 'z', plug: [cord('zlow', 'zlow2')] });
  await page.waitForTimeout(5000); // the desk looks for changes every 4 seconds
  await tab(page, 'z').click();
  const show = page.locator('.rewired button', { hasText: 'Show' });
  await show.click();
  await until('it’s shown', () => show.isHidden(), Boolean);
  assert.equal(await count(page, '.cord-lit.theirs')(), 1);
  await until('and seen', count(page, '.cord-lit'), none);
  assert.deepEqual(errors, []);
});

test('from far away the new cord’s line has the colour, until the bar is closed', async (t) => {
  const { page, agent, errors } = await openDesk(
    t,
    [['b', 'B', { ...layout(''), camera: { x: 90, y: 90, scale: 0.25 } }]],
    {
      ai: true,
    },
  );
  await tab(page, 'b').click();
  await page.locator('.far-links path').first().waitFor({ state: 'attached' });
  await agent('board_cords', { board: 'b', plug: [cord('b', 'd')] });
  const line = page.locator('.far-links:not(.ties) .news.theirs');
  await line.waitFor({ state: 'attached' });
  assert.equal(await line.count(), 1);
  await page.waitForTimeout(4500); // longer than it would stand near by
  assert.equal(await line.count(), 1);
  await page.locator('.rewired [aria-label="Close"]').click();
  await until(
    'it goes',
    () => line.count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});
