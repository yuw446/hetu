import test from 'node:test';
import assert from 'node:assert/strict';
import { boardAtStart, keepHere } from '../../desk/boards/newtab.js';

const boards = ['one', 'two', 'three'].map((id) => ({ id })),
  memory = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  };

test('a tab of the browser starts at the board its address names, then its own, then the last one', () => {
  const mine = memory(),
    store = () => mine;
  assert.equal(boardAtStart(boards, { last: 'three' }, store), 'three');
  keepHere('two', store);
  assert.equal(boardAtStart(boards, { last: 'three' }, store), 'two');
  assert.equal(boardAtStart(boards, { asked: 'one', last: 'three' }, store), 'one');
});

test('a board that’s gone is passed over, and so is a browser that keeps nothing', () => {
  const mine = memory(),
    none = () => {
      throw new Error('blocked');
    };
  keepHere('gone', () => mine);
  assert.equal(
    boardAtStart(boards, { asked: 'gone', last: 'two' }, () => mine),
    'two',
  );
  keepHere('two', none);
  assert.equal(boardAtStart(boards, { last: 'gone' }, none), 'one');
  assert.equal(boardAtStart([], {}, none), undefined);
});
