// A change on one screen shows on their other one at once: Hetu tells each open page of a save (desk/boards/hearing.js). The look every 4 seconds is switched off here, so it can't be what brings it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, tab, until } from './use.js';

test('what changes on one screen is told to the other, both ways, and a slider shows while it moves', async (t) => {
  const { page, base, errors } = await openDesk(
    t,
    [
      [
        'b',
        'Board',
        {
          camera: { x: 80, y: 90, scale: 1 },
          panes: [{ id: 'speed0001', app: 'slider', name: 'Speed', value: 0.2, x: 0, y: 0, w: 264, h: 120 }],
        },
      ],
    ],
    { ai: true },
  );
  await page.context().addInitScript(() => {
    const real = window.setInterval;
    window.setInterval = (fn, ms, ...a) => (ms === 4000 ? 0 : real(fn, ms, ...a));
  });
  const other = await page.context().newPage();
  other.on('pageerror', (e) => errors.push(e.stack || String(e)));
  for (const p of [page, other]) {
    await p.goto(base);
    await tab(p, 'b').click();
    await card(p, 'speed0001').waitFor();
    await p.waitForTimeout(500); // the line to Hetu is open
  }
  const slider = (p) => card(p, 'speed0001').getByRole('slider'),
    value = (p) => slider(p).evaluate((x) => Number(x.value ?? x.getAttribute('aria-valuenow'))),
    left = async (p) => (await card(p, 'speed0001').boundingBox()).x;
  for (const [from, to] of [
    [page, other],
    [other, page],
  ]) {
    const was = await left(to),
      bar = await card(from, 'speed0001').locator('.pane-bar').boundingBox();
    await drag(from, { x: bar.x + 60, y: bar.y + 12 }, { x: bar.x + 180, y: bar.y + 12 });
    await until(
      'moved there too',
      () => left(to),
      (x) => x > was + 60,
    );
  }
  // Held and moved on: the other screen has it before it's let go.
  const r = await slider(page).boundingBox(),
    was = await value(other),
    y = r.y + r.height / 2;
  await page.mouse.move(r.x + r.width * 0.3, y);
  await page.mouse.down();
  let shown = was;
  for (let i = 0; i < 40 && shown === was; i++) {
    await page.mouse.move(r.x + r.width * (0.3 + i * 0.015), y);
    await page.waitForTimeout(60);
    shown = await value(other);
  }
  assert.notEqual(shown, was, 'it shows while the slider is still held');
  await page.mouse.up();
  const last = await value(page);
  await until(
    'the same in the end',
    () => value(other),
    (x) => Math.abs(x - last) < 0.02,
  );
  assert.deepEqual(errors, []);
});
