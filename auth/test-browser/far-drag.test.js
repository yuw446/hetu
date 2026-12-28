// Moving the chosen cards while they're only shapes (heldFar in boards/selecting.js, moveCards in cords/tracing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y, more = {}) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168, ...more });
const OTHER = ['other', 'Other', { panes: [slider('there', 0, 0)] }];
async function opened(t, panes, cables = []) {
  const got = await openDesk(t, [['first', 'First', { panes, cables }], OTHER]),
    { page } = got;
  await tab(page, 'first').click();
  await card(page, panes[0].id).waitFor();
  await page.waitForTimeout(500);
  await page.locator('.zoom [aria-label="Show everything"]').evaluate((n) => n.click());
  await page.waitForTimeout(700);
  const level = () => page.locator('.far').getAttribute('data-level');
  return {
    ...got,
    shape: (id) => page.locator(`.far-shapes [data-far="${id}"]`),
    chosen: () =>
      page.locator('.pane.chosen').evaluateAll((all) =>
        all
          .map((n) => n.dataset.id)
          .sort()
          .join(),
      ),
    camera: () => page.locator('.far').evaluate((n) => n.style.transform),
    places: async () =>
      Object.fromEntries((await got.saved('first')).layout.panes.map((p) => [p.id, { x: p.x, y: p.y, in: p.folder }])),
    zoomOut: async (to) => {
      for (let i = 0; i < 12 && (await level()) !== to; i++) {
        await page.keyboard.press('-');
        await page.waitForTimeout(150);
      }
      await until(`level ${to}`, level, (x) => x === to);
      await page.waitForTimeout(500); // it glides there
    },
  };
}
const by = ({ x, y }, dx, dy) => ({ x: x + dx, y: y + dy });

test('far away, a drag on a chosen shape moves all the chosen cards, and one on another moves the view', async (t) => {
  const { page, errors, shape, chosen, camera, places, zoomOut } = await opened(
    t,
    [slider('one', 0, 0), slider('two', 0, 2400), slider('three', 5000, 0)],
    [],
  );
  await zoomOut('1');
  await page.keyboard.down('Shift');
  await shape('one').click();
  await shape('two').click();
  await page.keyboard.up('Shift');
  assert.equal(await chosen(), 'one,two');
  const view = await camera(),
    a = await middle(shape('one'));
  await drag(page, a, by(a, 120, 60));
  const now = await until('they’re kept elsewhere', places, (p) => p.one.x > 0);
  assert.ok(now.one.y > 0);
  assert.deepEqual([now.two.x, now.two.y - 2400], [now.one.x, now.one.y], 'both by as much');
  assert.deepEqual([now.three.x, now.three.y], [5000, 0]);
  assert.equal(await camera(), view, 'the view stays');
  assert.equal(await chosen(), 'one,two', 'and they stay chosen');
  const b = await middle(shape('one'));
  assert.ok(Math.abs(b.x - a.x - 120) < 6 && Math.abs(b.y - a.y - 60) < 6, 'the shape is where it was let go');
  await page.keyboard.press('Control+z');
  await until('one undo puts both back', places, (p) => p.one.x === 0 && p.two.x === 0 && p.two.y === 2400);

  const c = await middle(shape('three'));
  await drag(page, c, by(c, -100, 40));
  assert.equal(await chosen(), '', 'one that isn’t chosen ends the choice');
  assert.notEqual(await camera(), view, 'and moves the view');
  assert.deepEqual((await places()).three, now.three);
  await page.keyboard.down('Shift');
  await shape('three').click();
  await page.keyboard.up('Shift');
  await shape('three').click();
  await until(
    'a press without a drag flies there',
    () => page.locator('.stage.far-off').count(),
    (n) => !n,
  );
  assert.deepEqual(errors, []);
});

test('among groups the chosen cards move by any place between them, also into a stack', async (t) => {
  const { page, errors, shape, chosen, places, zoomOut } = await opened(
    t,
    [
      slider('one', 0, 0),
      slider('two', 1200, 0),
      slider('three', 2400, 0),
      { id: 'pile', app: 'folder', name: 'Pile', x: 5000, y: 2400, w: 600, h: 600 },
      slider('in', 5000, 2400, { folder: 'pile' }),
    ],
    [
      { from: 'one', out: 'level', to: 'two', in: 'level' },
      { from: 'two', out: 'level', to: 'three', in: 'level' },
    ],
  );
  await zoomOut('2');
  const a = await shape('one').boundingBox(),
    b = await shape('two').boundingBox();
  await page.keyboard.down('Shift');
  await drag(page, { x: a.x - 15, y: a.y - 15 }, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  await page.keyboard.up('Shift');
  await until('two of the three', chosen, (x) => x === 'one,two');
  const at = await middle(shape('one'));
  await drag(page, at, by(at, 0, 80));
  const now = await until('they moved', places, (p) => p.one.y > 0);
  assert.equal(now.two.y, now.one.y);
  assert.equal(now.three.y, 0, 'the group’s third stays');

  const from = await middle(shape('one')),
    pile = await middle(shape('pile'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(pile.x, pile.y, { steps: 6 });
  await until(
    'the stack says it takes them',
    () => page.locator('.far-group.taking').count(),
    (n) => n === 1,
  );
  await page.mouse.up();
  await until('they’re in it', places, (p) => p.one.in === 'pile' && p.two.in === 'pile' && !p.three.in);
  await until(
    'and it’s calm again',
    () => page.locator('.far .taking').count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});
