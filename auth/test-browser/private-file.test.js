// A private card and a board's file (boards/boardfile.js): out until it's ticked, and private again where the file is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const at = (id, name, x) => ({ id, app: 'ai', name, x, y: 0, w: 336, h: 264 });
const BOARD = [
  'first',
  'Letters',
  {
    panes: [at('one', 'Say hello', 0), at('two', 'Family letter', 456)],
    cables: [{ from: 'one', out: 'text', to: 'two', in: 'text' }],
  },
];

test('a private card goes in a board’s file only when it’s ticked, and is private where that’s installed', async (t) => {
  const { page, errors } = await openDesk(t, [BOARD], {
    scale: PICS ? 2 : 1,
    seed: (db, desk) => desk.locks.set(ME, ['two'], 'private'),
  });
  const pic = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  await tab(page, 'first').click();
  await card(page, 'two').waitFor();
  await page.waitForTimeout(500); // the board has come in
  await tab(page, 'first').click({ button: 'right' });
  for (const name of ['Share', 'Export…'])
    await page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).click();
  const window = page.locator('dialog.share[open]'),
    ticked = window.getByRole('checkbox', { name: /Put “Family letter”/ });
  const save = async () => {
    const coming = page.waitForEvent('download');
    await window.getByRole('button', { name: 'Download' }).click();
    return fs.readFileSync(await (await coming).path(), 'utf8');
  };
  await window.waitFor();
  assert.ok(!(await ticked.isChecked()));
  assert.match(await window.textContent(), /Left out unless you tick them in the list: Family letter\./);
  await pic('export');
  assert.ok(!(await save()).includes('Family letter'));
  await window.locator('.share-row', { hasText: 'Family letter' }).click();
  await ticked.check();
  assert.match(await window.textContent(), /Private here\. Whoever gets this file can read it, and so can their AIs\./);
  await pic('export-ticked');
  const file = await save();
  assert.ok(file.includes('Family letter'));
  await page.keyboard.press('Escape');

  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Install a board from a file…' }).click();
  await (await choosing).setFiles({ name: 'b.hetu.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  await window.waitFor();
  await window.locator('.share-row', { hasText: 'Family letter' }).click();
  assert.match(await window.textContent(), /Private: none of your AIs read it here/);
  await pic('install');
  await window.getByRole('button', { name: 'Add this board' }).click();
  const fresh = page.locator('.pane:not([data-id="one"]):not([data-id="two"])').filter({ hasText: 'Family letter' });
  await fresh.first().waitFor();
  await until(
    'its lock shows at once',
    () => fresh.first().locator('[data-act="lock"]').isVisible(),
    (is) => is,
  );
  await pic('installed');
  assert.deepEqual(errors, []);
});
