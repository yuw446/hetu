// Everybody's pointers while cards are shown to friends (desk/friends/pointing.js, src/friends/meet.js), in real pages. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { passes, previewOf, setUp } from './showing.js';
import { card, tab, until } from './use.js';

test('everybody sees where the others point, with a name, also inside a card, until it’s switched off', async (t) => {
  const w = await setUp(t),
    { page, errors, bar, mail, shot, visit } = w;
  await tab(page, 'b').click();
  await card(page, bar).frameLocator('iframe').locator('#n').waitFor();
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  await card(page, bar).locator('.pane-bar, header').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  for (const who of ['mira@example.com', 'theo@example.com']) {
    await win.getByLabel('Friends', { exact: true }).fill(who);
    await win.getByRole('button', { name: 'Add' }).click();
  }
  await win.getByLabel('Your name').fill('Fran');
  await win.getByRole('checkbox', { name: 'Fade' }).check();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await win.getByRole('button', { name: 'Show live' }).click();
  await passes(page);
  await win.getByText('Nobody is watching yet').waitFor();
  await shot(page, 'pointers-window');
  await win.getByRole('button', { name: 'Close' }).click();
  const come = async (n, options) => {
    const p = await visit(/http\S+#\S+/.exec((await mail(n)).text)[0], options);
    await p.getByText('Hetu sent a code').waitFor();
    await p.getByLabel('Code').fill(/code is (\d{6})/.exec((await mail(n === 1 ? 3 : 4)).text)[1]);
    await p.getByRole('button', { name: 'Open' }).click();
    await p.frameLocator('iframe[title="Light bar"]:not(.coming)').locator('#n').waitFor();
    return p;
  };
  const mira = await come(1),
    theo = await come(2, { colorScheme: 'dark' });
  await page.locator('.show-pill', { hasText: 'Live · 2' }).waitFor();
  const middleOf = (loc) =>
    loc.evaluate((n) => ((r) => [r.x + r.width / 2, r.y + r.height / 2])(n.getBoundingClientRect()));
  /** Where a pointer's tip is in the window, and where that is on this card: both as parts of it. */
  const pointer = (p, name) => p.locator('.pointer.here').filter({ hasText: name });
  const tip = (p, name) =>
    pointer(p, name).evaluate((n) => ((r) => [r.x + r.width / 2, r.y + r.height / 2])(n.getBoundingClientRect()));
  const near = async (what, p, name, on) => {
    const [x, y] = await middleOf(on);
    await until(
      what,
      () => tip(p, name).catch(() => null),
      (at) => at && Math.hypot(at[0] - x, at[1] - y) < 3,
    );
  };

  // A friend points at the middle of a card, though the page inside it is sealed.
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))), { steps: 4 });
  await near('hers on the owner’s board', page, 'mira', card(page, bar).locator('iframe'));
  await near(
    'and on the other friend’s, without their address',
    theo,
    'Friend',
    theo.locator('iframe[title="Light bar"]'),
  );
  assert.equal(await mira.locator('.pointer.here').filter({ hasNotText: 'Fran' }).count(), 0, 'not their own');
  await mira.getByRole('button', { name: 'Your pointer' }).click();
  await mira.getByLabel('Your name').fill('Mira');
  await shot(mira, 'pointers-panel');
  await mira.keyboard.press('Escape');
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))), { steps: 4 });
  await pointer(theo, 'Mira').locator('span').waitFor();
  await pointer(page, 'Mira').locator('span').waitFor();

  // The owner's, inside a custom card.
  await theo.mouse.move(...(await middleOf(theo.locator('input[type="range"]').first())), { steps: 4 });
  const inCard = card(page, bar).locator('iframe');
  await page.mouse.move(...(await middleOf(inCard)), { steps: 6 });
  await near('the owner’s inside a card', mira, 'Fran', mira.locator('iframe[title="Light bar"]:not(.coming)'));
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))).map((n) => n + 60), {
    steps: 4,
  });
  await shot(page, 'pointers-owner');
  await shot(mira, 'pointers-mira');
  await shot(theo, 'pointers-theo-dark');

  // Over a card that isn't shown it's nowhere, and as large at another zoom.
  const size = () =>
    pointer(page, 'Mira')
      .locator('svg')
      .evaluate((n) => n.getBoundingClientRect().width);
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))), { steps: 3 });
  await page.mouse.move(...(await middleOf(card(page, 'hush'))), { steps: 3 });
  await until(
    'none over a hidden card',
    () => pointer(mira, 'Fran').count(),
    (n) => n === 0,
  );
  assert.equal(Math.round(await size()), 24);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 300);
  await page.keyboard.up('Control');
  await until('as large', size, (n) => Math.round(n) === 24);
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))).map((n) => n + 1), { steps: 3 });
  await near('still at its place', page, 'Mira', inCard);

  // They move the board themselves while following: what's under their pointer is another place, though it stands still.
  const spot = await middleOf(mira.locator('iframe[title="Light bar"]'));
  await mira.mouse.move(...spot, { steps: 3 });
  await near('at the middle again', page, 'Mira', inCard);
  const widthOf = (on) => on.evaluate((n) => n.getBoundingClientRect().width),
    less = (await widthOf(inCard)) / (await widthOf(mira.locator('iframe[title="Light bar"]'))), // the owner is zoomed out
    before = await tip(page, 'Mira');
  await mira.getByRole('main', { name: 'The board' }).focus();
  await mira.keyboard.press('ArrowUp'); // the board goes down, so it's higher on it
  await until(
    'it went along with the board',
    () => tip(page, 'Mira'),
    (at) => Math.abs(before[1] - at[1] - 80 * less) < 1, // an arrow key moves their board by 80
  );
  await shot(mira, 'pointers-moved');
  await mira.getByRole('button', { name: 'Back to Fran' }).click();

  // A copy of one's own is nobody's business.
  await mira.getByRole('button', { name: 'Try it yourself' }).click();
  await mira.mouse.move(400, 400, { steps: 3 });
  await until(
    'they’re off',
    () => pointer(page, 'Mira').count(),
    (n) => n === 0,
  );
  await mira.getByRole('button', { name: 'Follow Fran' }).click();
  await mira.mouse.move(...(await middleOf(mira.locator('iframe[title="Light bar"]'))), { steps: 3 });
  await pointer(page, 'Mira').locator('span').waitFor();

  await page.locator('.show-pill').click();
  await win.getByRole('checkbox', { name: 'Friends’ pointers' }).uncheck();
  await until(
    'off for all',
    () => page.locator('.pointer.here').count(),
    (n) => n === 0,
  );
  await mira.getByRole('button', { name: 'Your pointer' }).waitFor({ state: 'hidden' });
  await mira.mouse.move(500, 420, { steps: 3 });
  await mira.waitForTimeout(400);
  assert.equal(await page.locator('.pointer.here').count(), 0);
  assert.deepEqual(errors, []);
});

test('a finger is a ring that goes by itself, on a phone, and their own look at it counts in a preview', async (t) => {
  const w = await setUp(t),
    { page, errors, bar, shot } = w;
  await tab(page, 'b').click();
  await card(page, bar).frameLocator('iframe').locator('#n').waitFor();
  await page.waitForTimeout(1500); // Hetu hears that the card ran
  const phone = await previewOf(w, ['from', bar], {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await phone.getByText('You see what Fran does, live').waitFor();
  await until('its line is open', () => phone.locator('#mine').getAttribute('data-look'), Boolean);
  await phone.touchscreen.tap(200, 400);
  const ring = page.locator('.pointer.touch.here', { hasText: 'Preview' });
  await ring.locator('span').waitFor();
  await shot(page, 'pointers-touch-owner');
  await until(
    'gone',
    () => ring.count(),
    (n) => n === 0,
  );
  await phone.getByRole('button', { name: 'Your pointer' }).tap();
  await phone.getByLabel('Your name').waitFor();
  await shot(phone, 'pointers-phone');
  assert.deepEqual(errors, []);
});
