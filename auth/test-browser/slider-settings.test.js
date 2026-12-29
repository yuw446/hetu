// A Slider's own settings: typed on the card, kept on the board, the same in the desk and as a card made yours, and pulled by hand when it stands upright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basic } from '../src/basics/basics.js';
import { openDesk } from './open.js';
import { card, drag, tab, until } from './use.js';

const s = (id, x, y, w, h, more) => ({ id, app: 'slider', x, y, w, h, ...more }),
  size = async (at) => {
    const { width, height } = await at.boundingBox();
    return [Math.round(width), Math.round(height)];
  };

test('a Slider is named, stepped and stood upright on the card, in the desk and sealed', async (t) => {
  const panes = [s('s', 0, 0, 288, 168)],
    { page, agent, errors } = await openDesk(
      t,
      [['own', 'Own', { camera: { x: 340, y: 90, scale: 1 }, panes, cables: [] }]],
      { ai: true },
    );
  await tab(page, 'own').click();
  await card(page, 's').waitFor();
  const { code, name, about, outlets } = basic('slider'),
    made = await agent('artifact_make', {
      board: 'own',
      name,
      about,
      code,
      outlets,
      width: 288,
      height: 336,
      at: { x: 480, y: 0 },
    });
  assert.ok(made.card, JSON.stringify(made));
  await card(page, made.card).waitFor();
  const ways = { s: card(page, 's'), [made.card]: card(page, made.card).frameLocator('iframe') };
  for (const [id, where] of Object.entries(ways)) {
    const set = (k) => where.locator(`[data-set="${k}"]`),
      opens = where.locator('[data-open]');
    await opens.click();
    assert.equal(await set('step').getAttribute('placeholder'), '0.01', id);
    for (const [k, text] of [
      ['label', 'Tide'],
      ['unit', 'm'],
      ['step', '0.25'],
    ]) {
      await set(k).click();
      await set(k).fill(text);
      await set(k).press('Enter');
    }
    await set('look').selectOption('filled');
    await set('upright').check();
    await opens.click();
    assert.equal(await where.locator('[data-label]').textContent(), 'Tide', id);
    // By hand: from the bottom to near the top.
    const track = await where.locator('.card-slider').boundingBox(),
      x = track.x + track.width / 2;
    assert.ok(track.height > track.width * 2, `${id}: ${JSON.stringify(track)}`);
    await drag(page, { x, y: track.y + track.height - 4 }, { x, y: track.y + track.height * 0.26 });
    await until(
      id,
      () => where.locator('output').textContent(),
      (v) => v === '0.75 m',
    );
  }
  assert.deepEqual(await size(card(page, 's')), [240, 336]);
  const kept = await until(
    'kept',
    async () => (await agent('board_get', { board: 'own' })).board?.cards.find((c) => c.id === 's'),
    (c) => c?.settings?.value === 0.75,
  );
  assert.deepEqual(kept.settings, { value: 0.75, label: 'Tide', unit: 'm', step: 0.25, upright: true, look: 'filled' });
  // An agent sets it, and the card follows.
  const r = await agent('board_set_card', {
    board: 'own',
    card: 's',
    settings: { upright: false, label: '', look: 'large' },
  });
  assert.ok(!r.error && !r.message, JSON.stringify(r));
  await until(
    'flat',
    () => size(card(page, 's')),
    ([w]) => w === 288,
  );
  assert.equal(await card(page, 's').locator('.card-row').getAttribute('class'), 'card-row large');
  assert.equal(await card(page, 's').locator('output').textContent(), '0.75 m');
  assert.deepEqual(errors, []);
});

test('its looks, for the eye', { skip: !process.env.PICTURES }, async (t) => {
  const at = process.env.PICTURES,
    dials = [
      s('a', 0, 0, 288, 168),
      s('b', 312, 0, 288, 192, { value: 0.3, dial: { label: 'Sea level in the bay', unit: 'm', look: 'filled' } }),
      s('c', 624, 0, 288, 216, {
        low: -12,
        high: 12,
        value: 4,
        dial: { label: 'Gain', unit: 'dB', step: 0.5, look: 'large' },
      }),
      s('d', 0, 240, 240, 336, { low: 0, high: 100, value: 40, dial: { label: 'Tide', unit: '%', upright: true } }),
      s('e', 264, 240, 240, 336, { value: 0.7, dial: { upright: true, look: 'filled' } }),
      s('f', 528, 240, 240, 336, {
        low: -40,
        high: 40,
        value: 12,
        dial: { label: 'Water', unit: '°C', step: 1, upright: true, look: 'large' },
      }),
      s('g', 792, 240, 240, 192, { value: 0.3, dial: { label: 'A label so long that it has to be cut' } }),
      s('h', 792, 456, 288, 168, { value: 0.3 }),
    ],
    { page, errors } = await openDesk(
      t,
      [['own', 'Own', { camera: { x: 280, y: 90, scale: 1 }, panes: dials, cables: [] }]],
      { viewport: { width: 1520, height: 800 }, scale: 2 },
    );
  await tab(page, 'own').click();
  await card(page, 'h').locator('[data-open]').click();
  await page.mouse.move(20, 600);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${at}/light.png` });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${at}/dark.png` });
  const phone = await page
      .context()
      .browser()
      .newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        storageState: await page.context().storageState(),
      }),
    small = await phone.newPage();
  await small.goto(page.url());
  await card(small, 'a').locator('[data-open]').tap();
  await small.waitForTimeout(1000);
  await small.screenshot({ path: `${at}/phone.png` });
  assert.deepEqual(errors, []);
});
