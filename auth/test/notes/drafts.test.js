import test from 'node:test';
import assert from 'node:assert/strict';
import { changedWords, nameOf, rowsOf } from '../../desk/notes/draft-rules.js';

const v = (n, more = {}) => ({ n, ...more }),
  shape = (rows) => rows.map((r) => (r.v ? r.v.n : r.saves.map((s) => s.n)));

test('the saves between drafts, and between those with a name, fold into one row each', () => {
  assert.deepEqual(rowsOf([]), []);
  assert.deepEqual(shape(rowsOf([v(1)])), [1]);
  assert.deepEqual(shape(rowsOf([v(3), v(2), v(1)])), [3, [2, 1]]);
  assert.deepEqual(
    shape(rowsOf([v(8, { draft: 2 }), v(7), v(6), v(5, { draft: 1 }), v(4, { name: 'before' }), v(3), v(2), v(1)])),
    [8, [7, 6], 5, 4, [3, 2, 1]],
  );
  assert.equal(nameOf(v(5, { draft: 1, name: 'x' })), 'Draft 1');
  assert.equal(nameOf(v(4, { name: 'before' })), 'before');
  assert.equal(nameOf(v(3)), 'Version 3');
});

test('what changed reads as phrases, and each side can be put back together', () => {
  const both = (a, b) => {
    const found = changedWords(a, b),
      side = (but) =>
        found
          .filter((x) => x.how !== but)
          .map((x) => x.text)
          .join('');
    assert.equal(side('new'), `${a.trimEnd()}\n`);
    assert.equal(side('gone'), `${b.trimEnd()}\n`);
    return found.filter((x) => x.how).map((x) => [x.how, x.text]);
  };
  assert.deepEqual(both('The same.\n', 'The same.'), []);
  assert.deepEqual(both('One red bird sang.', 'One blue bird sang.'), [
    ['gone', 'red'],
    ['new', 'blue'],
  ]);
  assert.deepEqual(both('They ran very fast home.', 'They walked quite slowly home.'), [
    ['gone', 'ran very fast'],
    ['new', 'walked quite slowly'],
  ]);
  assert.deepEqual(both('First.\n\nSecond.', 'First.\n\nBetween.\n\nSecond.'), [['new', 'Between.\n\n']]);
  assert.deepEqual(both('风暴很大', '风暴很安静'), [
    ['gone', '大'],
    ['new', '安静'],
  ]);
  both('', 'Something');
  both('a\n\nb\nc d e', 'x\nb\n\nc e f\n');
});
