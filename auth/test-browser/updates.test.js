// "Update all" (desk/custom/updating.js, updates.js): several cards' new versions taken with one press, and undone with one. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const code = (word) => `<main style="font:600 28px system-ui;padding:20px">${word}</main>`;

test('several new versions are taken with one press, and undone with one', async (t) => {
  const boards = [
      ['first', 'First', { panes: [slider('one', 0, 0)] }],
      ['other', 'Other', { panes: [slider('two', 0, 0)] }],
      ['empty', 'Nothing waits', { panes: [slider('three', 0, 0)] }],
    ],
    { page, errors, agent } = await openDesk(t, boards, { ai: true });
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  await tab(page, 'first').click();
  const make = async (name, board, x, y = 0, more = {}) =>
      (
        await agent('artifact_make', {
          about: name,
          name,
          code: code(`${name} one`),
          board,
          x,
          y,
          w: 300,
          h: 220,
          ...more,
        })
      ).artifact,
    dial = await make('Dial', 'First', 340),
    lamp = await make('Lamp', 'First', 680),
    clock = await make('Clock', 'Other', 340),
    tide = await make('Tide table for the harbour and the two beaches', 'First', 1020),
    version = async (id) => (await agent('artifact_get', { artifact: id })).version;
  await page.evaluate(async () => {
    const { api } = await import(
      document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
    );
    await api('/desk/api/ais/boards', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) }); // prettier-ignore
  });
  const next = async (artifact, word, more = {}) => {
    const r = await agent('artifact_update', { artifact, from_version: 1, code: code(word), ...more });
    assert.equal(r.suggested, true, JSON.stringify(r));
  };
  const bar = page.locator('.news-bar').filter({ hasText: 'have an update' });
  await next(dial, 'Dial two');
  await page.getByText('Claude has a new version of this card.').first().waitFor();
  assert.equal(await bar.isVisible(), false, 'one alone is updated on its card');
  await next(lamp, 'Lamp two');
  await next(clock, 'Clock two');
  await next(tide, 'Tide two', {
    hosts: ['api.example.com'],
    reasons: { 'api.example.com': 'Gets the tides' },
    note: { kind: 'new', what: 'Real tides.' },
  });
  await bar.getByText('4 cards have an update').waitFor();
  await shot('bar');
  await tab(page, 'empty').click();
  await bar.waitFor({ state: 'hidden' });
  await tab(page, 'first').click();
  await bar.waitFor();

  await bar.getByRole('button', { name: 'Update all…' }).click();
  const win = page.locator('dialog.waiting'),
    box = (name) => win.locator('.updates-list li').filter({ hasText: name }).getByRole('checkbox');
  await win.waitFor();
  assert.equal(await box('Dial').isChecked(), true);
  assert.equal(await box('Tide').isChecked(), false, 'a new site is looked at first');
  await win.getByText('On “Other”').waitFor();
  await shot('window');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('window-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 780 });
  await shot('window-phone');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await shot('bar-phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  await bar.getByRole('button', { name: 'Update all…' }).click();
  // "All" is the plain ones: a card with a reason beside it has a tick of its own.
  const all = win.getByRole('checkbox', { name: 'All ready' });
  assert.equal(await all.isChecked(), true);
  await all.click();
  await win.getByRole('button', { name: 'Update', exact: true }).waitFor();
  await all.click();
  await win.getByRole('button', { name: 'Update 3 cards' }).waitFor();
  assert.equal(await box('Tide').isChecked(), false);
  await box('Tide').click();
  await win.getByRole('button', { name: 'Update 4 cards' }).waitFor();
  await box('Tide').click();
  await box('Lamp').click();

  await page.waitForTimeout(700); // the window takes no press just after it opened (shared/late.js)
  await win.getByRole('button', { name: 'Update 2 cards' }).click();
  const toast = page.locator('.toast');
  await toast.getByText('2 cards updated').waitFor();
  await shot('done');
  await win.getByRole('button', { name: 'Close', exact: true }).click(); // it stays while others wait
  assert.deepEqual([await version(dial), await version(lamp), await version(clock), await version(tide)], [2, 1, 2, 1]);
  await toast.getByRole('button', { name: /^Undo/ }).click();
  await toast.getByText('2 cards back as before').waitFor();
  assert.match((await agent('artifact_get', { artifact: dial })).code, /Dial one/);
  assert.match((await agent('artifact_get', { artifact: clock })).code, /Clock one/);
  await toast.getByRole('button', { name: 'Close this notice' }).click();

  // From a card's own strip, and what the server refuses stays on the list with why.
  await page.getByRole('button', { name: 'Update all 2…' }).first().click();
  await win.waitFor();
  await page.route('**/desk/api/made/*/offer', (r) =>
    r.fulfill({ status: 409, json: { error: 'Claude changed it again. Look at it once more.' } }),
  );
  await page.waitForTimeout(700); // a press just after it opened doesn't count
  await win.getByRole('button', { name: 'Update 1 card' }).click();
  await win.getByText('Not updated. Claude changed it again.').waitFor();
  await shot('refused');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.unroute('**/desk/api/made/*/offer');

  // "Not now" keeps the bar away until there's another one.
  await bar.getByRole('button', { name: 'Not now' }).click();
  await bar.waitFor({ state: 'hidden' });
  await tab(page, 'other').click();
  await tab(page, 'first').click();
  await page.waitForTimeout(600);
  assert.equal(await bar.isVisible(), false);
  assert.equal(
    (await agent('artifact_update', { artifact: dial, from_version: 3, code: code('Dial four') })).suggested,
    true,
  );
  await until('it’s back', () => bar.isVisible(), (x) => x); // prettier-ignore
  assert.deepEqual(
    errors.filter((e) => !/409/.test(e)),
    [],
  );
});
