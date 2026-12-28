// A row of the Hetu menu that has a colour of its own keeps its words readable under the mouse (settings/profile.css, settings/modes.css). PICS=<folder> keeps pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openDesk } from './open.js';
import { until } from './use.js';

const { PICS } = process.env;
/** How far the words of a button stand out from what's behind them, as WCAG counts it: 4.5 is the least for text. */
const contrast = (button) =>
  button.evaluate((b) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const paint = (...colours) => {
      for (const x of colours) {
        c.fillStyle = x;
        c.fillRect(0, 0, 1, 1);
      }
      const [r, g, bl] = [...c.getImageData(0, 0, 1, 1).data].map((v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const under = getComputedStyle(b.closest('.menu')).backgroundColor,
      own = getComputedStyle(b),
      [low, high] = [paint(under, own.backgroundColor), paint(under, own.backgroundColor, own.color)].sort(
        (x, y) => x - y,
      );
    return (high + 0.05) / (low + 0.05);
  });

for (const scheme of ['light', 'dark'])
  test(`every row of the Hetu menu can be read under the mouse, ${scheme}`, async (t) => {
    const { page, errors } = await openDesk(t, [], { work: true, scale: PICS ? 2 : 1 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const menu = page.locator('.menu').filter({ has: page.locator('.profile-pick') }),
      picture = (name) => PICS && menu.screenshot({ path: path.join(PICS, `menu-${name}-${scheme}.png`) });
    const readable = async (button) => {
      const says = (await button.innerText()).trim();
      await button.hover();
      await until(
        `“${says}” can be read`,
        () => contrast(button),
        (n) => n >= 4.5,
      );
    };
    await page.locator('.mark').click();
    await page.locator('[data-mode="playing"]').click();
    if (!(await menu.isVisible())) await page.locator('.mark').click();
    for (const b of await menu.locator('button:enabled:visible, a:visible').all()) await readable(b);
    await readable(menu.locator('[data-mode="playing"][aria-checked="true"]'));
    await picture('mode');
    await menu.locator('[data-profile="work"]').click();
    await readable(menu.locator('.profile-go'));
    await picture('open-work');
    await menu.locator('.profile-go').click();
    await page.locator('.mark.in-work').click();
    await readable(menu.locator('[data-profile="work"][aria-checked="true"]'));
    await picture('in-work');
    await menu.locator('.profile-keep').click();
    await readable(menu.locator('.profile-go'));
    await picture('keep');
    assert.deepEqual(errors, []);
  });

test('the question before Work opens fits a phone, and Not now puts the menu back', async (t) => {
  const { page, errors } = await openDesk(t, [], {
    work: true,
    scale: PICS ? 2 : 1,
    viewport: { width: 390, height: 844 },
  });
  await page.locator('.mark').click();
  await page.locator('[data-profile="work"]').click();
  const ask = page.getByRole('group', { name: 'Open Work?' });
  await ask.waitFor();
  assert.ok(await ask.evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth));
  assert.equal(await page.evaluate(() => document.activeElement.innerText.trim()), 'Open Work');
  if (PICS) await page.screenshot({ path: path.join(PICS, 'menu-phone.png') });
  await ask.getByRole('menuitem', { name: 'Not now' }).click();
  assert.equal(await ask.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.profile), 'work');
  assert.deepEqual(errors, []);
});
