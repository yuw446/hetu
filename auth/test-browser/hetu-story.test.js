// The story of Hetu's own kinds of card (cards/hetu-story.js) in a real browser: from a card's menu, in days, with what's coming above. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const board = (app) => [
  ['first', 'First', { panes: [{ id: 'one', app, x: 0, y: 0, w: 300, h: 200 }], camera: { x: 60, y: 90, scale: 1 } }],
];
async function open(page) {
  await card(page, 'one').locator('.pane-bar .title').first().click({ button: 'right' });
  const item = page.getByRole('menuitem', { name: 'Card version history…' });
  if (!(await item.isVisible())) await page.getByRole('menuitem', { name: 'More', exact: true }).click();
  await item.click();
  const win = page.locator('dialog.hetu-story');
  await win.locator('.h-days .h-row').first().waitFor();
  return win;
}

test('a built-in card tells what changed on it, and what’s coming', async (t) => {
  const { page, errors } = await openDesk(t, board('ai'), { viewport: { width: 1100, height: 760 } });
  await tab(page, 'first').click();
  let win = await open(page);
  await win.getByText('Add a GitHub token in Settings').waitFor();
  assert.ok((await win.locator('.h-day').count()) > 1);
  assert.ok(await win.getByText('You asked').count());
  assert.match(
    await win.locator('.h-days .h-link').first().getAttribute('href'),
    /^https:\/\/github\.com\/.*\/pull\/\d+$/,
  );
  await shot(page, 'no-key');
  await page.keyboard.press('Escape');
  await win.waitFor({ state: 'detached' });

  await page.route('**/desk/api/hetu-story/ai/coming', (r) =>
    r.fulfill({
      json: {
        ok: true,
        coming: [
          {
            kind: 'new',
            text: 'Says what each AI gets of what’s plugged in.',
            pr: 814,
            url: 'https://github.com/x/y/pull/814',
            asked: '<b>can it?</b>',
          },
          {
            kind: 'fix',
            text: 'A long answer no longer pushes the prompt away.',
            pr: 813,
            url: 'https://github.com/x/y/pull/813',
          },
        ],
      },
    }),
  );
  win = await open(page);
  await win.getByText('<b>can it?</b>').waitFor(); // words from outside are only text
  assert.equal(await win.locator('.h-next .h-row').count(), 2);
  assert.deepEqual(await win.locator('.h-next .h-kind').allTextContents(), ['Added', 'Fixed']);
  await shot(page, 'coming');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'dark');
  await page.setViewportSize({ width: 390, height: 760 });
  await shot(page, 'phone-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await shot(page, 'phone');
  assert.ok(
    await win.evaluate((d) => d.querySelector('.h-body').scrollWidth <= d.querySelector('.h-body').clientWidth),
  );
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});
