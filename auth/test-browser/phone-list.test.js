// A board with many cards on a phone opens as a list of names (desk/boards/phone-list.js). A small one, and the computer, stay as they were.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, i, more = {}) => ({
  id,
  app: 'slider',
  name: `Number ${i}`,
  x: 0,
  y: i * 200,
  w: 288,
  h: 144,
  ...more,
});
const many = Array.from({ length: 14 }, (_, i) => slider(`p-m${i}`, i));
const stack = { id: 'p-stack', app: 'folder', title: 'Box of numbers', x: 600, y: 0, w: 360, h: 288, view: 'p-in0' };
const inside = [0, 1].map((i) => slider(`p-in${i}`, 100 + i, { x: 600, folder: 'p-stack' }));
const BOARDS = [
  ['big', 'Big', { panes: [...many, stack, ...inside] }],
  ['small', 'Small', { panes: Array.from({ length: 8 }, (_, i) => slider(`p-s${i}`, i)) }],
];
const top = (page, id) => card(page, id).evaluate((n) => n.querySelector('.pane-bar').getBoundingClientRect().top);
const collapsed = (page, id) => card(page, id).evaluate((n) => n.classList.contains('collapsed'));

/** After a link, presses count only once the page has been in front for a moment (shared/links.js). */
const counts = (page) => page.waitForTimeout(800);
async function phoneOf(desk, board) {
  const context = await desk.browser.newContext({
    viewport: { width: 393, height: 760 },
    hasTouch: true,
    isMobile: true,
    storageState: await desk.page.context().storageState(),
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => desk.errors.push(e.stack));
  await page.goto(`${desk.base}/?board=${board}`);
  await card(page, board === 'big' ? 'p-m0' : 'p-s0').waitFor();
  await counts(page);
  return page;
}

test('a big board is a list on a phone, and a card opens where its row is pressed', async (t) => {
  const desk = await openDesk(t, BOARDS),
    page = await phoneOf(desk, 'big'),
    before = JSON.stringify((await desk.saved('big')).layout.panes);
  assert.equal(await page.locator('.pane:not(.collapsed):visible').count(), 0, 'all are rows');
  const long = await page.locator('.deck').evaluate((n) => n.scrollHeight);
  assert.ok(long < 900, `${long}px`);

  // A row opens under the finger, and folds again there.
  const at = await top(page, 'p-m2');
  await card(page, 'p-m2').locator('.title').tap();
  assert.equal(await collapsed(page, 'p-m2'), false);
  await until(
    'it stays put',
    () => top(page, 'p-m2'),
    (y) => Math.abs(y - at) < 40,
  );
  await card(page, 'p-m2').locator('[data-act="fold"]').tap();
  assert.equal(await collapsed(page, 'p-m2'), true, 'one press is all the way');
  await until(
    'back where it was',
    () => top(page, 'p-m2'),
    (y) => Math.abs(y - at) < 2,
  );

  // It's kept on the phone and nowhere else.
  await card(page, 'p-m4').locator('.title').tap();
  await page.reload();
  await card(page, 'p-m4').waitFor();
  assert.equal(await collapsed(page, 'p-m4'), false);
  assert.equal(await collapsed(page, 'p-m5'), true);
  assert.equal(JSON.stringify((await desk.saved('big')).layout.panes), before, 'the board is as it was');
  assert.equal(
    await desk.page.evaluate(() => document.querySelectorAll('.pane.collapsed').length),
    0,
    'the computer too',
  );
  assert.deepEqual(desk.errors, []);
});

test('all of them open and collapse with one button, and a stack is a row again', async (t) => {
  const desk = await openDesk(t, BOARDS),
    page = await phoneOf(desk, 'big'),
    open = () => page.locator('.deck > .pane:not(.collapsed, .tucked, .viewed)').count();
  assert.match(await card(page, 'p-stack').locator('.host').innerText(), /2 cards/);
  await page.getByRole('button', { name: 'Open all cards' }).tap();
  await until('all open', open, (n) => n === 15);
  await page.getByRole('button', { name: 'Collapse all cards' }).tap();
  await until('none open', open, (n) => n === 0);

  await card(page, 'p-stack').locator('.title').tap();
  await until(
    'its front',
    () => card(page, 'p-in0').getAttribute('class'),
    (c) => /viewed/.test(c),
  );
  await card(page, 'p-stack').locator('[data-act="folder"]').tap();
  await until('its cards', () => card(page, 'p-in1').isVisible(), Boolean);
  assert.equal(await collapsed(page, 'p-in1'), true);
  await card(page, 'p-stack').locator('.title').tap();
  await until('a row', () => collapsed(page, 'p-stack'), Boolean);
  assert.equal(await card(page, 'p-in1').isVisible(), false);
  assert.deepEqual(desk.errors, []);
});

test('a card is found by its name, in a stack too, and comes into view open', async (t) => {
  const desk = await openDesk(t, BOARDS),
    page = await phoneOf(desk, 'big'),
    field = page.getByRole('searchbox', { name: 'Find in 16 cards' });
  await field.fill('zzzz');
  await page.getByText('No card by that name here.').waitFor();
  await field.fill('101');
  assert.match(await page.locator('.deck-found').innerText(), /Number 101\s+in Box of numbers/);
  await page.locator('.deck-found button').first().tap();
  await until(
    'open',
    () => collapsed(page, 'p-in1'),
    (c) => !c,
  );
  const h = 760;
  await until(
    'in view',
    () => top(page, 'p-in1'),
    (y) => y > 40 && y < h - 100,
  );
  assert.equal(await field.inputValue(), '');
  assert.deepEqual(desk.errors, []);
});

test('a small board stays open on a phone', async (t) => {
  const desk = await openDesk(t, BOARDS),
    page = await phoneOf(desk, 'small');
  assert.equal(await page.locator('.pane.collapsed').count(), 0);
  assert.equal(await page.locator('.deck-head').isVisible(), false);
  // Going from a big one to a small one, too.
  await page.goto(`${desk.base}/?board=big`);
  await page.locator('.deck-head').waitFor();
  await counts(page);
  await page.locator('.tab-now').tap();
  await tab(page, 'small').tap();
  await card(page, 'p-s0').waitFor();
  assert.equal(await page.locator('.pane.collapsed').count(), 0);
  assert.equal(await page.locator('.deck-head').isVisible(), false);
  assert.deepEqual(desk.errors, []);
});
