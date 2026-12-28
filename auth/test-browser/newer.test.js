// New versions of cards that go in at once (custom/newer.js, src/agents/new-versions.js): the switch in Settings, and the notice with Revert, in a real browser.
// SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const code = (word) => `<main style="font:600 28px system-ui;padding:20px">${word}</main>`;
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('with the switch on, new versions go in by themselves, and one notice reverts them', async (t) => {
  const boards = [
      ['first', 'First', { panes: [slider('one', 0, 0)] }],
      ['other', 'Other', { panes: [slider('two', 0, 0)] }],
    ],
    { page, errors, agent } = await openDesk(t, boards, { ai: true, passkey: true });
  await tab(page, 'first').click();
  const make = async (name, board) =>
      (await agent('artifact_make', { about: name, name, code: code(`${name} one`), board, x: 340, y: 0 })).artifact,
    dial = await make('Dial', 'First'),
    lamp = await make('Lamp', 'First'),
    clock = await make('Clock', 'Other'),
    others = [];
  for (const name of ['Weather report for the week', 'Tide', 'Metronome'])
    others.push([await make(name, 'Other'), name]);
  // AIs have to ask, so that each change waits.
  const gated = await page.evaluate(async () => {
    const { api } = await import(
      document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
    );
    const r = await api('/desk/api/ais/boards', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: true }),
    });
    return r.status;
  });
  assert.equal(gated, 200);
  const next = (artifact, from_version, word) => agent('artifact_update', { artifact, from_version, code: code(word) });
  assert.equal((await next(dial, 1, 'Dial waits')).suggested, true, 'it’s off until it’s turned on');

  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  const settings = page.locator('dialog.settings-win'),
    way = settings.getByRole('switch', { name: 'Use new card versions at once' });
  await way.scrollIntoViewIfNeeded();
  assert.equal(await way.getAttribute('aria-checked'), 'false');
  await way.click();
  await page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await until(
    'it’s on',
    () => way.getAttribute('aria-checked'),
    (x) => x === 'true',
  );
  await shot(page, 'setting');
  await settings.getByRole('button', { name: 'Close' }).first().click();

  const toast = page.locator('.toast');
  assert.equal((await next(dial, 1, 'Dial two')).version, 2);
  await toast.getByRole('button', { name: 'Dial', exact: true }).waitFor();
  await shot(page, 'one');
  assert.equal((await next(dial, 2, 'Dial three')).version, 3);
  assert.equal((await next(lamp, 1, 'Lamp two')).version, 2);
  assert.equal((await next(clock, 1, 'Clock two')).version, 2);
  await toast.getByRole('button', { name: 'Clock', exact: true }).waitFor();
  await until(
    'one notice, a row a card',
    () => toast.getByRole('button', { name: /^Revert/ }).count(),
    (n) => n === 3,
  );
  assert.equal(await toast.count(), 1);
  await toast.getByText('On “Other”').waitFor();
  await shot(page, 'three');
  await toast.getByRole('button', { name: 'Revert “Dial” to version 1' }).click();
  await toast.getByText('Back to version 1').waitFor();
  assert.equal(await toast.getByRole('button', { name: /^Revert/ }).count(), 2, 'the others stay');
  await shot(page, 'reverted');
  for (const [id, name] of others) assert.equal((await next(id, 1, name)).version, 2);
  await toast.getByRole('button', { name: '3 more' }).waitFor();
  await toast.getByRole('button', { name: 'Metronome', exact: true }).waitFor();
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'folded-dark');
  await toast.getByRole('button', { name: '3 more' }).click();
  await toast.getByText('Back to version 1').waitFor();
  await shot(page, 'all-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await toast.getByRole('button', { name: 'Metronome', exact: true }).click();
  await until(
    'its name goes to the card',
    () => page.locator('.tabs [aria-current="page"]').first().getAttribute('data-board'),
    (x) => x === 'other',
  );
  await toast.getByRole('button', { name: 'Close this notice' }).click();
  await toast.waitFor({ state: 'detached' });
  assert.match((await agent('artifact_get', { artifact: dial })).code, /Dial one/);
  await page.reload();
  await page.locator('.pane').first().waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await toast.count(), 0, 'what was told isn’t told again');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal((await next(lamp, 2, 'Lamp three')).version, 3);
  await toast.getByRole('button', { name: /^Revert/ }).waitFor();
  await shot(page, 'phone');
  assert.deepEqual(errors, []);
});
