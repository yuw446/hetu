// The Hetu menu's rows: close together for a mouse, tall enough for a finger, each on one line (desk/boards/carry.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

test('the Hetu menu is dense for a mouse and roomy for a finger', async (t) => {
  const desk = await openDesk(t, [['one', 'One', { panes: [] }]], { ai: true });
  const rows = async (page) => {
    await page.locator('.mark').first().click();
    return page
      .locator('.menu :is(button, a)')
      .evaluateAll((all) =>
        all.map((b) => ({ name: b.textContent, high: b.offsetHeight, text: b.lastElementChild.offsetHeight })),
      );
  };
  const mouse = await rows(desk.page);
  const context = await desk.browser.newContext({
    viewport: { width: 375, height: 740 },
    hasTouch: true,
    isMobile: true,
    storageState: await desk.page.context().storageState(),
  });
  const phone = await context.newPage();
  await phone.goto(desk.base);
  const finger = await rows(phone);
  assert.ok(mouse.length > 8 && finger.length > 8);
  for (const r of mouse) assert.ok(r.high <= 28, `${r.name}: ${r.high}px`);
  for (const r of finger) assert.ok(r.high >= 40, `${r.name}: ${r.high}px`);
  for (const r of [...mouse, ...finger]) assert.ok(r.text < 28, `${r.name} takes two lines`);
  assert.deepEqual(desk.errors, []);
});
