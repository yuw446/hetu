// "Lock the controls": nothing on a board's cards moves under a hand, and cords go on moving them (desk/boards/clamping.js, desk/custom/clamp.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const PANEL = `<main id="roll" style="height:100vh;overflow:auto">
<label class="card-row"><span>Heat</span><input type="range" id="heat" value="20"></label>
<canvas id="pad" width="200" height="60" style="touch-action:none"></canvas>
<button id="go">Go</button><button id="next" data-look="next">Next</button><p id="long" style="height:1200px">Long</p></main><script>
  const told = [];
  const tell = (x) => { told.push(x); document.body.dataset.told = told.join(' '); };
  pad.addEventListener('pointerdown', () => tell('pad'));
  go.addEventListener('click', () => tell('go'));
  document.getElementById('next').addEventListener('click', () => tell('next'));
  heat.addEventListener('input', () => tell('heat'));
  addEventListener('keydown', () => tell('key'), true);
  hetu.on('pull', (n) => { document.body.dataset.pull = n; });
</script>`;

const board = () => [
  'b',
  'B',
  {
    camera: { x: 560, y: 90, scale: 0.6 },
    panes: [
      { id: 'hand', app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 },
      { id: 'free', app: 'slider', value: 0.4, x: 0, y: 216, w: 288, h: 168 },
      { id: 'osc', app: 'osc', knobs: { tune: 0.5 }, x: 336, y: 0, w: 336, h: 312 },
      { id: 'env', app: 'env', x: 336, y: 360, w: 336, h: 288 },
      { id: 'list', app: 'records', x: 0, y: 432, w: 288, h: 288 },
    ],
    cables: [{ from: 'hand', out: 'level', to: 'osc', in: 'tune' }],
  },
];
const lockIt = async (page) => {
  await page.locator('.board-set:not(.board-lock, .board-xray)').first().click();
  await page.getByRole('menuitem', { name: 'Lock the controls' }).click();
  await page.locator('.stage.clamped').waitFor();
};
const wide = async (page, at) => {
  const r = await at.boundingBox();
  return drag(
    page,
    { x: r.x + r.width * 0.3, y: r.y + r.height / 2 },
    { x: r.x + r.width * 0.9, y: r.y + r.height / 2 },
  );
};
/** Where something in a card's own page is on the screen: the page is drawn as small as the board is. */
const spot = async (page, id, find) => {
  const frame = card(page, id).locator('iframe'),
    f = await frame.boundingBox(),
    by = f.width / (await frame.evaluate((e) => e.offsetWidth)),
    r = await card(page, id)
      .frameLocator('iframe')
      .locator(find)
      .evaluate((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    box = { x: f.x + r.x * by, y: f.y + r.y * by, width: r.width * by, height: r.height * by };
  return { boundingBox: () => box };
};
const LOCK = '.board-lock';

test('locked, no hand moves a control, and it’s as it was before once it’s unlocked', async (t) => {
  const { page, errors, saved, agent } = await openDesk(t, [board()], { ai: true });
  const made = await agent('artifact_make', {
    board: 'b',
    name: 'Panel',
    about: 'Controls to press',
    code: PANEL,
    inlets: [{ name: 'pull', type: 'number', label: 'Pull' }],
    cords: [{ from: 'free', out: 'level', to: 'this', in: 'pull' }],
  });
  assert.ok(made.card, JSON.stringify(made));
  await tab(page, 'b').click();
  const inside = card(page, made.card).frameLocator('iframe'),
    told = () => inside.locator('body').getAttribute('data-told'),
    value = (id) =>
      card(page, id)
        .locator('input[type="range"]')
        .first()
        .evaluate((e) => Number(e.value)),
    note = page.locator('.undo', { hasText: 'The controls on “B” are locked' }),
    press = async (at) => {
      const p = await middle(at);
      await page.mouse.click(p.x, p.y);
    };
  const at = (find) => spot(page, made.card, find);
  await inside.locator('#go').waitFor();
  await page.waitForTimeout(500); // the card has come to its place
  await press(await at('#go'));
  await until('a press reaches it', told, (x) => x === 'go');
  await lockIt(page);
  assert.equal(await page.locator(LOCK).getAttribute('aria-label'), 'Controls locked');

  const was = await value('free');
  await wide(page, card(page, 'free').locator('input[type="range"]'));
  assert.equal(await value('free'), was, 'a slider of Hetu’s own');
  await note.waitFor();
  await wide(page, card(page, 'env').locator('.env-chart'));
  await press(card(page, 'env').locator('select'));
  await wide(page, await at('#heat'));
  await wide(page, await at('#pad'));
  await press(await at('#go'));
  await page.keyboard.press('a');
  await inside.locator('#heat').evaluate((e) => e.focus());
  await page.keyboard.press('ArrowRight');
  assert.equal(await inside.locator('#heat').inputValue(), '20');
  assert.equal(await told(), 'go', 'the card’s code heard nothing');
  await press(await at('#next'));
  await until('what only changes the view still works', told, (x) => x === 'go next');

  // The wheel scrolls in a card as ever.
  const long = await middle(await at('#go'));
  await page.mouse.move(long.x, long.y);
  await page.mouse.wheel(0, 200);
  await until(
    'it scrolls',
    () => inside.locator('#roll').evaluate((e) => e.scrollTop),
    (y) => y > 50,
  );

  // The server has it, and an agent hears of it.
  await until(
    'the server has it',
    async () =>
      (await (await page.request.get(`${new URL(page.url()).origin}/desk/api/state`)).json()).settings.clamped,
    (x) => x?.[0] === 'b',
  );
  assert.match((await agent('board_get', { board: 'b' })).board.controls_locked, /Ask before/);
  await page.reload();
  await page.locator('.stage.clamped').waitFor();
  await wide(page, card(page, 'free').locator('input[type="range"]'));
  assert.equal(await value('free'), was, 'and after the page is loaded again');
  await wide(page, await at('#heat'));
  assert.equal(await inside.locator('#heat').inputValue(), '20', 'in a page that opened locked');

  await page.locator('.undo button', { hasText: 'Unlock' }).click();
  await page.locator('.stage:not(.clamped, .fixed)').waitFor();
  await wide(page, await at('#heat'));
  await wide(page, card(page, 'free').locator('input[type="range"]'));
  assert.ok((await value('free')) > was);
  assert.ok(Number(await inside.locator('#heat').inputValue()) > 20);
  assert.equal((await saved('b')).layout.panes.find((p) => p.id === 'env').knobs, undefined);
  assert.deepEqual(errors, []);
});

test('a board in play mode goes back to it, and by touch a card scrolls while nothing on it moves', async (t) => {
  const { browser, page: first, base, errors, agent } = await openDesk(t, [board()], { ai: true });
  const made = await agent('artifact_make', {
    board: 'b',
    name: 'Panel',
    about: 'Controls',
    code: PANEL,
  });
  await first.close();
  const page = await (
    await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })
  ).newPage();
  await page.goto(`${base}/login?rd=/`);
  await tab(page, 'b').tap();
  await page.locator(LOCK).tap();
  await page.locator('.stage.fixed').waitFor();
  await page.locator('.board-set:not(.board-lock, .board-xray)').first().tap();
  await page.getByRole('menuitem', { name: 'Lock the controls' }).tap();
  await page.locator('.stage.clamped').waitFor();
  const cdp = await page.context().newCDPSession(page),
    swipe = async (at, dx, dy) => {
      const p = await middle(at),
        send = (type, x, y) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await send('touchStart', p.x, p.y);
      for (let i = 1; i <= 8; i++) await send('touchMove', p.x + (dx * i) / 8, p.y + (dy * i) / 8);
      await send('touchEnd');
    },
    inside = card(page, made.card).frameLocator('iframe'),
    own = card(page, 'free').locator('input[type="range"]'),
    was = await own.inputValue();
  await swipe(own, 60, 0);
  assert.equal(await own.inputValue(), was);
  await swipe(await spot(page, made.card, '#heat'), 60, 0);
  assert.equal(await inside.locator('#heat').inputValue(), '20');
  await swipe(await spot(page, made.card, '#go'), 0, -90);
  await until(
    'it scrolled',
    () => inside.locator('#roll').evaluate((e) => e.scrollTop),
    (y) => y > 20,
  );
  assert.equal(await inside.locator('body').getAttribute('data-told'), null);
  await page.waitForTimeout(400); // a tap right after a swipe only ends it
  await own.tap({ force: true });
  await page.locator('.undo', { hasText: 'are locked' }).waitFor();
  await page.locator(LOCK).tap();
  await page.locator('.stage.fixed:not(.clamped)').waitFor();
  await swipe(own, 60, 0);
  assert.notEqual(await own.inputValue(), was, 'in play mode a slider is for use');
  assert.deepEqual(errors, []);
});
