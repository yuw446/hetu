// The + panel (desk/cards/adding.js, library.css) and finding a board (desk/cards/finding.js): how much they show at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { BOARDS } from './rows.js';

const open = async (page) => {
  await page.locator('.add').click();
  await page.locator('.panel li button').first().waitFor();
  await page.locator('.panel').evaluate((p) => Promise.all(p.getAnimations().map((a) => a.finished))); // it grows into place
};
const boxes = (page) =>
  page
    .locator('.panel li button')
    .evaluateAll((all) =>
      all
        .filter((b) => b.checkVisibility())
        .map((b) => ({ name: b.querySelector('.name').textContent, high: b.offsetHeight, left: b.offsetLeft })),
    );

test('the + panel has even rows, two cards to a row, and stays clear of the icons at the top right', async (t) => {
  const { page, errors } = await openDesk(t, BOARDS, { ai: true });
  await open(page);
  const all = await boxes(page);
  assert.ok(all.length > 20);
  assert.deepEqual(
    all.filter((b) => b.high !== 28),
    [],
  );
  assert.equal(new Set(all.map((b) => b.left)).size, 2);
  assert.ok((await page.locator('.panel').evaluate((p) => p.offsetTop)) >= 56, 'it’s under the icons');

  // What a card does stands at the foot, and nothing moves for it.
  const foot = page.locator('.panel-foot'),
    says = page.locator('.panel-says'),
    before = await foot.boundingBox();
  assert.equal(await says.isVisible(), false);
  const button = page.locator('.panel li button', { hasText: 'Semantic' }).first();
  await button.hover();
  assert.equal(await says.innerText(), 'Works on what you plug in');
  assert.equal(await button.getAttribute('aria-description'), 'Works on what you plug in');
  assert.deepEqual(await foot.boundingBox(), before);
  await page.locator('.panel-search').hover();
  assert.ok(await page.getByText('Choose its cards').isVisible());
  assert.deepEqual(errors, []);
});

test('with a finger, what a card does stands whole under its name', async (t) => {
  const { page, browser, base } = await openDesk(t, BOARDS, { ai: true });
  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
    storageState: await page.context().storageState(),
  });
  const ipad = await context.newPage();
  await ipad.goto(base);
  await open(ipad);
  assert.deepEqual(
    (await boxes(ipad)).filter((b) => b.high < 40),
    [],
  );
  const cut = await ipad
    .locator('.panel .host')
    .evaluateAll((all) => all.filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent));
  assert.deepEqual(cut, []);
  assert.ok((await ipad.locator('.panel').evaluate((p) => p.offsetTop)) >= 56, 'it’s under the icons');
});

test('Find a board has close rows, each with when the board changed', async (t) => {
  const { page } = await openDesk(
    t,
    Array.from({ length: 14 }, (_, i) => [`b${i}`, `Board ${i}`, { panes: [] }]),
    {},
  );
  await page.locator('.tab-find').first().click();
  const rows = page.locator('.search-list li');
  await rows.first().waitFor();
  assert.ok((await rows.evaluateAll((all) => all.map((r) => r.offsetHeight))).every((h) => h === 28));
  const times = await page.locator('.search-when').allInnerTexts();
  assert.equal(times.length, await rows.count());
  assert.equal(times.filter((x) => x === 'Open now').length, 1);
  assert.ok(times.every(Boolean));
});
