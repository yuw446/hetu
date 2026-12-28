// Performance mode suggested on a heavy board (desk/boards/faster.js), and when there's something to suggest (desk/custom/apart.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WORDS, helps, makeTold } from '../../desk/boards/faster.js';
import { ELSEWHERE, OLD, canHere, makeApart, oldHere } from '../../desk/custom/apart.js';

const keep = (all = {}) => ({
  all,
  getItem: (k) => all[k] ?? null,
  setItem: (k, v) => {
    all[k] = v;
  },
  removeItem: (k) => {
    delete all[k];
  },
});

test('it helps only where cards are in each other’s way', () => {
  assert.ok(helps([900, 20]));
  assert.ok(helps([200, 150]));
  assert.ok(!helps([900]), 'one card has nobody to slow');
  assert.ok(!helps([900, 0, 1]), 'the others are at rest');
  assert.ok(!helps([100, 100]), 'it’s something else that’s heavy');
  assert.ok(!helps([]));
});

test('there’s a chance only where a press, a reload or another browser would change something', () => {
  const of = ({ list = ['a'], can = true, old = false, safe = false, holds = null, disk = keep() } = {}) => {
    const x = makeApart({
      disk: () => disk,
      can: () => can,
      old: () => old,
      safely: () => safe,
      mode: { on: (_, own) => holds ?? own, holds: () => holds !== null },
    });
    x.begin(list, () => []);
    return x;
  };
  const x = of();
  assert.equal(x.chance(), 'off');
  x.set(true);
  assert.equal(x.chance(), 'next');
  const on = of({ disk: keep({ 'hetu-apart': '1' }) });
  assert.equal(on.chance(), '');
  on.fails();
  assert.equal(on.chance(), '', 'loading the page again wouldn’t help');
  assert.equal(of({ holds: false }).chance(), '', 'they turned it off in this mode');
  assert.equal(of({ can: false }).chance(), 'elsewhere');
  assert.equal(of({ can: false }).why(), ELSEWHERE);
  assert.equal(of({ can: false, old: true }).chance(), 'old');
  assert.equal(of({ can: false, old: true }).why(), OLD);
  for (const can of [true, false]) {
    assert.equal(of({ can, list: [] }).chance(), '', 'not set up on this Hetu');
    assert.equal(of({ can, safe: true }).chance(), '');
  }
  for (const k of ['off', 'next', 'elsewhere', 'old']) assert.ok(WORDS[k][0]);
});

test('a browser that’s only too old is told so', () => {
  const says = (version, more) => ({ platform: 'macOS', brands: [{ brand: 'Chromium', version }], ...more });
  assert.ok(oldHere(says('140')));
  assert.ok(!oldHere(says('159')) && canHere(says('159')));
  assert.ok(!oldHere(says('140', { mobile: true })));
  assert.ok(!oldHere(undefined));
  assert.ok(!oldHere({ platform: 'macOS', brands: [{ brand: 'Other', version: '9' }] }));
});

test('what was said is remembered per board, and per browser', () => {
  const disk = keep({ 'hetu-desk:heavy-told': '["a"]' }),
    t = makeTold(() => disk);
  assert.ok(t.has('a') && !t.has('b'));
  assert.ok(!t.said('off') && !t.suggested('a'));
  t.suggest('a', 'elsewhere');
  assert.ok(t.said('elsewhere') && t.suggested('a') && !t.said('off') && !t.suggested('b'));
  t.suggest('a', 'off');
  assert.equal(JSON.parse(disk.all['hetu-desk:faster-told']).length, 1);
  for (let i = 0; i < 120; i++) t.add(`b${i}`);
  assert.equal(JSON.parse(disk.all['hetu-desk:heavy-told']).length, 100);
  const broken = makeTold(() => {
    throw new Error('no storage');
  });
  broken.add('a');
  assert.ok(!broken.has('a'));
});
