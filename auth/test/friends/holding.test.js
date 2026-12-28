// Whose hands are on which card while cards are shown to friends (src/friends/holding.js, desk/friends/holds.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeHands } from '../../src/friends/hands.js';
import { byCard } from '../../desk/friends/holds.js';

function shown() {
  const sent = [],
    own = [],
    works = [],
    shows = new Map(),
    hands = makeHands({ shows, works: () => works });
  const s = {
    email: 'fran@example.com',
    what: {},
    cards: [
      { id: 'c1', real: 'real1' },
      { id: 'c2', real: 'real2' },
    ],
    streams: { send: (x) => sent.push(x), count: () => 0 },
  };
  shows.set(s.email, s);
  hands.begin(s);
  s.lookers = { send: (x) => own.push(x), end() {}, tick() {} };
  return { hands, s, sent, own, works };
}

test('friends hear of shown cards alone, by the ids they know', () => {
  const { hands, s, sent, own } = shown();
  hands.heard(s, { holds: 'real1' });
  assert.deepEqual(sent, [{ holds: [{ card: 'c1', by: 'owner' }] }]);
  hands.heard(s, {});
  hands.heard(s, { holds: 'real1' });
  assert.equal(sent.length, 1, 'only what changed');
  hands.heard(s, { holds: 'hidden' });
  assert.deepEqual(sent.at(-1), { holds: [] });
  hands.heard(s, { holds: { odd: 1 } });
  assert.deepEqual(own, [], 'the owner isn’t told of themselves');
});

test('an AI at work is only that, and the owner’s desk draws it itself', () => {
  const { hands, s, sent, own, works } = shown();
  works.push('real2', 'real2', 'hidden');
  hands.tick(s);
  assert.deepEqual(sent, [{ holds: [{ card: 'c2', by: 'ai' }] }]);
  assert.deepEqual(own, []);
});

test('a friend who was let into a card: no address for friends, and gone with their page', () => {
  const { hands, s, sent, own } = shown();
  hands.holds(s, 'mira@example.com', 'real1');
  assert.deepEqual(sent.at(-1), { holds: [{ card: 'c1', by: 1, name: 'Friend 1' }] });
  assert.deepEqual(own.at(-1), { holds: [{ card: 'real1', by: 1, name: 'mira' }] });
  assert.deepEqual(hands.whole(s).holds, sent.at(-1).holds, 'also for a page that just came');
  hands.left(s, 'mira@example.com');
  assert.deepEqual([sent.at(-1), own.at(-1)], [{ holds: [] }, { holds: [] }]);
});

test('who goes on to another note holds that one, though the first is let go after', () => {
  const { hands, s, own } = shown();
  hands.holds(s, 'mira@example.com', 'real1', true);
  hands.holds(s, 'mira@example.com', 'real2', true);
  hands.holds(s, 'mira@example.com', 'real1', false);
  assert.deepEqual(own.at(-1), { holds: [{ card: 'real2', by: 1, name: 'mira' }] });
  hands.holds(s, 'mira@example.com', 'real2', false);
  assert.deepEqual(own.at(-1), { holds: [] });
});

test('one line round a card, a person’s before an AI’s', () => {
  const all = byCard([
    { card: 'a', by: 'ai' },
    { card: 'a', by: 'owner', name: 'Fran' },
    { card: 'b', by: 9, name: 'Theo' },
  ]);
  assert.deepEqual(all.get('a'), [
    { look: 'owner', name: 'Fran' },
    { look: 'ai', name: 'AI' },
  ]);
  assert.deepEqual(all.get('b'), [{ look: '0', name: 'Theo' }]);
});
