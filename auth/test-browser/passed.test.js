// A Style card's pictures by its image cord (desk/cards/passed-view.js): on a Picture card, a Semantic card and a Video card.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const { SHOTS: shots, REFS: refs } = process.env;
const shot = (page, name) =>
  shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null;
const OFFERS = [
  { engine: 'model', id: 'gemma4', name: 'gemma4:26b', away: false, plan: false },
  { engine: 'picture', id: 'draw', name: 'FLUX.2 klein', away: false, plan: false, joins: 3 },
];
const cord = (to, more = {}) => ({ from: 'st', out: 'image', to, in: 'image', ...more });
const BOARD = {
  camera: { x: 40, y: 90, scale: 0.75 },
  panes: [
    { id: 'st', app: 'style', title: 'Red', x: 0, y: 0, w: 480, h: 552 },
    { id: 'pic', app: 'paint', title: 'Red, side view', x: 576, y: 0, w: 504, h: 528 },
    { id: 'two', app: 'paint', title: 'Red in the rain', x: 1152, y: 0, w: 504, h: 528 },
    { id: 'slim', app: 'paint', title: 'Narrow', x: 1728, y: 0, w: 240, h: 528 },
    { id: 'sees', app: 'ai', title: 'Reads the pictures', x: 576, y: 600, w: 408, h: 360 },
    { id: 'clip', app: 'shot', title: 'Red turns round', x: 1152, y: 600, w: 504, h: 456 },
  ],
  cables: [
    cord('pic'),
    cord('two', { nth: 2, as: 'Red' }),
    { from: 'pic', out: 'image', to: 'two', in: 'image', nth: 1 },
    cord('slim'),
    cord('sees'),
    cord('clip'),
    { from: 'st', out: 'style', to: 'slim', in: 'style' },
  ],
};
/** The smallest picture a page can read and shrink. */
const DOT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const files = (n) =>
  Array.from({ length: n }, (_, i) =>
    refs ? path.join(refs, `ref${(i % 5) + 1}.jpg`) : { name: `${i}.png`, mimeType: 'image/png', buffer: DOT },
  );

test('a style’s pictures show where they’re plugged in, as many as go along', async (t) => {
  const d = await openWithMac(t, [['film', 'Dream film', BOARD]], {
      env: () => ({ ANTHROPIC_API_KEY: 'not-a-key', GEMINI_API_KEY: 'not-a-key' }),
      viewport: { width: 1560, height: 900 },
    }),
    { page } = d;
  await d.back(OFFERS);
  await page.reload();
  await tab(page, 'film').click();
  await shot(page, '0-empty');
  const { computers } = await (await page.request.get(`${d.base}/desk/api/computers`)).json(),
    mine = (id) => `${computers[0].id}/${id}`;
  const tiles = (id) => card(page, id).locator('.paint-passed .card-thumb');
  await card(page, 'st').locator('input[type=file]').setInputFiles(files(5));
  await until(
    'the Picture card shows all five',
    () => tiles('pic').count(),
    (n) => n === 5,
  );
  assert.equal(await card(page, 'pic').locator('.paint-passed .unsent').count(), 0);
  await until(
    'the Semantic card says how many it sends',
    () => card(page, 'sees').locator('.ai-looks').allInnerTexts(),
    (x) => /sends the 5 pictures plugged in here to Anthropic\./.test(x.join(' ')),
  );
  await until(
    'the Video card offers each',
    () => card(page, 'clip').locator('.shot-offered').count(),
    (n) => n === 5,
  );
  await tiles('two').nth(1).locator('button').first().click();
  assert.match(await card(page, 'two').locator('textarea').first().inputValue(), /Red 2/);
  await shot(page, '1-light');
  await card(page, 'clip').locator('.shot-offered button').first().click();
  await until(
    'one that was used is in the clip and not offered any more',
    () => card(page, 'clip').locator('.shot-offered').count(),
    (n) => n === 4,
  );
  const set = async (id, who, which, model) => {
    if (!(await card(page, id).locator('.card-more:visible').count()))
      await card(page, id).locator('.ai-mind').first().click();
    await card(page, id).locator(`select[aria-label="${who}"]:visible`).selectOption('client');
    await card(page, id).locator(`select[aria-label="${which}"]:visible`).selectOption(model);
    await card(page, id).locator('.ai-mind').first().click();
  };
  await set('two', 'Who makes it', 'Model', mine('draw'));
  await until(
    'a maker with less room gets the first ones',
    () => card(page, 'two').locator('.paint-under small').innerText(),
    (x) => x === 'First 2 of 5',
  );
  assert.equal(await card(page, 'two').locator('.paint-passed .unsent').count(), 3);
  await set('sees', 'Who answers', 'Model', mine('gemma4'));
  await until(
    'a model on a computer looks at one',
    () => card(page, 'sees').locator('.ai-looks').allInnerTexts(),
    (x) => /sends the first of the 5 pictures/.test(x.join(' ')),
  );
  await shot(page, '2-less-room');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, '3-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await card(page, 'pic').locator('.paint-passed .paint-only').click();
  await until(
    'for their style only',
    () => card(page, 'pic').locator('.paint-under small').first().innerText(),
    (x) => x === 'Style only',
  );
  await shot(page, '4-style-only');
  assert.deepEqual(d.errors, []);
});
