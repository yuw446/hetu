// The rows of the side bar (desk/boards/tabs.css).
import test from 'node:test';
import { evenRows } from './rows.js';

test('the boards down the side have even rows', async (t) => {
  await evenRows(t, (page) => page.locator('.tab-list .tab').first().waitFor(), '.bar :is(.tab, .bar-docs)');
});
