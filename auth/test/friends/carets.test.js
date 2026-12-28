// Where a friend's caret is in a note (src/friends/carets.js, desk/friends/carets.js, desk/notes/caret-mark.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAYS } from '../../src/friends/carets.js';
import { makeHands } from '../../src/friends/hands.js';
import { placeIn } from '../../desk/friends/carets.js';
import { MARK, lineOf, marked } from '../../desk/notes/caret-mark.js';

function shown() {
  const sent = [],
    own = [],
    shows = new Map();
  let t = 1000,
    say;
  const hands = makeHands({
    shows,
    writing: { onPen() {}, onCaret: (fn) => (say = fn) },
    works: () => [],
    now: () => t,
  });
  const s = {
    email: 'fran@example.com',
    what: { together: true },
    cards: [
      { id: 'c1', real: 'real1', may: true },
      { id: 'c2', real: 'real2', may: true },
      { id: 'c3', real: 'real3' },
    ],
    streams: { send: (x) => sent.push(x), count: () => 0 },
  };
  shows.set(s.email, s);
  hands.begin(s);
  s.lookers = { send: (x) => own.push(x), end() {}, tick() {} };
  return { hands, s, sent, own, at: (...x) => say(s, 'mira@example.com', ...x), later: (ms) => (t += ms) };
}

test('the owner alone hears where a friend’s caret is, and when it’s gone', () => {
  const { hands, s, sent, own, at, later } = shown();
  assert.ok(at('real1', [2, 5]));
  assert.deepEqual(own, [{ carets: [{ card: 'real1', by: 1, name: 'mira', at: [2, 5] }] }]);
  at('real1', [2, 5]);
  assert.equal(own.length, 1, 'only what changed');
  at('real2', [0, 0]);
  at('real1', null);
  assert.equal(own.at(-1).carets[0].card, 'real2', 'they went on before the first was left');
  at('real2', null);
  assert.deepEqual(own.at(-1), { carets: [] });
  at('real1', [1, 1]);
  hands.left(s, 'mira@example.com');
  assert.deepEqual(own.at(-1), { carets: [] });
  at('real1', [1, 1]);
  later(STAYS);
  hands.tick(s);
  assert.deepEqual(own.at(-1), { carets: [] });
  assert.deepEqual(sent, [], 'no friend hears of it');
});

test('only whole numbers, only where they may write, and not too often', () => {
  const { hands, s, own, at, later } = shown();
  for (const odd of [undefined, 'x', [], [1], [1, 'a'], [-1, 0], [1.5, 0], [NaN, 0], { 0: 1, 1: 1 }]) at('real1', odd);
  assert.deepEqual(own, []);
  at('real1', [1e9, 1e9, 'more']);
  assert.deepEqual(own.at(-1).carets[0].at, [100_000, 100_000]);
  s.cards[0].may = false;
  hands.tick(s);
  assert.deepEqual(own.at(-1), { carets: [] }, 'the tick was taken away');
  s.cards[0].may = true;
  const went = Array.from({ length: 30 }, (_, i) => at('real1', [0, i]));
  assert.ok(went[0] && !went.at(-1));
  later(1000);
  assert.ok(at('real1', [0, 1]));
});

test('a place in the text: put in and found again, also past the end', () => {
  assert.deepEqual(lineOf(marked('a\nbcd', [1, 2])), [1, 2]);
  assert.deepEqual(lineOf(marked('a\nbcd', [1, 99])), [1, 3]);
  assert.equal(marked('a', [2, 0]), `a\n\n${MARK}`);
  assert.deepEqual(lineOf(marked('a\nb', [90_000, 0])), [1, 0]);
  assert.equal(lineOf('none'), null);
});

test('letters count, however the marks and spaces between them are drawn', () => {
  assert.deepEqual(placeIn([...'Pip: Soup?'], [...'Pip: So']), { k: 7, short: '' });
  assert.deepEqual(placeIn([...'Pip Soup'], [...'Pip: ']), { k: 4, short: ':' });
  assert.deepEqual(placeIn([...'one'], [...'one\n']), { k: 3, short: '\n' });
  assert.deepEqual(placeIn([...'one'], [...'one two']), { k: 3, short: ' two'.trimStart().slice(3) });
  assert.deepEqual(placeIn([...'abc'], []), { k: 0, short: '' });
});
