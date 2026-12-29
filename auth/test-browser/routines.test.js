// The Routines window (agents/routines.js) on a desk in a real browser: one is written and turned on, a pretend computer runs it, and its changes are ticked, applied and undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANGES, shot, withComputer } from './routine-desk.js';
import { until } from './use.js';

test('a routine is written, turned on and run, and its changes are applied and undone', async (t) => {
  const { page, errors, saved, next, say, use } = await withComputer(t);
  const row = page.locator('.bar .bar-routines');
  await row.click();
  const win = page.locator('dialog.win[open]').first(),
    press = (name) => win.getByRole('button', { name, exact: true }).click();
  await win.getByRole('button', { name: 'New routine' }).click();
  await win.getByRole('heading', { name: 'New routine' }).waitFor();
  await shot(page, 'new');
  await win
    .getByLabel('What it does')
    .fill('Put new boards in the group they fit, and give each an icon and a clear name.');
  await win.getByLabel('Name', { exact: true }).fill('Tidy the tabs');
  await press('Turn on');
  const check = page.locator('dialog[open]').filter({ hasText: 'by itself' }).last();
  await check.waitFor();
  await shot(page, 'check');
  await check
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await win.getByText(/^Next: /).waitFor();
  await shot(page, 'on');
  await press('Run now');
  const job = await next();
  await say(job, { took: true });
  await until(
    'it runs',
    () => win.innerText(),
    (x) => /Running now/.test(x),
  );
  await shot(page, 'running');
  const got = await use(job, 'card_suggest', { changes: CHANGES });
  assert.ok(!got.result.isError, JSON.stringify(got));
  await say(job, { done: true, text: 'Done.' });
  const waits = page.locator('.bar .bar-waits'),
    number = async () => (await waits.locator('.waits').allInnerTexts()).join('');
  await until('it’s counted with all that waits', number, (n) => n === '1');
  await shot(page, 'suggested');
  await press('See 4 changes');
  await win.getByText('“Tidy the tabs” suggested 4 changes to your tabs').waitFor();
  await shot(page, 'waits');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await shot(page, 'waits-ipad-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const tick = win.getByRole('checkbox', { name: /Tests kept on cards/ });
  await tick.uncheck();
  await win.getByRole('button', { name: 'Apply 3', exact: true }).waitFor();
  await shot(page, 'unticked');
  await page.waitForTimeout(650); // a press right after a change in what's read doesn't count
  await press('Apply 3');
  await page.locator('.toast', { hasText: '3 changes applied' }).waitFor();
  const tabs = () => page.locator('.bar .tabs').innerText(); // groups are folded, so what's in them is asked of the server
  await until(
    'the tabs have it',
    tabs,
    (x) => /Light bar/.test(x) && /Tests for cards/.test(x) && !/Side projects/.test(x),
  );
  assert.deepEqual([(await saved('b52')).name, (await saved('tests')).name], ['Epic: scene list', 'Tests for cards']);
  assert.deepEqual([await number(), await page.locator('dialog[open]').count()], ['', 0], 'it was the last one');
  await shot(page, 'applied');
  await page.locator('.toast').getByRole('button', { name: /^Undo/ }).click();
  await until('and had before', tabs, (x) => /Board 52/.test(x) && /Side projects/.test(x) && !/Light bar/.test(x));
  assert.equal((await saved('b52')).name, 'Board 52');
  await page.locator('.toast', { hasText: 'Your tabs are as they were before' }).waitFor();
  await row.click();
  await press('3 changes applied, then undone');
  await win.getByRole('heading', { name: '4 changes, undone' }).waitFor();
  await shot(page, 'earlier');
  await press('Words and time');
  await shot(page, 'undone');
  await press('Turn off');
  await win.getByRole('button', { name: 'Turn on', exact: true }).waitFor();
  await win.getByRole('button', { name: 'Delete this routine' }).click();
  await shot(page, 'delete');
  await press('Delete');
  await win.getByRole('heading', { name: 'New routine' }).waitFor();
  assert.deepEqual(errors, []);
});

test('on a phone the row is in the list of boards, and the changes fit', async (t) => {
  const { page, errors, next, say, use } = await withComputer(t, { viewport: { width: 390, height: 844 } });
  const open = async () => {
    await page.locator('.tab-now').click();
    await page
      .locator('.tab-list')
      .getByRole('button', { name: /^Routines/ })
      .click();
  };
  await page.locator('.tab-now').click();
  await shot(page, 'phone-boards');
  await page
    .locator('.tab-list')
    .getByRole('button', { name: /^Routines/ })
    .click();
  const win = page.locator('dialog.win[open]').first();
  await win.getByRole('button', { name: 'All routines' }).click();
  await win.getByRole('button', { name: 'New routine' }).click();
  await win.getByLabel('What it does').fill('Put new boards in the group they fit. \n');
  await win.getByRole('button', { name: 'Turn on', exact: true }).click();
  await page
    .locator('dialog[open]')
    .last()
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .first()
    .click();
  await win.getByText(/^Next: /).waitFor();
  await shot(page, 'phone-on');
  await win.getByRole('button', { name: 'Run now', exact: true }).click();
  const job = await next();
  await say(job, { took: true });
  await use(job, 'card_suggest', { changes: CHANGES });
  await say(job, { done: true, text: 'Done.' });
  await win.getByRole('button', { name: 'See 4 changes' }).click({ timeout: 15_000 });
  await win.getByRole('button', { name: 'Apply 4', exact: true }).waitFor();
  await shot(page, 'phone-waits');
  const wide = await win.evaluate((d) =>
    [...d.querySelectorAll('*')].some((x) => x.getBoundingClientRect().right > innerWidth + 1),
  );
  assert.equal(wide, false, 'nothing is wider than the phone');
  await win.getByRole('button', { name: 'Back to the list' }).click();
  await shot(page, 'phone-list');
  await win.getByRole('button', { name: 'Close' }).first().click();
  await page.locator('.tab-now').click();
  await shot(page, 'phone-boards-waits');
  await page.keyboard.press('Escape');
  await open();
  await win.getByRole('button', { name: /4 changes to look at/ }).click(); // the list first, with the security check in it
  await win.getByRole('button', { name: 'See 4 changes' }).waitFor();
  assert.deepEqual(errors, []);
});
