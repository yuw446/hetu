// The rows of right-click menus and the gear's (desk/shared/menu.css).
import test from 'node:test';
import { evenRows } from './rows.js';

test('a menu has even rows', async (t) => {
  const show = async (page) => {
    await page.locator('[aria-label="Board settings"]').first().click();
    await page.locator('.ctx .ctx-item').first().waitFor();
  };
  await evenRows(t, show, '.ctx .ctx-item');
});
