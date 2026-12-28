// The menus to choose from in Hetu's windows (desk/shared/picks.css): room for the arrow, one width in a list, and a change under the mouse.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePieces } from '../test/pieces.js';
import { openDesk } from './open.js';

test('the menus of a list are alike, don’t touch its lines, and change under the mouse', async (t) => {
  const { page, base } = await openDesk(t, [['own', 'Mine', { panes: [] }]], {
    pieces: await makePieces().listen(t),
    viewport: { width: 1280, height: 860 },
  });
  await page.goto(`${base}/?settings=menu`);
  const win = page.locator('dialog.settings-win');
  await win.locator('.win-item', { hasText: 'Files' }).click();
  const menus = win.locator('.set-row > select');
  await menus.first().waitFor();
  const seen = await menus.evaluateAll((all) =>
    all.map((n) => {
      const r = n.getBoundingClientRect(),
        row = n.closest('.set-row').getBoundingClientRect(),
        c = getComputedStyle(n);
      return { w: r.width, h: r.height, over: r.top - row.top, own: c.appearance, room: parseFloat(c.paddingRight) };
    }),
  );
  assert.ok(seen.length > 2);
  assert.deepEqual([...new Set(seen.map((x) => `${x.w} ${x.h}`))], ['176 28']);
  for (const x of seen) assert.ok(x.over >= 4 && x.own === 'none' && x.room >= 24, JSON.stringify(x));
  const look = () =>
    menus.first().evaluate((n) => [getComputedStyle(n).backgroundColor, getComputedStyle(n).borderColor]);
  await page.mouse.move(5, 5);
  const before = await look();
  await menus.first().hover();
  const after = await look();
  assert.notEqual(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
});
