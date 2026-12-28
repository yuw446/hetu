// What's folded away stays folded when the page is loaded again: the boards' groups and the side bar (desk/boards/tab-folds.js), which go
// with the account to every device, and cards and stacks, which are saved with the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, x, y, more) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168, ...more });
const BOARDS = [
  [
    'one',
    'One',
    {
      panes: [
        slider('loose', 0, 0),
        { id: 'stack', app: 'folder', name: 'Stack', x: 480, y: 0, w: 288, h: 168 },
        slider('in', 480, 240, { folder: 'stack' }),
        slider('too', 480, 480, { folder: 'stack' }),
      ],
    },
  ],
  ...['two', 'three', 'four', 'five'].map((id) => [id, id, { panes: [slider(`${id}-s`, 0, 0)] }]),
];
const GROUPS = [
  { id: 'g1', name: 'First', boards: ['two', 'three'] },
  { id: 'g2', name: 'Second', boards: ['four', 'five'] },
];

/** The desk with two groups of boards at its side. */
async function withGroups(t, options) {
  const desk = await openDesk(t, BOARDS, options);
  const r = await desk.page.request.put(`${desk.base}/desk/api/settings`, {
    headers: { origin: desk.base },
    data: { tabs: { top: false, groups: GROUPS } },
  });
  assert.equal(r.status(), 200);
  await desk.page.reload();
  await group(desk.page, 'g1').waitFor();
  return desk;
}
const group = (page, id) => page.locator(`.tab-head[data-group="${id}"]`);
const open = async (page) =>
  (await Promise.all(GROUPS.map((g) => group(page, g.id).getAttribute('aria-expanded')))).join();
const narrow = (page) => page.evaluate(() => document.body.classList.contains('narrow'));
async function again(page) {
  await page.reload();
  await group(page, 'g1').waitFor();
}

test('folded groups of boards stay folded after a reload, and opened ones open', async (t) => {
  const { page, errors } = await withGroups(t);
  assert.equal(await open(page), 'true,true');
  await group(page, 'g1').click();
  assert.equal(await open(page), 'false,true');
  await again(page);
  assert.equal(await open(page), 'false,true');
  assert.equal(await tab(page, 'two').count(), 0);
  // Folding another one keeps the first.
  await group(page, 'g2').click();
  await again(page);
  assert.equal(await open(page), 'false,false');
  await group(page, 'g1').click();
  await again(page);
  assert.equal(await open(page), 'true,false');
  assert.deepEqual(errors, []);
});

test('the side bar stays narrow after a reload, and its button makes it wide again', async (t) => {
  const { page, errors } = await withGroups(t);
  assert.equal(await narrow(page), false);
  await page.locator('.bar-narrow').click();
  await until('it goes narrow', () => narrow(page), Boolean);
  await again(page);
  assert.equal(await narrow(page), true);
  await page.locator('.bar-narrow').click();
  await until(
    'it goes wide',
    () => narrow(page),
    (x) => !x,
  );
  await again(page);
  assert.equal(await narrow(page), false);
  assert.deepEqual(errors, []);
});

/** Another device of the same person's: a browser with nothing of its own yet. */
async function elsewhere(desk, options = { viewport: { width: 1440, height: 900 } }) {
  const page = await (await desk.page.context().browser().newContext(options)).newPage();
  await page.goto(`${desk.base}/login?rd=/`);
  await group(page, 'g1').waitFor();
  return page;
}
const kept = async (desk) =>
  (await (await desk.page.request.get(`${desk.base}/desk/api/state`)).json()).settings.folded || {};

test('another device shows the same groups folded and the same side bar, and changes only what it changes', async (t) => {
  const desk = await withGroups(t),
    { page, errors } = desk;
  const other = await elsewhere(desk);
  assert.equal(await open(other), 'true,true');
  await group(page, 'g1').click();
  await page.locator('.bar-narrow').click();
  await until(
    'the account has both',
    () => kept(desk),
    (f) => f.groups?.join() === 'g1' && f.narrow === true,
  );
  // The other one was open all along and hasn't heard of it: what it folds is added.
  await group(other, 'g2').click();
  await until(
    'both are folded',
    () => kept(desk),
    (f) => f.groups?.join() === 'g1,g2',
  );
  const third = await elsewhere(desk);
  assert.equal(await open(third), 'false,false');
  assert.equal(await narrow(third), true);
  await again(page);
  assert.equal(await open(page), 'false,false');
  // A small window has a bar of its own, which leaves the others' be.
  const small = await elsewhere(desk, { viewport: { width: 900, height: 700 } });
  assert.equal(await open(small), 'false,false');
  await small.locator('.bar-narrow').click();
  await until(
    'it goes wide',
    () => narrow(small),
    (x) => !x,
  );
  await group(small, 'g1').click();
  await until(
    'the group opens for all',
    () => kept(desk),
    (f) => f.groups?.join() === 'g2',
  );
  assert.equal((await kept(desk)).narrow, true);
  assert.deepEqual(errors, []);
});

test('what this device had folded before the account kept it stays, and goes along with the first change', async (t) => {
  const desk = await withGroups(t),
    { page, errors } = desk;
  await page.evaluate(() => {
    localStorage.setItem('hetu-desk:groups', '["g1"]');
    localStorage.setItem('hetu-desk:side', 'true');
  });
  await again(page);
  assert.equal(await open(page), 'false,true');
  assert.equal(await narrow(page), true);
  assert.deepEqual(await kept(desk), {});
  await group(page, 'g2').click();
  await until(
    'the account has both',
    () => kept(desk),
    (f) => f.groups?.join() === 'g1,g2',
  );
  assert.deepEqual(errors, []);
});

test('what couldn’t be saved goes along with the next change', async (t) => {
  const desk = await withGroups(t),
    { page } = desk;
  await page.route('**/desk/api/settings', (r) => r.abort());
  const failed = page.waitForEvent('requestfailed');
  await group(page, 'g1').click();
  await failed;
  assert.equal(await open(page), 'false,true');
  await page.unroute('**/desk/api/settings');
  await page.locator('.bar-narrow').click();
  await until(
    'both are saved',
    () => kept(desk),
    (f) => f.groups?.join() === 'g1' && f.narrow === true,
  );
});

test('the narrow side bar has no scrollbar, which would cut off its icons, and still scrolls', async (t) => {
  const { page } = await withGroups(t, { viewport: { width: 900, height: 420 } });
  assert.equal(await narrow(page), true);
  const list = await page.locator('.tab-list').evaluate((x) => {
    x.scrollTop = 9999;
    return { bar: getComputedStyle(x).scrollbarWidth, top: x.scrollTop };
  });
  assert.equal(list.bar, 'none');
  assert.ok(list.top > 0, 'it scrolls');
});

test('on a small window the side bar starts narrow, until it’s made wide', async (t) => {
  const { page, errors } = await withGroups(t, { viewport: { width: 900, height: 700 } });
  assert.equal(await narrow(page), true);
  await page.locator('.bar-narrow').click();
  await until(
    'it goes wide',
    () => narrow(page),
    (x) => !x,
  );
  await again(page);
  assert.equal(await narrow(page), false);
  assert.deepEqual(errors, []);
});

test('a collapsed card and an opened stack are as they were after a reload', async (t) => {
  const { page, errors, saved } = await withGroups(t);
  await tab(page, 'one').click();
  await card(page, 'loose').waitFor();
  const step = () => card(page, 'loose').getAttribute('data-fold');
  const was = await step();
  await card(page, 'loose').locator('[data-act="fold"]').first().click();
  const now = await until('it collapses', step, (x) => x !== was);
  const pane = async (id) => (await saved('one')).layout.panes.find((p) => p.id === id);
  await until(
    'that’s saved',
    () => pane('loose'),
    (p) => p.collapsed,
  );
  const stackSays = () => card(page, 'stack').locator('[data-act="folder"]').first().getAttribute('title');
  assert.equal(await stackSays(), 'Open the stack');
  await card(page, 'stack').locator('[data-act="folder"]').first().click();
  await until(
    'the stack is saved as open',
    () => pane('stack'),
    (p) => p.open,
  );
  const opened = await stackSays();
  assert.notEqual(opened, 'Open the stack');
  await page.reload();
  await card(page, 'in').waitFor();
  assert.equal(await step(), now);
  assert.equal(await stackSays(), opened);
  assert.deepEqual(errors, []);
});

test('a board an agent made is new until it’s opened, on any device; in the narrow bar letters stand for groups', async (t) => {
  const desk = await withGroups(t, { ai: true }),
    { page, errors } = desk,
    id = (await desk.agent('board_make', { name: 'From Claude' })).board.id,
    mark = (p) => p.locator(`.tab[data-board="${id}"] .tab-new`).count();
  await tab(page, id).waitFor({ timeout: 15_000 });
  assert.equal(await mark(page), 1);
  const other = await elsewhere(desk);
  assert.equal(await mark(other), 1, 'a device that sees it for the first time');
  await tab(other, id).click();
  await until(
    'its mark goes',
    () => mark(other),
    (n) => n === 0,
  );
  await until(
    'the account knows',
    async () => {
      await again(page);
      return mark(page);
    },
    (n) => n === 0,
  );
  await page.locator('.bar-narrow').click();
  await until('it goes narrow', () => narrow(page), Boolean);
  assert.equal(await group(page, 'g1').locator('.tab-letters').innerText(), 'Fi');
  assert.equal(await tab(page, id).innerText(), 'FC');
  assert.deepEqual(errors, []);
});
