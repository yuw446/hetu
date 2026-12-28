// The values a card has for one shape of screen (desk/cards/shape-rules.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeOf } from '../../desk/custom/fits.js';
import { SAVED_PART } from '../../src/custom/saved-part.js';
import { leaves } from '../../desk/settings/site-diff.js';
import {
  KEY,
  closest,
  idFrom,
  partsOf,
  ratioOf,
  safeShapes,
  savedIn,
  seenIn,
  shapesOf,
} from '../../desk/cards/shape-rules.js';

const WIDE = { blur: 0.35, focus: 0.83, x: 0.5 };

test('a card’s page gets its files as text, so they need nothing from elsewhere, and a shape’s values are no names of the data', async () => {
  const convert = new Function('document', `return ${SAVED_PART}`)({ readyState: 'complete' });
  const said = [],
    { start, take } = convert({
      says: { kind: 'x', schema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'] } },
      save: (now) => said.push(now),
      say: (e) => said.push(e),
      problem: (t) => said.push(t),
    });
  take((old) => ({ a: Number(old.a) }));
  assert.deepEqual(await start({ a: '1' }), { a: 1 });
  assert.deepEqual(said, [{ a: 1 }]);
  assert.deepEqual(shapeOf({ a: 1, [KEY]: { upright: { a: 2 } } }), shapeOf({ a: 1 }));
});
test('what’s changed in Upright is Upright’s alone, and Wide stays', () => {
  const kept = savedIn(WIDE, 'upright', WIDE, { ...WIDE, focus: 0.42 });
  assert.deepEqual(kept, { ...WIDE, [KEY]: { upright: { focus: 0.42 } } });
  assert.deepEqual(seenIn(kept, ''), WIDE);
  assert.deepEqual(seenIn(kept, 'upright'), { ...WIDE, focus: 0.42 });
  assert.deepEqual(seenIn(kept, '3:4'), WIDE, 'a shape with none of its own has Wide’s');
});
test('what’s changed in Wide counts for every shape without its own', () => {
  const kept = savedIn({ ...WIDE, [KEY]: { upright: { focus: 0.42 } } }, '', WIDE, { ...WIDE, focus: 0.6, blur: 0.1 });
  assert.deepEqual(seenIn(kept, 'upright'), { blur: 0.1, focus: 0.42, x: 0.5 });
  const passing = savedIn(kept, '', seenIn(kept), { ...seenIn(kept), focus: 0.42 });
  assert.equal(partsOf(passing).shapes.upright.focus, 0.42, 'Wide passing the same value takes nothing from Upright');
  const other = savedIn(passing, 'upright', seenIn(passing, 'upright'), { ...seenIn(passing, 'upright'), blur: 0.2 });
  assert.deepEqual(partsOf(other).shapes.upright, { focus: 0.42, blur: 0.2 }, 'nor does another change in Upright');
});
test('set to Wide’s value again, it follows Wide again, and nothing is left behind', () => {
  const kept = { ...WIDE, [KEY]: { upright: { focus: 0.42 } } };
  assert.deepEqual(savedIn(kept, 'upright', seenIn(kept, 'upright'), WIDE), WIDE);
});
test('what a card saves by itself stays shared, unless the shape has its own', () => {
  const kept = { n: 1, at: 2, [KEY]: { upright: { at: 5 } } };
  assert.deepEqual(savedIn(kept, 'upright', { n: 1, at: 5 }, { n: 9, at: 6 }, false), {
    n: 9,
    at: 2,
    [KEY]: { upright: { at: 6 } },
  });
});
test('a card that saved nothing yet, or not by name', () => {
  assert.deepEqual(savedIn(null, 'upright', null, { a: 1 }), { [KEY]: { upright: { a: 1 } } });
  assert.equal(seenIn({ [KEY]: { upright: { a: 1 } } }), null);
  assert.deepEqual(savedIn([1], 'upright', [1], [1, 2]), [1, 2]);
  assert.equal(seenIn('x', 'upright'), 'x');
});
test('a card can’t write the values of a shape itself, and what isn’t a shape is left out', () => {
  assert.deepEqual(savedIn(WIDE, '', WIDE, { ...WIDE, [KEY]: { upright: { focus: 1 } } }), WIDE);
  assert.deepEqual(partsOf({ a: 1, [KEY]: { 'nonsense': { a: 2 }, '0:1': { a: 3 }, 'upright': [1] } }).shapes, {});
});
test('a screen gets the closest shape, upright ones only when it’s upright', () => {
  const all = shapesOf({ shapes: ['3:4', '2.39:1', '3:4', 'x', '1:900'] });
  assert.deepEqual(all, ['', 'upright', '3:4', '2.39:1']);
  assert.equal(closest(all, 390 / 844), 'upright');
  assert.equal(closest(all, 820 / 1180), '3:4');
  assert.equal(closest(all, 1280 / 800), '');
  assert.equal(closest(all, 21 / 9), '2.39:1');
  assert.equal(closest(['', 'upright'], 820 / 1180), 'upright');
  assert.equal(closest(['', 'upright'], 1), '');
});
test('a ratio of one’s own', () => {
  assert.equal(idFrom('4', 5), '4:5');
  assert.equal(idFrom(0, 5), '');
  assert.equal(idFrom('a', 5), '');
  assert.equal(ratioOf('4:5'), 0.8);
  assert.deepEqual(safeShapes(null), []);
});
test('the first time a card saves, only what was touched in Upright is Upright’s', () => {
  const kept = savedIn(null, 'upright', null, { ...WIDE, focus: 0.42 }, true, ['blur']);
  assert.deepEqual(
    kept,
    { blur: 0.35, [KEY]: { upright: { focus: 0.42, x: 0.5 } } },
    'x has no control, so it may be dragged',
  );
  const later = savedIn(kept, 'upright', seenIn(kept, 'upright'), { ...seenIn(kept, 'upright'), blur: 0.9 }, true, [
    'blur',
  ]);
  assert.equal(partsOf(later).shapes.upright.blur, 0.9, 'what it showed before is known now');
});
test('what changes on the site tells a shape’s values one by one, also its first and its last', () => {
  const a = { focus: 0.8 },
    b = { focus: 0.8, [KEY]: { upright: { focus: 0.4 } } };
  assert.deepEqual(leaves(a, b), [{ path: [KEY, 'upright', 'focus'], was: undefined, now: 0.4 }]);
  assert.deepEqual(leaves(b, a), [{ path: [KEY, 'upright', 'focus'], was: 0.4, now: undefined }]);
});
