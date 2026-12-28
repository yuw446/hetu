import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeOf, merged, differs, readShape } from '../../desk/custom/fits.js';
import { learned, shapeIn, inWords } from '../../desk/custom/made-fits.js';
import { twoToAgent } from '../../desk/custom/broken.js';
import { readShapes } from '../../src/custom/made-shapes.js';

const diff = (a, b) => differs(shapeOf(a), shapeOf(b));
const none = { kinds: [], gone: [], more: [] };

test('a shape has names and kinds, and nothing of what’s in them', () => {
  const s = shapeOf({ title: 'a secret', size: 3, on: true, list: [{ at: 1 }, { at: 2, by: 'me' }], none: null });
  assert.doesNotMatch(JSON.stringify(s), /secret|me"/);
  assert.deepEqual(Object.keys(s.n), ['title', 'size', 'on', 'list', 'none']);
  assert.deepEqual(s.n.list.i.n.by, { k: ['text'], o: true });
  assert.deepEqual(readShape(JSON.parse(JSON.stringify(s))), s);
});

test('a list by name keeps no names', () => {
  const many = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [`x${'abcdefghijklmnopqrstuvwxyzabcd'[i]}${'q'.repeat(i)}`, i]),
  );
  for (const x of [{ 'Holy basil': 3, 'Mint': 1 }, { '2026-12-25': 'x' }, { 'p-0d461': { n: 1 } }, many]) {
    const s = shapeOf(x);
    assert.equal(s.m, true);
    assert.equal(s.n, undefined);
    assert.ok(s.i);
  }
  // Two saves that together have many names, too.
  const [a, b] = [0, 15].map((from) => shapeOf(Object.fromEntries(Object.entries(many).slice(from, from + 15))));
  assert.equal(merged(a, b).m, true);
  assert.deepEqual(diff({ 'Holy basil': 3 }, { 'Green mint': 5, 'Rue': 1 }), none);
  assert.equal(diff({ 'Holy basil': 3 }, { 'Holy basil': 'three' }).kinds.length, 1);
});

test('what’s different is named: another kind, gone, new', () => {
  assert.deepEqual(diff({ a: 1, b: 'x' }, { a: 2, b: 'y' }), none);
  assert.deepEqual(diff({ stack: [], width: 1 }, { stack: 'x', size: 1 }), {
    kinds: [{ name: 'stack', was: ['list'], now: ['text'] }],
    gone: ['width'],
    more: ['size'],
  });
  assert.deepEqual(diff({ frame: { width: 1 } }, { frame: { size: 1 } }).gone, ['frame › width']);
  assert.deepEqual(diff([{ w: 1 }], [{ w: '1' }]).kinds[0].name, 'each › w');
  assert.deepEqual(diff({ a: null }, { a: 3 }), none); // not yet
  assert.deepEqual(diff({ a: 3 }, { a: null }), none);
  assert.deepEqual(diff({ a: [] }, { a: [1] }), none);
  assert.equal(diff({ a: 1 }, 'x').kinds[0].name, '');
  // A name that wasn't always there isn't gone.
  assert.deepEqual(differs(merged(shapeOf({ a: 1 }), shapeOf({ a: 1, b: 2 })), shapeOf({ a: 1 })), none);
});

test('large and deep data ends somewhere, and says nothing it doesn’t know', () => {
  let deep = 1;
  for (let i = 0; i < 5000; i++) deep = { a: deep };
  assert.ok(JSON.stringify(shapeOf(deep)).length < 200);
  const wide = Object.fromEntries(
    [...'abcdefghijklmnopqrst'].map((a) => [a, Object.fromEntries([...'abcdefghijklmnopqrst'].map((b) => [b, 1]))]),
  );
  const s = shapeOf(wide, 60);
  assert.ok(JSON.stringify(s).length < 3000);
  assert.deepEqual(differs(s, s), none);
  assert.deepEqual(differs(shapeOf(wide), s), none);
  const own = shapeOf(JSON.parse('{"__proto__":{"x":1},"constructor":2}'));
  assert.deepEqual(Object.keys(own.n), ['__proto__', 'constructor']);
  assert.equal({}.x, undefined);
});

test('a cord: learned until it’s sure, or until the code before it is new', () => {
  const s = (x) => shapeIn(JSON.stringify(x), true);
  let row = learned(undefined, s({ width: 1 }), 2).row;
  row = learned(row, s({ width: 2, late: true }), 2).row;
  assert.ok(learned(row, s({ size: 1 }), 2).row, 'the same code, seen twice: nothing sure yet');
  const { off } = learned(row, s({ size: 1 }), 3);
  assert.deepEqual([off.gone, off.more], [['width'], ['size']]);
  assert.equal(inWords('Stroke', off), 'From Stroke: “width” is gone, “size” is new.');
  // "It's fine": both are right from then on.
  const fine = learned(row, s({ size: 1 }), 3, true).row;
  assert.ok(learned(fine, s({ size: 1 }), 3).row);
  assert.ok(learned(fine, s({ width: 1 }), 4).row);
  for (let i = 0; i < 9; i++) row = learned(row, s({ width: i }), 0).row;
  assert.ok(learned(row, shapeIn('sorry, no', true), 0).off);
});

test('plain words have no shape, and half a JSON text is words', () => {
  assert.equal(shapeIn('hello', false), null);
  assert.equal(shapeIn('', true), null);
  assert.equal(shapeIn('{"a":', false), null);
  assert.deepEqual(shapeIn('{"a":', true), { k: ['text'] });
});

test('what an agent is told names nothing out of the data', () => {
  assert.doesNotMatch(twoToAgent({ from: 'a1', version: 3, to: 'a2' }), /undefined|“/);
});

test('the server keeps only what belongs in a shape', () => {
  const s = shapeOf({ a: 1 });
  const r = readShapes({
    'text p-1 0': { s: { ...s, evil: 'x' }, n: 3, v: 2, more: 'y' },
    'Bad key': { s },
    'text p-2 0': { s: 'x' },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { 'text p-1 0': JSON.parse(JSON.stringify({ s, n: 3, v: 2 })) });
  assert.deepEqual(readShapes('x'), {});
});
