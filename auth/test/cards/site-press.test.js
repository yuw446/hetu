// A press on a Website card goes to the top card that has something there (desk/cards/site-press.js), at the same place of the picture (desk/custom/visit.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pressChain, siteOf } from '../../desk/cards/site-press.js';
import { placeIn } from '../../desk/custom/visit.js';

const place = { at: 0.5, press: 0.5, ratio: 2 };
/** Presses a chain of cards that answer as given, and says which one was pressed. */
async function press(cards) {
  let pressed = '';
  const r = await pressChain(Object.keys(cards), async (id, { go }) => (go ? ((pressed = id), cards[id]?.then ?? null) : cards[id]), place); // prettier-ignore
  return { ...r, pressed };
}

test('the highest card gets it, then the last of those as high, and it decides whether it goes on', async () => {
  const stops = { on: true, z: 1, then: { passes: false, link: 'https://example.org/' } },
    goes = { on: true, z: 0, then: { passes: true, link: '' } };
  assert.deepEqual(await press({ a: stops, b: goes }), { passes: false, link: 'https://example.org/', pressed: 'a' });
  assert.deepEqual(await press({ a: goes, b: goes }), { passes: true, link: '', pressed: 'b' });
});

test('with nothing there, or cards that don’t answer, it’s a click on the page', async () => {
  assert.deepEqual(await press({ a: { on: false }, b: null }), { passes: true, link: '', pressed: '' });
  assert.deepEqual(
    await press({ a: { on: true } }),
    { passes: false, link: '', pressed: 'a' },
    'but not one that hung',
  );
});

test('a place is on the picture itself, also beside it, and never outside the box', () => {
  const box = { left: 10, top: 0, right: 210, bottom: 200, width: 200, height: 200 };
  assert.deepEqual(placeIn(box, { at: 0.25, press: 0.5, ratio: 2 }), { x: 60, y: 100 });
  assert.deepEqual(placeIn(box, { at: 0.5, press: -0.25, ratio: 2 }), { x: 110, y: 25 });
  assert.equal(placeIn(box, { at: 0.5, press: -0.6, ratio: 2 }), null);
});

test('only a website is named', () => {
  assert.equal(siteOf('https://todo.example.com/x?y'), 'todo.example.com');
  for (const x of ['javascript:alert(1)', 'mailto:a@example.com', '', 'no']) assert.equal(siteOf(x), '');
});
