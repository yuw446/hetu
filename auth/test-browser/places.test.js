// Drawing on the Picture boxes card (desk/cards/places.js): with the mouse, the keys and a finger, kept in the board and undone with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { until as untilSo } from './use.js';

const until = (ask) => untilSo(String(ask), ask, Boolean);

/** Where the picture is, once the card has come to rest. */
async function resting(page) {
  let was = '';
  const paper = page.locator('.places-paper');
  await paper.waitFor();
  for (;;) {
    const r = await paper.boundingBox(),
      now = JSON.stringify(r);
    if (now === was) return r;
    was = now;
    await page.waitForTimeout(300);
  }
}
const layout = (more = {}) => ({
  panes: [{ id: 'bx', app: 'places', x: 0, y: 0, w: 624, h: 432, ...more }],
  deck: ['bx'],
  camera: { x: 40, y: 90, scale: 1 },
});
const boxesOf = async (w) => (await w.saved('b1')).layout.panes[0].boxes || [];

test('a drag draws a box, moves it and sizes it; its words are typed beside it, and undo has it all', async (t) => {
  const w = await openDesk(t, [['b1', 'Boxes', layout()]]),
    { page } = w;
  await page.goto(`${w.base}/?board=b1`);
  const r = await resting(page),
    at = ([y, x]) => [r.x + (r.width * x) / 1000, r.y + (r.height * y) / 1000];
  const drag = async (a, b) => {
    await page.mouse.move(...at(a));
    await page.mouse.down();
    await page.mouse.move(...at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
    await page.mouse.move(...at(b));
    await page.mouse.up();
  };
  const near = (box, want) => box?.every((n, i) => Math.abs(n - want[i]) <= 6);
  await drag([200, 200], [500, 600]);
  await page.keyboard.type('Moon'); // a new box's name is where the caret is
  await page.getByLabel('What goes here').fill('Full and pale');
  await until(async () => (await boxesOf(w))[0]?.words === 'Full and pale');
  const [first] = await boxesOf(w);
  assert.equal(first.name, 'Moon');
  assert.ok(near(first.box, [200, 200, 500, 600]), String(first.box));
  await drag([350, 400], [450, 500]);
  await until(async () => near((await boxesOf(w))[0].box, [300, 300, 600, 700]));
  await drag([600, 700], [800, 900]);
  await until(async () => near((await boxesOf(w))[0].box, [300, 300, 800, 900]));
  // With nothing chosen there's nothing to fill in; its row brings that back.
  const words = page.getByLabel('What goes here');
  await page.mouse.click(...at([50, 950]));
  await words.waitFor({ state: 'hidden' });
  await page.locator('.places-list button').click();
  await words.waitFor({ state: 'visible' });
  await page.waitForTimeout(1100); // what comes within a second is one step with it
  await page.locator('.places-tag').focus();
  await page.keyboard.press('Delete');
  await until(async () => !(await boxesOf(w)).length);
  await page.keyboard.press('ControlOrMeta+z');
  await until(async () => (await boxesOf(w))[0]?.name === 'Moon');
  assert.deepEqual(w.errors, []);
});

test('on a phone the picture is wide enough to draw on by touch, and what’s taken out shows', async (t) => {
  const out = { box: [500, 500, 900, 900], what: 'goes', name: 'Tree' },
    w = await openDesk(t, [['b1', 'Boxes', layout({ boxes: [out] })]]),
    ctx = await w.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    page = await ctx.newPage();
  await page.goto(`${w.base}/login?rd=/`);
  await page.goto(`${w.base}/?board=b1`);
  await page.locator('.places-box.places-out').waitFor();
  const r = await resting(page);
  assert.ok(r.width >= 180, `${r.width}px wide`);
  const cdp = await ctx.newCDPSession(page),
    touch = (type, y, x) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: r.x + (r.width * x) / 1000, y: r.y + (r.height * y) / 1000 }],
      });
  await touch('touchStart', 100, 100);
  for (const n of [200, 300, 400]) await touch('touchMove', n, n);
  await touch('touchEnd');
  await until(async () => (await boxesOf(w)).length === 2);
  // A finger's press on Add makes a box too, and doesn't bring up the keyboard over the picture.
  const name = page.getByLabel('Name', { exact: true });
  await page.waitForTimeout(1000); // the browser makes no click of a tap that comes right after a swipe
  await page.getByRole('button', { name: 'Add a box' }).tap();
  await until(async () => (await boxesOf(w)).length === 3);
  assert.equal(await name.evaluate((n) => n === document.activeElement), false);
});
