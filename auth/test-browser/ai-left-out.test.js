// What a card's AI or maker won't get of what's plugged in (src/agents/ai-takes.js): said on the card before a run, with a computer that offers some.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openWithMac } from './mac.js';
import { card, tab, until } from './use.js';

const { SHOTS: shots, REFS: refs } = process.env;
const shot = (page, name) =>
  shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null;
const OFFERS = [
  { engine: 'model', id: 'claude-opus', name: 'Claude Opus', sees: true },
  { engine: 'model', id: 'gemma4', name: 'gemma4:26b', away: false, plan: false },
  { engine: 'picture', id: 'draw', name: 'FLUX.2 klein', away: false, plan: false, joins: 3 },
];
const BOARD = {
  camera: { x: 40, y: 90, scale: 0.75 },
  panes: [
    { id: 'st', app: 'style', x: 0, y: 0, w: 480, h: 552 },
    { id: 'plan', app: 'ai', title: 'Reads the pictures', x: 576, y: 0, w: 408, h: 360 },
    { id: 'own', app: 'ai', title: 'Writes a scene', x: 1056, y: 0, w: 408, h: 360 },
    { id: 'slim', app: 'ai', title: 'Narrow', x: 1536, y: 0, w: 240, h: 360 },
    { id: 'pic', app: 'paint', title: 'Red, side view', x: 576, y: 432, w: 408, h: 456 },
  ],
  cables: ['plan', 'own', 'slim', 'pic'].map((to) => ({ from: 'st', out: 'style', to, in: 'style' })),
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

test('a card says before a run what its AI won’t get of a style, and stops saying it once that’s mended', async (t) => {
  const d = await openWithMac(t, [['film', 'Dream film', BOARD]], {
      env: () => ({ ANTHROPIC_API_KEY: 'not-a-key' }),
      viewport: { width: 1470, height: 900 },
    }),
    { page } = d;
  await d.back(OFFERS);
  await page.reload();
  await tab(page, 'film').click();
  await page.waitForTimeout(800);
  const { computers } = await (await page.request.get(`${d.base}/desk/api/computers`)).json(),
    ids = Object.fromEntries(OFFERS.map((o) => [o.id, `${computers[0].id}/${o.id}`]));
  const notice = (id) => card(page, id).locator('.ai-need[role=status]:visible');
  const choice = (id, name) => card(page, id).locator(`select[aria-label="${name}"]:visible`);
  const set = async (id, model) => {
    if (!(await card(page, id).locator('.card-more:visible').count()))
      await card(page, id).locator('.ai-mind').first().click();
    await choice(id, id === 'pic' ? 'Who makes it' : 'Who answers').selectOption('client');
    await choice(id, 'Model').selectOption(model);
    await card(page, id).locator('.ai-mind').first().click();
  };
  await set('plan', ids['claude-opus']);
  await set('own', ids.gemma4);
  await set('slim', ids.gemma4);
  await set('pic', ids.draw);
  await card(page, 'st').locator('input[type=file]').setInputFiles(files(5));
  await until(
    'all five are there',
    () => card(page, 'st').locator('.style-refs img').count(),
    (n) => n === 5,
  );
  await until(
    'the model that can’t look says so',
    () => notice('own').innerText(),
    (x) => /can’t look at this style’s 5 pictures\. It has no words either/.test(x),
  );
  await shot(page, '1-no-words');
  await card(page, 'st').locator('.style-look textarea').fill('Thin ink lines, soft washes of colour, warm low light.');
  await until(
    'and gets the words once there are any',
    () => notice('own').innerText(),
    (x) => /It gets only the words\./.test(x),
  );
  assert.equal(await notice('plan').count(), 0);
  assert.match(
    await card(page, 'plan')
      .locator('.ai-looks')
      .allInnerTexts()
      .then((x) => x.join(' ')),
    /its style’s 5 pictures to Anthropic, through your computer/,
  );
  await until(
    'the maker says how many it gets',
    () => notice('pic').innerText(),
    (x) => /gets the first 2 of this style’s 5 pictures/.test(x),
  );
  await shot(page, '2-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, '3-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await notice('own').getByRole('button', { name: 'Choose another AI' }).click();
  await shot(page, '4-choosing');
  await choice('own', 'Model').selectOption(ids['claude-opus']);
  await until(
    'another AI gets them all',
    () => notice('own').count(),
    (n) => n === 0,
  );
  assert.deepEqual(d.errors, []);
});
