// Pulled by its corner with Shift held, a card, a window or a chat keeps its shape (desk/shared/ratio.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const PANES = [
  { id: 'ask', app: 'ai', x: 0, y: 0, w: 384, h: 288 },
  { id: 'far', app: 'wave', x: 1300, y: 0, w: 384, h: 240 },
];
const BOARD = ['b', 'B', { camera: { x: 80, y: 90, scale: 1 }, panes: PANES }];
const like = (b, shape, by = 0.012) => Math.abs(b.width / b.height / shape - 1) < by;

test('with Shift, the corner keeps the shape of a card, a chat and a window', async (t) => {
  const { page, base, errors, saved } = await openDesk(t, [BOARD]);
  await page.goto(base);
  await tab(page, 'b').click();
  await card(page, 'ask').waitFor();
  await page.waitForTimeout(700);
  const shot = (name) => PICS && page.screenshot({ path: `${PICS}/${name}.png` });
  const box = (at) => at.boundingBox();
  const press = async (at) => {
    const r = await box(at),
      p = { x: r.x + r.width - 5, y: r.y + r.height - 5 };
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    return (dx, dy) => page.mouse.move(p.x + dx, p.y + dy, { steps: 4 });
  };
  const ask = card(page, 'ask');
  const kept = async () => (await saved('b')).layout.panes.find((p) => p.id === 'ask');

  // Shift before the press. Sideways only, it still grows both ways.
  await page.keyboard.down('Shift');
  let to = await press(ask);
  await to(200, 0);
  assert.ok(like(await box(ask), 4 / 3), 'on the way');
  assert.ok((await box(ask)).width > 500);
  await shot('card');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const first = await until('its new size is kept', kept, (p) => p.w > 384);
  assert.equal(first.w % 24, 0);
  assert.ok(like({ width: first.w, height: first.h }, 4 / 3, 0.003), `${first.w} by ${first.h}`);

  // Pressed and let go of on the way, with the hand still.
  to = await press(ask);
  await to(0, 150);
  assert.ok(!like(await box(ask), 4 / 3));
  await page.keyboard.down('Shift');
  assert.ok(like(await box(ask), 4 / 3), 'as soon as Shift is down');
  await page.keyboard.up('Shift');
  assert.ok(!like(await box(ask), 4 / 3), 'and as before when it’s up');
  // As small as it gets.
  await page.keyboard.down('Shift');
  await to(-900, -900);
  const least = await box(ask);
  assert.ok(like(least, 4 / 3) && least.height >= 159 && least.width >= 239, JSON.stringify(least));
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const small = await until('the small size is kept', kept, (p) => p.w < 384);
  assert.ok(like({ width: small.w, height: small.h }, 4 / 3, 0.003), `${small.w} by ${small.h}`);

  // A chat beside it, whose height was its card's until now.
  await card(page, 'ask')
    .locator(':scope > .pane-bar [data-act="talk"]')
    .evaluate((b) => b.click());
  const chat = page.locator('.leaf.talk:not(.leaving)');
  await chat.waitFor();
  await page.waitForTimeout(900);
  const c = await box(chat);
  await page.keyboard.down('Shift');
  to = await press(chat.locator('.leaf-grip'));
  await to(90, 0);
  const wider = await box(chat);
  assert.ok(wider.width > c.width + 20 && like(wider, c.width / c.height), JSON.stringify([c, wider]));
  await shot('chat');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await chat.locator('[aria-label^="Close"]').first().click();

  // Settings. The page's own limits stop both sides together.
  await page.locator('.mark').click();
  await page.locator('text=Settings…').first().click();
  const win = page.locator('.settings-win');
  await win.locator('.win-grip').waitFor();
  await page.waitForTimeout(500);
  const w = await box(win),
    shape = w.width / w.height;
  for (const [name, dx, dy] of [
    ['wider', 60, 0],
    ['largest', 900, 900],
    ['smallest', -900, -900],
  ]) {
    await page.keyboard.down('Shift');
    to = await press(win.locator('.win-grip'));
    await to(dx, dy);
    const b = await box(win);
    assert.ok(like(b, shape), `${name}: ${JSON.stringify(b)}`);
    await shot(`settings-${name}`);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    assert.ok(like(await box(win), shape), `${name}, let go`);
  }
  assert.equal(await page.evaluate(() => String(getSelection())), '', 'and no words are selected');
  assert.deepEqual(errors, []);
});

test('Shift on the pad for fingers does the same', async (t) => {
  const { base, browser, page: first, saved } = await openDesk(t, [BOARD]);
  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    storageState: await first.context().storageState(),
  });
  const page = await context.newPage();
  await page.goto(base);
  await tab(page, 'b').click();
  await card(page, 'ask').waitFor();
  await page.waitForTimeout(700);
  await page.locator('.hold-key').first().tap();
  assert.equal(await page.locator('.hold-key').first().getAttribute('aria-pressed'), 'true');
  const r = await card(page, 'ask').boundingBox(),
    x = r.x + r.width - 4,
    y = r.y + r.height - 4,
    hand = await context.newCDPSession(page);
  const touch = (type, dx = 0) =>
    hand.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }],
    });
  await touch('touchStart');
  for (const dx of [20, 60, 120, 200]) await touch('touchMove', dx);
  if (PICS) await page.screenshot({ path: `${PICS}/pad.png` });
  await touch('touchEnd');
  const p = await until(
    'its size is kept',
    async () => (await saved('b')).layout.panes.find((q) => q.id === 'ask'),
    (q) => q.w > 384,
  );
  assert.ok(like({ width: p.w, height: p.h }, 4 / 3, 0.003), `${p.w} by ${p.h}`);
});
