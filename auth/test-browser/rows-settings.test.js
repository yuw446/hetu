// The rows of Settings (desk/settings/window.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evenRows } from './rows.js';

test('Settings has even rows, and nothing shows under the one that stays at the bottom', async (t) => {
  const show = async (page) => {
    await page.locator('.mark').first().click();
    await page.locator('.menu').getByText('Settings…').click();
    await page.locator('dialog[open] .win-list').waitFor();
  };
  const { ipad } = await evenRows(t, show, 'dialog[open] .win-item');
  // With a finger the list is longer than the window.
  const under = await ipad.locator('dialog[open] .win-list').evaluate((list) => {
    const last = list.querySelector('.win-last'),
      box = list.getBoundingClientRect(),
      foot = last.getBoundingClientRect();
    return {
      longer: list.scrollHeight > list.clientHeight,
      gap: box.bottom - foot.bottom,
      shade: getComputedStyle(last).boxShadow,
    };
  });
  assert.ok(under.longer);
  assert.ok(under.gap <= 8.5, `${under.gap}px under it`);
  assert.notEqual(under.shade, 'none', 'the strip under it is covered');
});
