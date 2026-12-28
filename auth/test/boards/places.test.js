// Back and forward through where they have been (desk/boards/places.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePlaces } from '../../desk/boards/places.js';

const cam = (x) => ({ x, y: 0, scale: 1 }),
  at = (board, card = '', more = {}) => ({ board, way: '', card, how: '', full: '', cam: cam(0), ...more });
const all = () => true,
  names = (list) => list.map(([, p]) => (p.full ? `${p.board}/${p.card}!` : `${p.board}/${p.card}`));

test('cards and boards are places, and the first card on a board belongs to coming there', () => {
  const p = makePlaces();
  p.be(at('a'));
  p.be(at('a', 'one'));
  p.be(at('a', 'two'));
  p.be(at('b'));
  p.be(at('b', 'x'));
  assert.deepEqual(names(p.ahead(-1, all)), ['a/two', 'a/one']);
  p.went(p.ahead(-1, all)[1][0]);
  assert.deepEqual(names(p.ahead(1, all)), ['a/two', 'b/x']);
  p.be(at('a', 'three'));
  assert.deepEqual(
    [names(p.ahead(-1, all)), names(p.ahead(1, all))],
    [['a/one'], []],
    'somewhere new ends the way forward',
  );
});
test('moving the view and letting go of a card are no places', () => {
  const p = makePlaces();
  p.be(at('a', 'one', { how: 'chosen' }));
  p.be(at('a', '', { cam: cam(5) }));
  p.be(at('a', '', { cam: cam(900) }), false);
  assert.equal(p.ahead(-1, all).length, 0);
  assert.deepEqual(
    [p.here().card, p.here().how, p.here().cam.x],
    ['one', 'chosen', 5],
    'the view to come back to is the last that had the card in it',
  );
});
test('what is gone is passed over, and so is the same place twice', () => {
  const p = makePlaces();
  for (const c of ['one', 'two', 'one']) p.be(at('a', c));
  assert.deepEqual(names(p.ahead(-1, (x) => x.card !== 'two')), []);
  assert.deepEqual(names(p.ahead(-1, all)), ['a/two', 'a/one']);
});
test('a card that filled the window is a place, and making it small again leads back', () => {
  const p = makePlaces();
  p.be(at('a', 'one'));
  p.be(at('a', 'one', { full: 'one' }));
  assert.deepEqual(names(p.ahead(-1, all)), ['a/one']);
  p.be(at('a', 'one'));
  assert.deepEqual([names(p.ahead(-1, all)), names(p.ahead(1, all))], [[], ['a/one!']]);
  const q = makePlaces();
  q.be(at('a'));
  q.be(at('a', 'one', { full: 'one' }));
  q.be(at('a', 'one'));
  assert.deepEqual([names(q.ahead(-1, all)), q.here().card], [[], 'one']);
});
test('they outlast a reload, and something else that was kept is left alone', () => {
  let kept = '';
  const keep = {
      get: () => kept,
      set: (t) => {
        kept = t;
      },
    },
    p = makePlaces({ keep });
  p.be(at('a', 'one'));
  p.be(at('b'));
  const q = makePlaces({ keep });
  q.be(at('b'));
  assert.deepEqual(names(q.ahead(-1, all)), ['a/one']);
  for (const bad of ['{', '{"list":[1],"at":0}', '{"list":[],"at":3}']) {
    kept = bad;
    assert.equal(makePlaces({ keep }).here(), null);
  }
});
test('only so many are kept', () => {
  const p = makePlaces();
  for (let i = 0; i < 100; i++) p.be(at('a', `c${i}`));
  assert.equal(p.ahead(-1, all).length, 59);
  assert.equal(p.here().card, 'c99');
});
