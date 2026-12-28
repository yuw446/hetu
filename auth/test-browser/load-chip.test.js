// The readout of a board's performance (boards/load-chip.js): dragged, turned, and faint until it's wanted (shared/floats.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { drag, middle, tab, until } from './use.js';

const chipOf = (page) => page.locator('.load-chip');
const still = (page) =>
  chipOf(page).evaluate((n) => Promise.all(n.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
const boxOf = async (page) => {
  await still(page);
  return chipOf(page).boundingBox();
};
const clear = (page) => page.locator('.load-see').evaluate((n) => Number(getComputedStyle(n).opacity));
const meet = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
async function shown(page) {
  await page.evaluate(() =>
    fetch('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ boardLoad: true }),
    }),
  );
  await page.reload();
  await tab(page, 'own').click();
  await chipOf(page).waitFor({ timeout: 20_000 });
}

test('the readout is dragged, keeps its corner, turns, and steps aside', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]);
  await shown(page);
  const panel = page.getByRole('dialog', { name: 'Performance of this board' });
  const first = await boxOf(page);
  await page.mouse.move(700, 300);
  await until(
    'faint with the mouse away',
    () => clear(page),
    (n) => n < 0.5,
  );
  await page.mouse.move(first.x + 20, first.y + 20);
  await until(
    'whole under the mouse',
    () => clear(page),
    (n) => n === 1,
  );

  // Dragged to the top right: it's there, and that wasn't a press.
  await drag(page, await middle(chipOf(page)), { x: 1250, y: 200 });
  const put = await boxOf(page);
  assert.ok(
    Math.abs(put.x + put.width / 2 - 1250) < 3 && Math.abs(put.y + put.height / 2 - 200) < 3,
    JSON.stringify(put),
  );
  assert.ok(await panel.isHidden(), 'a drag opens nothing');
  await page.reload();
  await chipOf(page).waitFor({ timeout: 20_000 });
  assert.deepEqual(await boxOf(page), put, 'kept');

  // In a smaller window it has the same corner.
  await page.setViewportSize({ width: 1000, height: 600 });
  await until(
    'its corner',
    () => boxOf(page),
    (b) => Math.abs(1000 - b.x - b.width - (1440 - put.x - put.width)) < 2,
  );
  assert.equal((await boxOf(page)).y, put.y);
  await page.setViewportSize({ width: 1440, height: 900 });
  await until(
    'back',
    () => boxOf(page),
    (b) => b.x === put.x,
  );

  // Under each other, and the same right edge.
  await page.getByRole('button', { name: 'Stack the figures' }).click();
  const tall = await boxOf(page);
  assert.ok(tall.height > tall.width * 0.6 && tall.width < put.width * 0.75, JSON.stringify(tall));
  assert.ok(Math.abs(tall.x + tall.width - put.x - put.width) < 2);
  await page.getByRole('button', { name: 'Put the figures in a row' }).waitFor();

  // What the agents do comes where it is: it goes aside, and back.
  await page.evaluate(() => {
    const bar = document.createElement('section');
    bar.className = 'doing-bar';
    bar.style.cssText = 'position:fixed;right:16px;top:60px;width:300px;height:240px';
    document.body.append(bar);
  });
  const bar = await page.locator('.doing-bar').boundingBox();
  await until(
    'aside',
    () => boxOf(page),
    (b) => !meet(b, bar),
  );
  await page.locator('.doing-bar').evaluate((n) => n.remove());
  await page.setViewportSize({ width: 1440, height: 890 });
  await until(
    'and back',
    () => boxOf(page),
    (b) => b.x === tall.x && b.y === tall.y,
  );

  // A press opens the panel, clear of it and in view; the arrow keys move both.
  const see = page.locator('.load-see');
  await see.click();
  await panel.waitFor();
  const seen = async () => {
    const [p, c] = [await panel.boundingBox(), await boxOf(page)];
    assert.ok(
      !meet(p, c) && p.y >= 0 && p.y + p.height <= 890 && p.x >= 0 && p.x + p.width <= 1440,
      JSON.stringify([p, c]),
    );
  };
  await seen();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowLeft');
  assert.equal((await boxOf(page)).x, tall.x - 16);

  // Never on the + button.
  await drag(page, await middle(see), await middle(page.locator('.add')));
  assert.ok(!meet(await boxOf(page), await page.locator('.add').boundingBox()));
  await see.click();
  await seen();
  assert.deepEqual(errors, []);
});

test('a finger drags it, brings it back whole for a while, and opens it with one tap', async (t) => {
  const { page: first, base, browser, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]);
  await shown(first);
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/login?rd=/`);
  await chipOf(page).waitFor({ timeout: 20_000 });
  assert.ok(Math.abs((await clear(page)) - 0.6) < 0.01);
  const cdp = await context.newCDPSession(page),
    touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const m = await middle(chipOf(page));
  await touch('touchStart', m.x, m.y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', m.x + (600 - m.x) * (i / 10), m.y + (300 - m.y) * (i / 10));
  await touch('touchEnd');
  const at = await middle(chipOf(page));
  await still(page);
  assert.ok(Math.abs(at.x - 600) < 3 && Math.abs(at.y - 300) < 3, JSON.stringify(at));
  assert.equal(await clear(page), 1);
  assert.ok(await page.getByRole('dialog', { name: 'Performance of this board' }).isHidden());
  await until(
    'faint again',
    () => clear(page),
    (n) => n < 0.7,
    8000,
  );
  // The keys for fingers, put where it is: it makes way for them.
  const pad = page.locator('.hold-keys'),
    from = await boxOf(page);
  const head = await middle(pad.locator('.hold-head')),
    aim = { x: 1180 - 60, y: 420 };
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', at.x + 400 * (i / 10), at.y + 150 * (i / 10));
  await touch('touchEnd');
  assert.ok((await boxOf(page)).x > from.x);
  await touch('touchStart', head.x, head.y);
  for (let i = 1; i <= 10; i++)
    await touch('touchMove', head.x + (aim.x - head.x) * (i / 10), head.y + (aim.y - head.y) * (i / 10));
  await touch('touchEnd');
  await until(
    'clear of the keys',
    async () => [await boxOf(page), await pad.boundingBox()],
    ([a, b]) => b.x > 1000 && !meet(a, b),
  );
  await page.setViewportSize({ width: 820, height: 1180 }); // held the other way
  const b = await boxOf(page);
  assert.ok(b.x >= 0 && b.x + b.width <= 820 && b.y + b.height <= 1180, JSON.stringify(b));
  await page.locator('.load-see').tap();
  await page.getByRole('dialog', { name: 'Performance of this board' }).waitFor();
  await until(
    'whole while its panel is open',
    () => clear(page),
    (n) => n === 1,
  );
  assert.deepEqual(errors, []);
});

test('on a phone it’s in line with the + button, and its panel is in view', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], {
    viewport: { width: 390, height: 844 },
  });
  await page.evaluate(() =>
    fetch('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ boardLoad: true }),
    }),
  );
  await page.reload();
  await chipOf(page).waitFor({ timeout: 20_000 });
  const [chip, add] = [await middle(chipOf(page)), await middle(page.locator('.add'))];
  assert.ok(Math.abs(chip.y - add.y) <= 1, JSON.stringify([chip, add]));
  await page.getByRole('button', { name: 'Stack the figures' }).click();
  await page.locator('.load-see').click();
  const p = await page.getByRole('dialog', { name: 'Performance of this board' }).boundingBox();
  assert.ok(p.x >= 0 && p.x + p.width <= 390 && p.y >= 0 && !meet(p, await boxOf(page)), JSON.stringify(p));
  assert.deepEqual(errors, []);
});

test('near a side or a button it’s drawn into place, with an even space', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]]);
  await shown(page);
  const chip = await boxOf(page),
    add = await page.locator('.add').boundingBox(),
    to = (x, y) => ({ x: x + chip.width / 2, y: y + chip.height / 2 });
  await drag(page, await middle(chipOf(page)), to(add.x - chip.width - 25, add.y + 20));
  const beside = await boxOf(page);
  assert.ok(Math.abs(add.x - beside.x - beside.width - 8) <= 1, JSON.stringify([beside, add]));
  assert.ok(Math.abs(beside.y + beside.height / 2 - add.y - add.height / 2) <= 1, 'their middles are level');
  await drag(page, await middle(chipOf(page)), to(1440 - chip.width - 30, 400));
  const side = await boxOf(page);
  assert.ok(Math.abs(1440 - side.x - side.width - 16) <= 1 && Math.abs(side.y - 400) <= 3, JSON.stringify(side));
  await page.reload();
  await chipOf(page).waitFor({ timeout: 20_000 });
  assert.deepEqual(await boxOf(page), side, 'kept');
  assert.deepEqual(errors, []);
});

test('on a narrow board it steps aside for the bar of a pressed card, and comes back', async (t) => {
  const panes = ['a', 'b'].map((id, i) => ({ id, app: 'wave', title: '', x: i * 500, y: 0, w: 400, h: 300 })),
    cables = [{ id: 'k', from: { pane: 'a', port: 'level' }, to: { pane: 'b', port: 'speed' } }],
    { page, errors } = await openDesk(t, [['own', 'Own', { panes, cables, camera: { x: 20, y: 80, scale: 0.6 } }]], {
      viewport: { width: 780, height: 700 },
    });
  await shown(page);
  const home = await boxOf(page),
    bar = page.locator('.picked:not([hidden])');
  await page.locator('.pane[data-id="a"] .pane-bar').click({ position: { x: 60, y: 12 } });
  await bar.waitFor();
  await until(
    'it has no room beside the zoom',
    () => bar.getAttribute('class'),
    (c) => /above/.test(c),
  );
  const over = await bar.boundingBox();
  assert.ok(meet(home, over), 'it stands where the readout was');
  await until(
    'aside',
    () => boxOf(page),
    (b) => !meet(b, over),
  );
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.keyboard.press('Escape');
  await bar.waitFor({ state: 'hidden' });
  await until(
    'and back',
    () => boxOf(page),
    (b) => b.x === home.x && b.y === home.y,
  );
  assert.deepEqual(errors, []);
});
