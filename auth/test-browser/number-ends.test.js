// A Slider's and a Range card's Min and Max, typed on a desk in a real browser (basics/slider.html, basics/range.html, cords/number-ends.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

test('Min and Max are typed, below zero too, kept, undone, and the desk says where a number stops', async (t) => {
  const { page, saved, errors } = await openDesk(t, [
    [
      'own',
      'Own',
      {
        camera: { x: 40, y: 80, scale: 1 },
        panes: [
          { id: 's', app: 'slider', value: 0.25, x: 0, y: 0, w: 288, h: 168 },
          { id: 'r', app: 'range', x: 0, y: 260, w: 336, h: 288 },
          { id: 'f', app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x: 480, y: 0, w: 336, h: 288 },
        ],
        cables: [],
      },
    ],
  ]);
  await tab(page, 'own').click();
  const pane = async (id) => (await saved('own')).layout.panes.find((p) => p.id === id),
    field = (id, name) => card(page, id).locator(`input[type="text"][aria-label="${name}"]`),
    type = async (id, name, text) => {
      await field(id, name).fill(text);
      await field(id, name).press('Enter');
    };
  await card(page, 's').waitFor();
  await type('s', 'Min', '-12');
  await type('s', 'Max', '12');
  await until(
    'the ends are kept',
    () => pane('s'),
    (p) => p.low === -12 && p.high === 12 && p.value === 0.25,
  );
  assert.equal(await field('s', 'Min').inputValue(), '−12');
  const track = card(page, 's').locator('input[type="range"]');
  assert.deepEqual(await track.evaluate((x) => [Number(x.min), Number(x.max)]), [-12, 12]);
  await track.focus();
  await page.keyboard.press('Home');
  await until(
    'it goes below zero',
    () => pane('s'),
    (p) => p.value === -12,
  );

  // Into a Range card: fitted to its own two. Into a filter: it stops at 0 and 1, and the desk says so.
  const socket = (id, name) => card(page, id).locator(`.port[data-port="${name}"]`).first(),
    out = card(page, 's').locator('.port[data-side="out"]').first();
  await drag(page, await middle(out), await middle(socket('r', 'level')));
  await type('r', 'Max', '100');
  await type('r', 'Min', '20');
  await until(
    'the lowest comes out',
    () => card(page, 'r').locator('.card-figure').textContent(),
    (x) => x === '20',
  );
  await drag(page, await middle(out), await middle(socket('f', 'amount')));
  await page.locator('.offline-note').filter({ hasText: 'This gives −12 to 12, and Hue takes 0 to 1' }).waitFor();
  await until(
    'it’s in all the same',
    async () => (await saved('own')).layout.cables,
    (x) => x.length === 2,
  );

  await page.reload();
  await card(page, 's').waitFor();
  await until(
    'they’re there after a reload',
    () => field('s', 'Min').inputValue(),
    (x) => x === '−12',
  );
  await type('s', 'Max', '20');
  await until(
    'a new Max is kept',
    () => pane('s'),
    (p) => p.high === 20,
  );
  await page.mouse.click(1000, 800);
  await page.keyboard.press('Control+z');
  await until(
    'undo brings the old one back',
    () => pane('s'),
    (p) => p.high === 12,
  );
  await until(
    'and the card shows it',
    () => field('s', 'Max').inputValue(),
    (x) => x === '12',
  );
  assert.deepEqual(errors, []);
});
