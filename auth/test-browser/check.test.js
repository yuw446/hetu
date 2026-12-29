// How long one check counts (settings/passkeys.js, src/people/check.js), chosen in Settings in a real browser. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400); // it has come in
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('a risky step asks every time, until Settings says 10 minutes', async (t) => {
  const { page, errors } = await openDesk(t, [['first', 'First', { panes: [] }]], { passkey: true, scale: 2 });
  /** A step that asks, sent as the desk does, by its own request. */
  const risky = () =>
    page.evaluate(async () => {
      const { api } = await import(
        document.querySelector('script[src*="desk.js"]').src.replace('desk.js', 'shared/api.js')
      );
      const r = await api('/desk/api/sites/mode', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'list' }),
      });
      return r.status;
    });
  const ask = page.locator('dialog.sure'),
    yes = () => ask.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).click();
  const confirmed = async (words, name) => {
    const done = risky();
    await ask.getByText(words).waitFor();
    if (name) await shot(page, name);
    await yes();
    assert.equal(await done, 200);
    await ask.waitFor({ state: 'detached' });
  };
  await confirmed('This is asked every time.', 'every-time');
  await confirmed('This is asked every time.');

  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  const settings = page.locator('dialog.settings-win');
  await settings.getByRole('button', { name: 'Passkeys' }).click();
  const way = (name) => settings.getByRole('radio', { name, exact: true });
  await way('Every time').waitFor();
  assert.equal(await way('Every time').getAttribute('aria-checked'), 'true');
  await shot(page, 'settings');
  // Cancelled: it stays as it was.
  await way('10 min').click();
  await ask.waitFor();
  await shot(page, 'longer-asks');
  await ask.getByRole('button', { name: 'Close' }).click();
  await settings.getByText('Nothing was changed').first().waitFor();
  await ask.waitFor({ state: 'detached' }); // it fades first
  assert.equal(await way('Every time').getAttribute('aria-checked'), 'true');
  await way('10 min').click();
  await yes();
  await ask.waitFor({ state: 'detached' });
  await shot(page, 'settings-10');
  await settings.getByRole('button', { name: 'Close' }).first().click();

  await confirmed('Most risky steps won’t ask again for 10 minutes.', 'ten-minutes');
  assert.equal(await risky(), 200, 'and the next goes on by itself');
  assert.equal(await ask.count(), 0);
  const mark = page.locator('.unasked');
  await mark.waitFor();
  assert.match(await mark.getAttribute('aria-label'), /for 10 more minutes/);
  await shot(page, 'running');
  await page.reload();
  await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await settings.getByRole('button', { name: 'Passkeys' }).click();
  await way('Every time').waitFor();
  assert.equal(await way('10 min').getAttribute('aria-checked'), 'true', 'it’s kept');
  await settings.getByRole('button', { name: 'Close' }).first().click();
  await mark.click();
  await mark.waitFor({ state: 'hidden' });
  await confirmed('Most risky steps won’t ask again for 10 minutes.');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'phone-running');
  await page
    .getByRole('button', { name: /Hetu menu/ })
    .or(page.locator('.menu-button'))
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await settings.getByRole('button', { name: 'Passkeys' }).click();
  await way('Every time').waitFor();
  await shot(page, 'phone');
  await way('Every time').click();
  await page.waitForTimeout(300);
  assert.equal(await ask.count(), 0, 'less doesn’t ask');
  await mark.waitFor({ state: 'hidden' }).catch(() => assert.fail('the mark goes once the time is over'));
  assert.deepEqual(errors, []);
});
