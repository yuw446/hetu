// X-ray's tour (desk/agents/xray-tour.js): which cards it stops at, in what order, and what it says of where a card stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeOf, flowOf, STOPS } from '../../desk/agents/xray-tour.js';

const board = (names, cords) => ({
  cards: names.map((id) => ({ id, name: id.toUpperCase(), says: '' })),
  cords: cords.map(([from, to]) => ({ from, to, says: '' })),
});

test('a tour goes from what feeds to what is fed, and ends with the cards without a cord', () => {
  const b = board(
    ['alone', 'chart', 'note', 'smooth', 'steps'],
    [
      ['steps', 'smooth'],
      ['smooth', 'chart'],
      ['smooth', 'note'],
    ],
  );
  const { stops, of } = routeOf(b);
  assert.equal(of, 5);
  assert.deepEqual([stops[0], stops[1], stops[4]], ['steps', 'smooth', 'alone']);
  assert.deepEqual(stops.slice(2, 4).sort(), ['chart', 'note']);
});

test('one group is told whole before the next, the largest first, and a circle ends', () => {
  const { stops } = routeOf(
    board(
      ['x', 'a', 'y', 'b', 'c'],
      [
        ['x', 'y'],
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    ),
  );
  assert.deepEqual(stops.slice(0, 3).sort(), ['a', 'b', 'c']);
  assert.deepEqual(stops.slice(3), ['x', 'y']);
});

test('a large board keeps its most connected cards, and says how many there are', () => {
  const many = Array.from({ length: 30 }, (_, i) => `n${i}`),
    { stops, of } = routeOf(
      board(
        many,
        many.slice(16).map((id) => ['n15', id]),
      ),
    );
  assert.equal(of, 30);
  assert.equal(stops.length, STOPS);
  assert.equal(stops[0], 'n15');
  assert.deepEqual(routeOf(board([], [])), { stops: [], of: 0 });
});

test('where a card stands is told by the cards’ names, each once, and the rest are counted', () => {
  const b = board(
    ['a', 'b', 'c', 'd', 'e', 'f'],
    [
      ['a', 'b'],
      ['a', 'b'],
      ['b', 'c'],
      ['b', 'd'],
      ['b', 'e'],
      ['b', 'f'],
      ['b', 'gone'],
      ['b', 'b'],
    ],
  );
  assert.equal(flowOf('b', b), 'Fed by A. Goes on to C, D and 2 more.');
  assert.equal(flowOf('a', b), 'Goes on to B.');
  assert.equal(flowOf('c', b), 'Fed by B.');
  assert.equal(flowOf('x', b), '');
});
