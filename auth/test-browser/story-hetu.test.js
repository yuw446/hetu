// The Story of a card made yours, with what Hetu's own version gained since (agents/story-hetu.js), in a real browser. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('a card made yours says what Hetu’s gained since', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        { camera: { x: 40, y: 80, scale: 1 }, panes: [{ id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168 }] },
      ],
    ],
    { ai: true, viewport: { width: 1100, height: 760 } },
  );
  await tab(page, 'own').click();
  const s = card(page, 's');
  const menu = () => s.locator('.pane-bar').click({ button: 'right' });
  await s.locator('input[type="range"]').waitFor();
  await menu();
  await page.getByText('Make it yours…').hover();
  await page.getByText('Make it yours and open its code').click();
  await until(
    'it is a custom card',
    () => s.locator('iframe').count(),
    (n) => n === 1,
  );
  await page.keyboard.press('Escape');
  // The board glides to make room for the code. A press before it stands would land beside the card.
  await page.locator('.editor.pane').waitFor();
  let was = null;
  await until(
    'the card stands still',
    async () => {
      const now = JSON.stringify(await s.boundingBox()),
        still = now === was;
      was = now;
      await page.waitForTimeout(300);
      return still && now === JSON.stringify(await s.boundingBox());
    },
    Boolean,
  );
  const open = async () => {
    await menu();
    const item = page.getByRole('menuitem', { name: 'Card version history…' });
    const code = page.getByRole('menuitem', { name: 'Code', exact: true });
    await item.or(code).first().waitFor();
    if (!(await item.isVisible())) await code.hover();
    await item.click();
    const win = page.locator('dialog.of-story');
    await win.locator('.s-hetu').waitFor();
    return win;
  };
  let win = await open();
  await win.locator('.s-hetu').getByText('Nothing new since yours').waitFor(); // none of the lines from before count
  await win.locator('.s-hetu').click();
  await win.getByText('is as it was when you made this one yours').waitFor();
  assert.equal(await win.getByRole('button', { name: 'Compare with yours' }).count(), 0, 'nothing to compare');
  await shot(page, 'yours-nothing');
  await win.getByRole('button', { name: 'Close' }).click();
  await win.waitFor({ state: 'detached' });

  await page.route('**/desk/api/made/*/story', async (r) => {
    const got = await r.fetch(),
      body = await got.json(),
      url = 'https://github.com/x/y/pull/9',
      at = Date.now();
    body.hetu.moved = true;
    body.hetu.line = [
      { at, kind: 'look', text: 'The number is larger.', pr: 9, url },
      { at, kind: 'new', text: 'Goes in steps you choose.', asked: 'can it go in steps?', pr: 8, url },
    ];
    await r.fulfill({ json: body });
  });
  win = await open();
  await win.locator('.s-hetu').getByText('2 changes since yours').waitFor();
  await shot(page, 'yours-list');
  await win.locator('.s-hetu').click();
  assert.equal(await win.locator('.s-since .h-row').count(), 2);
  await shot(page, 'yours-open');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'yours-dark');
  await win.locator('.s-item').first().click();
  assert.equal(await win.locator('.s-since').count(), 0, 'a version is shown in its place');
  await page.setViewportSize({ width: 390, height: 760 });
  await win.locator('.v-back').click();
  await shot(page, 'yours-phone-list');
  await win.locator('.s-hetu').click();
  await shot(page, 'yours-phone');
  await win.locator('.v-back').click();
  await win.locator('.s-hetu').waitFor();
  assert.deepEqual(errors, []);
});
