// How high the rows of a place are, for a mouse and for a finger (desk/shared/rows.css).
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

export const BOARDS = [
  ['one', 'One', { panes: [] }],
  ['two', 'Two', { panes: [] }],
];
/** Open a place with `show(page)` on a computer and on an iPad, and check each `rows` there: 28px for a mouse, 40 for a finger. Answers both pages. */
export async function evenRows(t, show, rows) {
  const desk = await openDesk(t, BOARDS, { ai: true });
  const context = await desk.browser.newContext({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    storageState: await desk.page.context().storageState(),
  });
  const ipad = await context.newPage();
  await ipad.goto(desk.base);
  for (const [page, high] of [
    [desk.page, 28],
    [ipad, 40],
  ]) {
    await show(page);
    const all = await page.locator(rows).evaluateAll((some) =>
      some
        .filter((b) => b.checkVisibility()) // offsetHeight, since what opens grows into place
        .map((b) => [b.textContent, b.offsetHeight]),
    );
    assert.ok(all.length > 3, `only ${all.length} rows`);
    assert.deepEqual(
      all.filter(([, h]) => h !== high),
      [],
      `not ${high}px`,
    );
  }
  assert.deepEqual(desk.errors, []);
  return { mouse: desk.page, ipad };
}
