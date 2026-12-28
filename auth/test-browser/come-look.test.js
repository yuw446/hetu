// Someone asks Fran to come and look (desk/agents/come-look.js): Go and back, not now, and the small button it folds to. A friend's page is in friends.test.js. SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const slider = (id, name, x, y) => ({ id, app: 'slider', name, value: 0.5, x, y, w: 288, h: 168 });
const BOARDS = [
  ['near', 'Garden', { panes: [slider('hue', 'Hue', 0, 0), slider('warm', 'Warmth', 336, 0)], cables: [] }],
  [
    'far',
    'Night lights',
    { panes: [slider('there', 'Dimmer', 4000, 3000), slider('low', 'Low', 9000, 0)], cables: [] },
  ],
];
const setUp = async (t, options = {}) => {
  const desk = await openDesk(t, BOARDS, { ai: true, scale: 2, ...options }),
    { page } = desk,
    bar = page.locator('.tour.look');
  await tab(page, 'near').click();
  await card(page, 'hue').waitFor();
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
  };
  /** Ask as an AI does, and wait until its buttons take a press. */
  const asks = async (args) => {
    const r = await desk.agent('view_ask', args);
    assert.equal(r.state, 'waiting', JSON.stringify(r));
    await bar.getByText(args.why).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(700);
    return r.ask;
  };
  const state = async (ask) => (await desk.agent('view_ask', { ask })).state;
  return { ...desk, bar, shot, asks, state };
};
const view = (page) => page.locator('.world').evaluate((n) => n.style.transform);

test('Go leads to a card on another board, and one press back to where the view was', async (t) => {
  const { page, errors, bar, shot, asks, state } = await setUp(t),
    before = await view(page);
  const ask = await asks({ cards: ['there'], why: 'The new dimmer is ready to try' });
  await bar.getByText('asks you to look at “Dimmer”').waitFor();
  assert.equal(await view(page), before, 'nothing moves by itself');
  await shot('asked');
  await bar.getByRole('button', { name: 'Go' }).click();
  await page.locator('.pane[data-id="there"].toured').waitFor();
  await bar.getByRole('button', { name: 'Back to where you were' }).waitFor();
  assert.equal(await state(ask), 'went');
  await shot('there');
  await page.waitForTimeout(700); // as after a question, it takes no press right after it changes
  await bar.getByRole('button', { name: 'Back to where you were' }).click();
  await card(page, 'hue').waitFor();
  await until(
    'the view is as it was',
    () => view(page),
    (x) => x === before,
  );
  assert.equal(await page.locator('.toured').count(), 0);
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('several wait their turn, not now ends one, and a part of a board sets the zoom', async (t) => {
  const { page, errors, bar, shot, asks, state, agent } = await setUp(t),
    one = await asks({ cards: ['hue', 'warm'], why: 'Which of these two do you like?' });
  await agent('view_ask', { board: 'far', shows: { x: 3900, y: 2900, width: 2400, height: 1800 }, why: 'All of it' });
  await bar.getByText('1 more waiting').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await shot('several');
  await bar.getByRole('button', { name: 'Not now' }).click();
  await bar.getByText('a part of “Night lights”').waitFor();
  assert.equal(await state(one), 'not now');
  await page.waitForTimeout(700);
  await bar.getByRole('button', { name: 'Go' }).click();
  await bar.getByRole('button', { name: 'Back to where you were' }).waitFor();
  const [stage, there] = [await page.locator('.stage').boundingBox(), await card(page, 'there').boundingBox()];
  const zoom = there.width / 288;
  assert.ok(zoom > 0.2 && zoom < 0.5, `${zoom}`);
  assert.ok(there.x > stage.x && there.y > stage.y && there.x < stage.x + stage.width / 3, JSON.stringify(there));
  await shot('part');
  assert.deepEqual(errors, []);
});

test('left alone it folds to a small button, and goes when it’s taken back', async (t) => {
  const { page, errors, bar, shot, asks, agent } = await setUp(t),
    ask = await asks({ cards: ['warm'], why: 'It’s ready' });
  const small = bar.getByRole('button', { name: '1 to look at' });
  await small.waitFor({ timeout: 25_000 });
  await shot('small');
  // Another in its place, as a friend's newer one: the words change, and it stays small.
  const url = '**/desk/api/changes*';
  let heard = 0;
  await page.route(url, async (route) => {
    const r = await route.fetch(),
      body = await r.json();
    for (const x of body.looks || []) x.why = 'It’s ready now';
    await route.fulfill({ response: r, json: body });
    heard++;
  });
  await until(
    'the desk looked again',
    () => heard,
    (x) => x > 0,
  );
  await page.waitForTimeout(500);
  assert.ok(await small.isVisible());
  await small.click();
  await bar.getByText('It’s ready now').waitFor();
  await bar.getByRole('button', { name: 'Go' }).waitFor();
  await agent('view_ask', { ask, take_back: true });
  await bar.waitFor({ state: 'hidden', timeout: 15_000 });
  assert.deepEqual(errors, []);
});

test('on a phone', async (t) => {
  const { page, errors, bar, shot, asks } = await setUp(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await asks({ cards: ['there'], why: 'The new dimmer is ready, and it goes down much further than the old one did' });
  await shot('phone');
  const box = await bar.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  await bar.getByRole('button', { name: 'Go' }).click();
  await bar.getByRole('button', { name: 'Back to where you were' }).waitFor();
  await shot('phone-there');
  assert.deepEqual(errors, []);
});
