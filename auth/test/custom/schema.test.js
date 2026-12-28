import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeOf, differs } from '../../desk/custom/fits.js';
import { readSchema, shapeOfSchema, statedIn, misfit, misfitWords } from '../../desk/custom/schema.js';

const LAYER = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'What it’s called' },
    size: { type: ['number', 'null'] },
    points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' } }, required: ['x'] } },
    notes: { type: 'object', additionalProperties: { type: 'string' } },
  },
  required: ['name', 'points'],
};
const code = (x, more = '') =>
  `<p>Hi</p><script type="hetu/saves">${typeof x === 'string' ? x : JSON.stringify(x)}</script><script>${more}</script>`;

test('a stated schema compares like a shape learned from data', () => {
  assert.deepEqual(readSchema(LAYER), { schema: LAYER });
  const known = shapeOfSchema(LAYER),
    off = (x) => differs(known, shapeOf(x), true);
  assert.deepEqual(off({ name: 'a', points: [{ x: 1 }], notes: { 'My plant': 'dry' } }), {
    kinds: [],
    gone: [],
    more: [],
  });
  assert.deepEqual(off({ name: 'a', size: null, points: [] }).kinds, []);
  assert.deepEqual(off({ name: 3, points: [] }).kinds, [{ name: 'name', was: ['text'], now: ['number'] }]);
  assert.deepEqual(off({ size: 1 }).gone, ['name', 'points']);
  assert.deepEqual(off({ name: 'a', points: [{ x: 1 }, {}] }).gone, ['points › each › x'], 'one of the list lacks it');
  assert.deepEqual(off({ name: 'a', points: [], new: 1 }).more, ['new']);
  assert.deepEqual(differs(shapeOfSchema({}), shapeOf([{ a: 1 }]), true).kinds, [], 'nothing stated, anything goes');
});

test('a schema that can’t be used says why', () => {
  const why = (x) => readSchema(x).problem;
  assert.match(why(null), /has to be a group/);
  assert.match(why({ type: 'text' }), /type is one or more of/);
  assert.match(why({ $ref: '#' }), /“\$ref”/);
  assert.match(why({ properties: { a: {} }, required: ['b'] }), /“b” is required/);
  assert.match(why({ properties: { 'My plant': {} } }), /additionalProperties/);
  assert.match(why({ properties: { a123: {} } }), /additionalProperties/);
  assert.match(
    why({ properties: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`n${i}`, {}])) }),
    /more than 24/,
  );
  assert.match(why({ description: 'x'.repeat(5000) }), /4000 characters/);
  let deep = { type: 'number' };
  for (let i = 0; i < 8; i++) deep = { type: 'array', items: deep };
  assert.match(why(deep), /too deep/);
});

test('one nested thousands deep is refused in words, not with an error', () => {
  const nested = (n) => '['.repeat(n) + '"string"' + ']'.repeat(n);
  for (const n of [2, 1500])
    assert.match(readSchema({ type: JSON.parse(nested(n)) }).problem, /type is one or more of/);
  let deep = 'string';
  for (let i = 0; i < 100_000; i++) deep = [deep];
  assert.match(readSchema({ type: deep }).problem, /4000 characters/);
  for (const n of [3000, 7000, 100_000])
    assert.match(statedIn(code(`{ "schema": { "type": ${nested(n)} } }`)).problem, /4000 characters/);
});

test('code states what it saves in a script of its own', () => {
  assert.equal(statedIn('<script>1</script>'), null);
  const s = statedIn(code({ kind: 'room', schema: LAYER }, 'hetu.convert((x) => x)'));
  assert.deepEqual([s.kind, s.converts], ['room', true]);
  assert.equal(statedIn(code({ schema: LAYER })).converts, false);
  assert.match(statedIn(code('{')).problem, /isn’t JSON/);
  assert.match(statedIn(code({ kind: 'Room!', schema: LAYER })).problem, /small letters/);
  assert.match(statedIn(code({ schema: { type: 'x' } })).problem, /^hetu\/saves: It/);
  const began = performance.now();
  statedIn('<script type="hetu/saves">'.repeat(10_000));
  statedIn('<script '.repeat(32_000));
  assert.ok(performance.now() - began < 1000, 'long code of any kind is read quickly');
});

test('saved data fits, or it’s said what doesn’t', () => {
  const s = statedIn(code({ kind: 'room', schema: LAYER }));
  assert.equal(misfit(s, null), null, 'an empty card fits');
  assert.equal(misfit(null, { a: 1 }), null);
  assert.equal(misfit(s, { name: 'a', points: [] }, 'room'), null);
  assert.equal(misfit(s, { 'hetu:kept': { value: { name: 'a', points: [] }, local: { a: '1' } } }), null);
  assert.equal(misfit(s, { name: 'a', points: [] }, 'hall').other, true);
  assert.equal(misfitWords(misfit(s, { name: 1 })), '“name” is number there, not text, “points” is missing');
});
