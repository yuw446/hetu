// "Make it yours" on one of Hetu's own cards, and back, with undo between (desk/basics/owning.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

test('a Slider made yours keeps its place, number and cord, and goes back', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 40, y: 80, scale: 1 },
          panes: [
            { id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168, value: 0.25, low: 0, high: 10 },
            { id: 'r', app: 'range', x: 480, y: 0, w: 336, h: 288 },
          ],
          cables: [{ from: 's', out: 'level', to: 'r', in: 'level' }],
        },
      ],
    ],
    { ai: true },
  );
  const pics = process.env.PICS,
    snap = (name) => pics && page.screenshot({ path: `${pics}/${name}.png` });
  await tab(page, 'own').click();
  const s = card(page, 's'),
    inside = s.frameLocator('iframe'),
    frames = () => s.locator('iframe').count(),
    level = () => card(page, 'r').locator('.card-figure').textContent(),
    /** Playwright brings the card into view before a press, and the menu closes when the board scrolls: so first the one, then the other. */
    menu = async () => {
      await s.locator('.pane-bar').hover();
      await page.waitForTimeout(100);
      await s.locator('.pane-bar').click({ button: 'right' });
    };
  await s.locator('input[type="range"]').waitFor();
  await until('the cord brings a number', level, (x) => Number(x) > 0);
  const size = () => s.evaluate((x) => [x.offsetWidth, x.offsetHeight, x.style.left, x.style.top]),
    before = await size(),
    was = await level();
  await menu();
  await page.getByText('Make it yours…').hover();
  await page.getByText('Make it yours and open its code').waitFor();
  await snap('own-1-menu');
  await page.getByText('Make it yours and open its code').click();
  await until('it is a custom card', frames, (n) => n === 1);
  await inside.locator('input[type="range"]').waitFor();
  await snap('own-2-mine');
  assert.deepEqual(await size(), before);
  await until('the cord stays', level, (x) => x === was);
  await page.keyboard.press('Escape');
  await inside.locator('input[aria-label="Max"]').click();
  await inside.locator('input[aria-label="Max"]').fill('20');
  await inside.locator('input[aria-label="Max"]').press('Enter');
  await menu();
  await page.getByRole('menuitem', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Go back to Hetu’s Slider' }).click();
  await page.getByRole('menuitem', { name: 'Go back', exact: true }).waitFor();
  await snap('own-3-back');
  await page.getByRole('menuitem', { name: 'Go back', exact: true }).click();
  await until('it is Hetu’s again', frames, (n) => n === 0);
  assert.equal(await s.locator('input[aria-label="Max"]').inputValue(), '20');
  await page.keyboard.press('ControlOrMeta+z');
  await until('undo brings yours back', frames, (n) => n === 1);
  await snap('own-4-undone');
  assert.deepEqual(errors, []);
});

test('a Wave made yours goes on while it is collapsed, and so does Hetu’s', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 40, y: 80, scale: 1 },
          panes: [
            { id: 'w', app: 'wave', x: 0, y: 0, w: 288, h: 216, value: 0.9, shape: 'saw', collapsed: true },
            { id: 'r', app: 'range', x: 480, y: 0, w: 336, h: 264 },
          ],
          cables: [{ from: 'w', out: 'level', to: 'r', in: 'level' }],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  const w = card(page, 'w'),
    goes = async (who) => {
      const seen = new Set();
      await until(
        `${who} goes on`,
        async () => seen.add(await card(page, 'r').locator('.card-figure').textContent()).size,
        (n) => n > 4,
      );
    };
  await goes('Hetu’s');
  await w.locator('.pane-bar').click({ button: 'right' });
  await page.getByText('Make it yours…').hover();
  await page.getByText('Make it yours and open its code').click();
  await until(
    'it is a custom card',
    () => w.locator('iframe').count(),
    (n) => n === 1,
  );
  assert.ok(await w.evaluate((x) => x.classList.contains('collapsed')));
  await goes('yours');
  assert.deepEqual(errors, []);
});
