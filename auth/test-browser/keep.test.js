// "Keep this browser in Work" in a real browser: what's asked, what's cleared, and the hour in Personal. With PICS=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const mark = (page, which) => page.locator(which === 'work' ? '.mark.in-work' : '.mark:not(.in-work)');
async function here(page, which) {
  await mark(page, which).waitFor();
  await page.locator('.tab').first().waitFor();
}
/** All this browser keeps for the desk, as text. */
const keeps = (page) => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));

test('a browser kept in Work has nothing of Personal in it, and a passkey opens it for an hour', async (t) => {
  const { page, errors } = await openDesk(t, [['diary', 'My heron diary', { panes: [] }]], {
      work: true,
      passkey: true,
      scale: 2,
    }),
    second = await page.context().newPage(),
    missing = [],
    shot = async (name) => {
      if (!process.env.PICS) return;
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.PICS}/${name}.png` });
      const was = page.viewportSize();
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.PICS}/${name}-phone.png` });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize(was);
      await page.waitForTimeout(300);
    },
    keep = page.getByRole('menuitemcheckbox', { name: 'Keep this browser in Work' }),
    menu = async () => {
      if (!(await page.locator('.profile-pick').isVisible())) await page.locator('.mark').click();
    },
    yes = () =>
      page
        .locator('dialog.sure')
        .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
        .click();
  await second.goto(page.url());
  await tab(second, 'diary').waitFor();
  await page.bringToFront();
  await tab(page, 'diary').waitFor();
  await menu();
  assert.equal(await keep.count(), 0, 'not before Work was opened');
  await page.locator('[data-profile="work"]').click();
  await page.locator('.profile-go').click();
  await here(page, 'work');
  await menu();
  await page.locator('[data-profile="personal"]').click();
  await here(page, 'personal');
  await here(second, 'personal');
  assert.match(await keeps(page), /heron/);
  page.on('response', (r) => r.status() === 404 && missing.push(new URL(r.url()).pathname));
  await menu();
  assert.equal(await keep.getAttribute('aria-checked'), 'false');
  await shot('keep-off');
  await keep.click();
  await shot('keep-asks');
  await page.locator('.profile-go').click();
  for (const p of [page, second]) {
    await here(p, 'work');
    await until(
      'nothing of Personal is kept',
      () => keeps(p).catch(() => 'heron'),
      (x) => !/heron|fran@example\.com:?"?:/.test(x) && x.includes('hetu-kept'),
    );
  }
  assert.ok(await page.locator('.safe, [aria-label="Safe mode is on"]').first().isVisible());
  await page.waitForTimeout(500);
  await menu();
  assert.equal(await keep.getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('menuitem', { name: /Your apps, people/ }).count(), 0);
  await shot('kept');
  // Cancelled, it stays. Then an hour.
  await page.locator('[data-profile="personal"]').click();
  await page.locator('dialog.sure').waitFor();
  await shot('visit-asks');
  await page.locator('dialog.sure').getByRole('button', { name: 'Close' }).click();
  await page.locator('dialog.sure').waitFor({ state: 'detached' });
  await here(page, 'work');
  await menu();
  await page.locator('[data-profile="personal"]').click();
  await yes();
  await here(page, 'personal');
  await tab(page, 'diary').waitFor();
  await menu();
  await page.getByText(/Personal is open here until/).waitFor();
  await shot('visit');
  await page.keyboard.press('Escape');
  await tab(page, 'diary').click();
  await until(
    'this device has a copy of Personal again',
    () => keeps(page),
    (x) => x.includes('heron'),
  );
  // The hour is over on a computer that slept through it.
  await page.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 61 * 60_000;
    dispatchEvent(new Event('focus'));
  });
  for (const p of [page, second]) {
    await here(p, 'work');
    await until(
      'cleared again',
      () => keeps(p).catch(() => 'heron'),
      (x) => !x.includes('heron'),
    );
  }
  // No longer kept: with the passkey, and Work stays open.
  await menu();
  await keep.click();
  await yes();
  await until(
    'it’s off',
    async () => {
      // The page loads again meanwhile, and that shuts the menu: then look once more.
      await menu();
      return keep.getAttribute('aria-checked', { timeout: 1000 }).catch(() => null);
    },
    (x) => x === 'false',
  );
  await page.locator('[data-profile="personal"]').click();
  await here(page, 'personal');
  await tab(page, 'diary').waitFor();
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});

test('without a passkey it says what’s needed, and changes nothing', async (t) => {
  const { page } = await openDesk(t, [['diary', 'My diary', { panes: [] }]], { work: true }),
    go = async (which) => {
      await page.locator('.mark').click();
      await page.locator(`[data-profile="${which}"]`).click();
    };
  await tab(page, 'diary').waitFor();
  await go('work');
  await page.locator('.profile-go').click();
  await here(page, 'work');
  await go('personal');
  await here(page, 'personal');
  await page.locator('.mark').click();
  await page.getByRole('menuitemcheckbox', { name: 'Keep this browser in Work' }).click();
  await page.locator('.profile-go').click();
  await page.getByText(/Add a passkey first/).waitFor();
  await tab(page, 'diary').waitFor();
});
