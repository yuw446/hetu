// What someone new finds on their desk, beside Welcome and an empty board: the boards that come with Hetu, as tabs they can close (src/boards/ours.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

test('someone new has Neotype Lab as a tab; it shows whole and running, and closes until they want it back', async (t) => {
  const { page, errors } = await openDesk(t, []),
    neo = page.locator('.tab[data-board]', { hasText: 'Neotype Lab' });
  await neo.waitFor();
  assert.equal(await page.locator('.tab[aria-current="page"]').innerText(), 'Welcome');
  const id = await neo.getAttribute('data-board');
  await tab(page, id).click();
  // Every card is in view, though the board was saved closer by.
  const camera = page.locator('.pane', { hasText: 'Camera' }).last();
  await until(
    'the last card in view',
    () => camera.boundingBox(),
    (b) => b && b.x > 0 && b.x + b.width <= 1440 && b.y + b.height <= 900,
  );
  // The words reach the last card, with nothing to press first.
  await until(
    'the camera has a picture',
    async () => {
      for (const f of page.frames())
        if ((await f.locator('#preset').count()) && (await f.locator('#view').isVisible())) return true;
      return false;
    },
    Boolean,
    60_000, // eighteen cards that draw, on a computer without a graphics card
  );
  await neo.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close board' }).click();
  await page.getByText('is closed, not deleted').waitFor();
  await page.reload();
  await page.locator('.tab[data-board]', { hasText: 'Welcome' }).waitFor();
  assert.equal(await neo.count(), 0);
  assert.deepEqual(errors, []);
});

test('someone new has Light bar as a tab too; a press on play sends light along the bars', async (t) => {
  const { page, errors } = await openDesk(t, []),
    light = page.locator('.tab[data-board]', { hasText: 'Light bar' });
  await light.waitFor();
  await light.click();
  const inside = (name) => page.locator('.pane', { hasText: name }).first().locator('iframe').contentFrame();
  const share = () => inside('Light bar simulator').locator('#peak').innerText();
  const rest = Number.parseInt(
    await until(
      'the bars at rest',
      () => share().catch(() => ''),
      (x) => /\d/.test(x),
      15000,
    ),
    10,
  );
  await inside('Start here').getByRole('button', { name: 'Play a touch' }).click();
  await until('the bars lit', share, (x) => Number.parseInt(x, 10) > rest);
  assert.deepEqual(errors, []);
});

test('signed out, the same two are tabs; they play, and close until they’re wanted back', async (t) => {
  const { page, base, errors } = await openDesk(t, []);
  await page.context().clearCookies();
  await page.goto(base);
  const neo = page.locator('.tab[data-board]', { hasText: 'Neotype Lab' }),
    words = () =>
      page.locator('.pane', { hasText: 'Words' }).first().locator('iframe').contentFrame().locator('textarea');
  await neo.waitFor();
  await page.locator('.tab[data-board]', { hasText: 'Light bar' }).waitFor();
  assert.ok(await page.locator('.hero').isVisible(), 'their own board comes first');
  await neo.click();
  // The card puts its first words in once its code runs, over what was typed before that.
  await until(
    'the card has begun',
    () => words().inputValue(),
    (x) => /^NEOTYPE\s+LAB$/.test(x),
    30_000,
  );
  await words().click(); // a card gets the keyboard by a press alone (settings/safe.js)
  await words().fill('HELLO');
  assert.ok(!(await page.locator('.hero').isVisible()), 'the River Chart isn’t under the cards');
  await until(
    'it’s kept in the browser',
    () => page.evaluate(() => localStorage.getItem('hetu-open')),
    (x) => x.includes('HELLO'),
    30_000, // ten cards open meanwhile, and a busy computer takes its time
  );
  // A card can reach neither the visitor's boards nor their key.
  const frame = page.frames().find((f) => f.url().includes('/desk/open/'));
  assert.equal(await frame.evaluate(() => self.origin), 'null');
  const reach = await frame.evaluate(() =>
    [() => parent.localStorage, () => parent.document, () => localStorage.getItem('hetu-open')].map((go) => {
      try {
        return !!go();
      } catch {
        return false;
      }
    }),
  );
  assert.deepEqual(reach, [false, false, false]);
  await neo.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close board' }).click();
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('menuitem', { name: 'Bring back Neotype Lab' }).click();
  await until(
    'the words are back',
    () =>
      words()
        .inputValue()
        .catch(() => ''),
    (x) => x === 'HELLO',
    30_000,
  );
  assert.deepEqual(errors, []);
});
