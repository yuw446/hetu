// Hetu without a mouse, and for someone who hears it: the way past the side bar, the arrows in Hetu's menu, moving a card and changing its size with the keys, and what's said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const panes = [
  { id: 'low', app: 'slider', value: 0.4, name: 'Bass', x: 0, y: 0, w: 288, h: 168 },
  { id: 'high', app: 'slider', value: 0.4, x: 360, y: 0, w: 288, h: 168 },
];
const holds = (page) =>
  page.evaluate(() => {
    const n = document.activeElement;
    return n.getAttribute('aria-label') || n.textContent.trim();
  });
const said = (page) => page.evaluate(() => document.querySelector('.said-aloud')?.dataset.says || '');

test('the keys alone get to a card, move it and change its size', async (t) => {
  const { page, saved, errors } = await openDesk(t, [['own', 'Own', { panes, camera: { x: 60, y: 60, scale: 1 } }]]);
  await tab(page, 'own').click();
  await card(page, 'low').waitFor();
  const at = async (id) => (await saved('own')).layout.panes.find((p) => p.id === id);
  // The first stop leads past the side bar.
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator('.skip').focus();
  assert.equal(await holds(page), 'Skip to cards');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.closest('.pane')?.dataset.id), 'low');
  // Both sliders have a name of their own, and it says what they are.
  assert.equal(await card(page, 'low').getAttribute('aria-label'), 'Bass, Slider');
  assert.equal(await page.getByRole('heading', { name: 'Bass', level: 2 }).count(), 1);

  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key);
  await until(
    'it moved',
    () => at('low'),
    (p) => p.x === 72 && p.y === 24,
  );
  await until(
    'it was said',
    () => said(page),
    (s) => s === 'Bass moved 3 right, 1 down',
  );
  await page.keyboard.press('Shift+ArrowRight');
  await until(
    'it grew',
    () => at('low'),
    (p) => p.w === 312 && p.h === 168,
  );
  for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowLeft');
  await until(
    'it stops at the narrowest',
    () => at('low'),
    (p) => p.w < 312 && p.w >= 120,
  );
  // Each run of keys is one step to undo.
  await page.keyboard.press('ControlOrMeta+z');
  await until(
    'the size is back',
    () => at('low'),
    (p) => p.w === 312,
  );
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await until(
    'the place is back',
    () => at('low'),
    (p) => p.w === 288 && p.x === 0 && p.y === 0,
  );

  // Chosen cards go together, and the arrows on a slider are its own.
  await card(page, 'low')
    .locator('.pane-bar .title')
    .click({ modifiers: ['Shift'] });
  await card(page, 'high')
    .locator('.pane-bar .title')
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('ArrowUp');
  await until(
    'both moved',
    () => Promise.all([at('low'), at('high')]),
    (all) => all.every((p) => p.y === -24),
  );
  await page.keyboard.press('Escape');
  const slider = card(page, 'low').getByRole('slider').first();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(800);
  assert.equal((await at('low')).x, 0);
  assert.deepEqual(errors, []);
});

test('the arrows go through Hetu’s menu, and Escape gives the keys back', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes }]]);
  const mark = page.locator('.mark').first();
  await mark.focus();
  await page.keyboard.press('Enter');
  const rows = await page
    .locator('.menu')
    .evaluate((m) =>
      [...m.querySelectorAll('button, a[href]')]
        .filter((n) => !n.disabled && n.offsetParent)
        .map((n) => n.getAttribute('aria-label') || n.textContent.trim()),
    );
  assert.ok(rows.length > 5);
  assert.equal(await holds(page), rows[0]);
  await page.keyboard.press('ArrowDown');
  assert.equal(await holds(page), rows[1]);
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
  await page.keyboard.press('End');
  assert.equal(await holds(page), rows.at(-1));
  await page.keyboard.press('ArrowDown');
  assert.equal(await holds(page), rows[0]);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('.menu').isHidden());
  assert.equal(await holds(page), 'Hetu menu');
  // By mouse nothing in it is singled out.
  await mark.click();
  assert.equal(await page.locator('.menu :focus').count(), 0);
  assert.deepEqual(errors, []);
});

test('more contrast, asked for on the device, makes quiet words stronger', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes }]]);
  const quiet = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dim').trim());
  const was = await quiet();
  await page.emulateMedia({ contrast: 'more' });
  assert.notEqual(await quiet(), was);
  await page.emulateMedia({ contrast: 'more', colorScheme: 'dark' });
  assert.notEqual(await quiet(), was);
  assert.deepEqual(errors, []);
});
