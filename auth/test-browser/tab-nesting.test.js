// Groups of boards in other groups (desk/boards/tab-tree.js): by the menu, with a mouse, a finger and the keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab } from './use.js';

const slider = (id) => ({ id, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 }),
  BOARDS = ['one', 'two', 'three', 'four', 'five'].map((id) => [id, id, { panes: [slider(`${id}-s`)] }]),
  g = (id, name, ...boards) => ({ id, name, boards }),
  APART = [g('g1', 'First', 'one', 'two'), g('g2', 'Second', 'three'), g('g3', 'Third', 'four')],
  NESTED = [g('g1', 'First', 'one', 'two', 'g3'), g('g2', 'Second', 'three'), g('g3', 'Third', 'four')],
  order = ['desk', 'g1', 'g2', 'five'];
const head = (page, id) => page.locator(`[data-group="${id}"]`),
  /** What the bar holds from the top: a folded group is g1, an open one g1(...). */
  shown = (page) =>
    page.evaluate(() => {
      const of = (list) =>
        [...list.children]
          .filter((x) => !x.matches('.tab-gone, .lifted'))
          .flatMap((x) => {
            const rows = x.matches('.tab-set') && x.querySelector('.tab-rows');
            return rows
              ? `${x.dataset.set}(${of(rows)})`
              : x.dataset.set || x.dataset.board || x.querySelector('[data-board]')?.dataset.board || [];
          })
          .join(' ');
      return of(document.querySelector('.tab-list'));
    });
async function withGroups(t, groups, more = {}, folded = []) {
  const desk = await openDesk(t, BOARDS),
    put = (data) => desk.page.request.put(`${desk.base}/desk/api/settings`, { headers: { origin: desk.base }, data });
  assert.equal((await put({ tabs: { top: false, groups, order, ...more } })).status(), 200);
  if (folded.length) await put({ folded: { groups: Object.fromEntries(folded.map((id) => [id, true])) } });
  await desk.page.reload();
  await head(desk.page, 'g1').waitFor();
  return desk;
}
async function becomes(page, want) {
  await page.waitForTimeout(350);
  assert.equal(await shown(page), want);
}
/** Carry a group to a part of the way down another row. */
async function carry(page, from, to, part = 0.5) {
  const a = await head(page, from).boundingBox();
  await page.mouse.move(a.x + 60, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + a.height / 2 + 6, { steps: 2 });
  await page.waitForTimeout(250);
  const b = await head(page, to).boundingBox(); // what's in hand left its place, so the rest moved up
  await page.mouse.move(b.x + 60, b.y + b.height * part, { steps: 12 });
}
async function choose(page, id, ...items) {
  await head(page, id).click({ button: 'right' });
  for (const name of items) await page.locator('.ctx-item', { hasText: name }).last().click();
}

test('a group is put in another by its menu, stays there, and comes out by the menu and by Undo', async (t) => {
  const { page, errors } = await withGroups(t, APART, { order: ['desk', 'g1', 'g2', 'g3', 'five'] });
  await choose(page, 'g3', /^Group›?$/, /^First$/);
  await becomes(page, 'desk g1(one two g3(four)) g2(three) five');
  await page.reload();
  await head(page, 'g3').waitFor();
  assert.equal(await shown(page), 'desk g1(one two g3(four)) g2(three) five');
  // Folded, the outer group stands for all in it, and says which board is open.
  await tab(page, 'four').click();
  await page.waitForTimeout(400);
  await head(page, 'g1').click();
  await becomes(page, 'desk g1 g2(three) five');
  assert.match(await head(page, 'g1').innerText(), /First \/ four\s*3/);
  await head(page, 'g1').click();
  await page.waitForTimeout(300);
  // Its menu doesn't offer itself, nor what's in it.
  await head(page, 'g1').click({ button: 'right' });
  await page.locator('.ctx-item', { hasText: /^Group›?$/ }).click();
  assert.deepEqual(await page.locator('.ctx').last().locator('.ctx-item').allInnerTexts(), ['Second', 'New group…']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await choose(page, 'g3', /^Group›?$/, /^Take out of First$/);
  await becomes(page, 'desk g1(one two) g3(four) g2(three) five');
  await page.locator('.stage').click({ position: { x: 700, y: 500 } });
  await page.keyboard.press('ControlOrMeta+z');
  await becomes(page, 'desk g1(one two g3(four)) g2(three) five');
  await choose(page, 'g1', /^Ungroup/);
  await becomes(page, 'desk one two g3(four) g2(three) five');
  assert.deepEqual(errors, []);
});

test('a group is dragged into a folded group, into an open one and out', async (t) => {
  const { page, errors } = await withGroups(t, NESTED, {}, ['g1', 'g2', 'g3']);
  assert.equal(await shown(page), 'desk g1 g2 five');
  await carry(page, 'g2', 'g1');
  await page.mouse.up();
  await becomes(page, 'desk g1 five');
  await head(page, 'g1').click();
  await becomes(page, 'desk g1(one two g3 g2) five');
  // Held still over a folded group, that opens. Escape puts it all back.
  await carry(page, 'g2', 'g3');
  await page.waitForTimeout(800);
  assert.match(await shown(page), /g3\(/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await becomes(page, 'desk g1(one two g3 g2) five');
  await carry(page, 'g2', 'g1', 0.1);
  await page.mouse.up();
  await becomes(page, 'desk g2 g1(one two g3) five');
  assert.deepEqual(errors, []);
});

test('Alt and the arrows take a group into another and out', async (t) => {
  const { page, errors } = await withGroups(t, NESTED);
  await head(page, 'g2').focus();
  for (const want of [
    'g1(one two g3(four) g2(three))',
    'g1(one two g3(four g2(three)))',
    'g1(one two g3(g2(three) four))',
    'g1(one two g2(three) g3(four))',
  ]) {
    await page.keyboard.press('Alt+ArrowUp');
    await becomes(page, `desk ${want} five`);
  }
  assert.equal(await page.evaluate(() => document.activeElement.dataset.group), 'g2');
  assert.deepEqual(errors, []);
});

test('along the top a group in a group is a menu in its menu, and one let go on it goes in', async (t) => {
  const { page, errors } = await withGroups(t, NESTED, { top: true });
  await head(page, 'g1').click();
  await page.getByRole('menuitem', { name: 'Third' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'four' }).click();
  await page.waitForTimeout(400);
  assert.match(await head(page, 'g1').innerText(), /First \/ four/);
  await carry(page, 'g2', 'g1');
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(400);
  assert.equal(await head(page, 'g2').count(), 0);
  assert.match(await head(page, 'g1').innerText(), /4$/);
  assert.deepEqual(errors, []);
});

test('on a phone a finger’s hold carries a group into another', async (t) => {
  const {
    page: desktop,
    base,
    errors,
  } = await withGroups(t, APART, { order: ['desk', 'g2', 'g1', 'g3', 'five'] }, ['g1', 'g2', 'g3']);
  const context = await desktop
      .context()
      .browser()
      .newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/login?rd=/`);
  await page.locator('.tab-now').tap();
  await becomes(page, 'desk g2 g1 g3 five');
  const cdp = await context.newCDPSession(page),
    touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }),
    a = await head(page, 'g2').boundingBox(),
    b = await head(page, 'g1').boundingBox(),
    y0 = a.y + a.height / 2,
    y1 = b.y + b.height / 2 + 44; // what's in hand is above the finger
  await touch('touchStart', 120, y0);
  await page.waitForTimeout(450);
  for (let i = 1; i <= 15; i++) await touch('touchMove', 120, y0 + ((y1 - y0) * i) / 15);
  await page.waitForTimeout(100);
  await touch('touchEnd');
  await becomes(page, 'desk g1 g3 five');
  assert.match(await head(page, 'g1').innerText(), /3$/);
  assert.deepEqual(errors, []);
});

test('in the narrow bar the mark and the groups are evenly apart, and all letters stand on one line, three groups deep too', async (t) => {
  const deep = [
      g('g1', 'First', 'one', 'g3'),
      g('g2', 'Second', 'two'),
      g('g3', 'Third', 'three', 'g4'),
      g('g4', 'Fourth', 'four'),
    ],
    { page, errors } = await withGroups(t, deep, { order: ['g1', 'g2', 'desk', 'five'] });
  await page.locator('.bar-narrow').click();
  await page.waitForFunction(() => document.body.matches('.side.narrow') && !document.body.matches('.folding'));
  const { gaps, middles } = await page.evaluate(() => {
    const box = (x) => x.getBoundingClientRect(),
      rows = [document.querySelector('.bar .mark'), ...document.querySelectorAll('.tab-list > .tab-set')],
      letters = [...document.querySelectorAll('.tab-list .tab-letters')].filter((x) => x.getClientRects().length);
    return {
      gaps: rows.slice(1).map((x, i) => Math.round(box(x).top - box(rows[i]).bottom)),
      middles: letters.map((x) => Math.round(box(x).left + box(x).width / 2)),
    };
  });
  assert.deepEqual(gaps, [8, 8]);
  assert.ok(middles.length >= 10, String(middles));
  assert.deepEqual([...new Set(middles)], [26]);
  assert.deepEqual(errors, []);
});
