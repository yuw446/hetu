// The desk itself, opened and used in a real browser: npm run test:desk. The other tests barely run desk.js, so a slip there that
// keeps the desk from starting shows only here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const filter = (id, x, y) => ({ id, app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x, y, w: 336, h: 288 });
const MAIN = [
  'main',
  'Main',
  {
    panes: [slider('one', 0, 0), slider('two', 0, 240), filter('hue', 480, 0)],
    cables: [{ from: 'one', out: 'level', to: 'hue', in: 'amount' }],
  },
];

test('the desk opens, and a card that’s moved is there after a reload', async (t) => {
  const { page, errors, saved } = await openDesk(t, [MAIN]);
  await tab(page, 'main').click();
  await card(page, 'hue').waitFor();
  assert.equal(await page.locator('.pane').count(), 3);
  const was = (await saved('main')).layout.panes.find((p) => p.id === 'two'),
    from = await middle(card(page, 'two').locator('.pane-bar .title').first());
  await drag(page, from, { x: from.x + 40, y: from.y + 200 });
  const now = await until(
    'the move is saved',
    async () => (await saved('main')).layout.panes.find((p) => p.id === 'two'),
    (p) => p.y > was.y + 100,
  );
  await page.reload();
  await card(page, 'two').waitFor();
  assert.deepEqual(
    (await saved('main')).layout.panes.find((p) => p.id === 'two'),
    now,
  );
  assert.deepEqual(errors, []);
});

test('a cord can be plugged in, and undone', async (t) => {
  const { page, errors, saved } = await openDesk(t, [MAIN]);
  await tab(page, 'main').click();
  await card(page, 'hue').waitFor();
  const cords = async () => (await saved('main')).layout.cables.map((c) => `${c.from}.${c.out}>${c.to}.${c.in}`);
  assert.deepEqual(await cords(), ['one.level>hue.amount']);
  await drag(
    page,
    await middle(card(page, 'two').locator('.port[data-side="out"]').first()),
    await middle(card(page, 'hue').locator('.port[data-port="amount"]').first()),
  );
  await until('the cord is saved', cords, (c) => c.includes('two.level>hue.amount'));
  await page.mouse.click(1000, 800);
  await page.keyboard.press('Control+z');
  await until('undo takes it back', cords, (c) => c.join() === 'one.level>hue.amount');
  assert.deepEqual(errors, []);
});

test('back and forward go between boards, and signing out ends it', async (t) => {
  const { page, base, errors } = await openDesk(t, [MAIN, ['other', 'Other', { panes: [slider('three', 0, 0)] }]]);
  const on = () => page.locator('.tabs [aria-current="page"]').first().getAttribute('data-board');
  await tab(page, 'main').click();
  await card(page, 'hue').waitFor();
  await tab(page, 'other').click();
  await card(page, 'three').waitFor();
  await page.keyboard.press('Control+[');
  await until('back', on, (x) => x === 'main');
  await page.keyboard.press('Control+]');
  await until('and on', on, (x) => x === 'other');
  assert.deepEqual(errors, []);
  await page.evaluate(() => fetch('/logout', { method: 'POST' }));
  await page.goto(base);
  assert.equal(await page.locator('.pane').count(), 0);
});

// Each kind of card loads parts of its own, so one of each stands on a board here. A new kind that needs nothing set up belongs in this list.
const KINDS = [
  'camera',
  'screen',
  'media',
  'mic',
  'slider',
  'wave',
  'range',
  'filter',
  'capture',
  'lights',
  'records',
  'pd',
  'piano',
  'osc',
  'env',
  'tone',
  'scope',
  'ai',
  'paint',
  'ask',
  'route',
  'loop',
  'chain',
  'button',
  'timer',
  'hook',
  'send',
  'pads',
  'sample',
  'browser',
  'key',
  'system',
  'happen',
  'act',
  'note',
  'file',
];

test('every kind of card opens without breaking the desk', async (t) => {
  const panes = KINDS.map((app, i) => ({
    id: `k${i}`,
    app,
    x: (i % 7) * 528,
    y: Math.floor(i / 7) * 480,
    w: 480,
    h: 432,
    ...(app === 'filter' ? { filter: { kind: 'hue', amount: 0.4 } } : {}),
    ...(app === 'system' ? { shows: 'performance' } : {}),
  }));
  const { page, errors } = await openDesk(t, [['kinds', 'Kinds', { panes, camera: { x: 20, y: 80, scale: 0.5 } }]], {
    viewport: { width: 2200, height: 1600 },
  }); // large enough to draw them all: far away they’re only shapes
  await tab(page, 'kinds').click();
  await until(
    'they are all there',
    () => page.locator('.pane').count(),
    (n) => n === KINDS.length,
  );
  assert.equal(await page.locator('.stage.far-off').count(), 0, 'near enough for what’s in them');
  // What comes last, each from a part of its own.
  for (const text of ['Add a row', 'What should it do?', 'Every hour', 'Plug a number or a sound', 'Type an address'])
    await page.locator(`.pane :text("${text}"), .pane [placeholder*="${text}"]`).first().waitFor({ state: 'attached' });
  assert.deepEqual(errors, []);
});
