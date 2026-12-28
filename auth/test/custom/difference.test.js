import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, offers, take } from '../../desk/custom/difference.js';

const L = (s) => s.split('');
const made = (a, list) => {
  const out = [...a];
  for (const c of [...list].reverse()) out.splice(c.from, c.to - c.from, ...c.lines);
  return out;
};

test('the changes between two texts, made, give the second', () => {
  assert.deepEqual(changes(L('abc'), L('abc')), []);
  assert.deepEqual(changes(L('abc'), L('axc')), [{ from: 1, to: 2, lines: ['x'] }]);
  assert.deepEqual(changes(L('abc'), L('abxc')), [{ from: 2, to: 2, lines: ['x'] }]);
  assert.equal(changes(L('abcdefgh'), L('aXcdefYh')).length, 2);
  let seed = 7;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) {
    const a = Array.from({ length: rand(14) }, () => 'abcd'[rand(4)]),
      b = Array.from({ length: rand(14) }, () => 'abcd'[rand(4)]);
    assert.deepEqual(made(a, changes(a, b)), b, `${a.join('')} to ${b.join('')}`);
  }
  const long = Array.from({ length: 5000 }, (_, i) => `a${i}`),
    other = long.map((x) => `b${x}`);
  assert.deepEqual(changes(long, other), [{ from: 0, to: 5000, lines: other }]);
});
test('someone’s changes fit into a text that changed elsewhere', () => {
  const base = 'one\ntwo\nthree\nfour\nfive\nsix',
    mine = 'zero\none\ntwo\nthree\nfour\nfive\nsix!',
    theirs = 'one\nTWO\nthree\nfour\nfive\nsix';
  const [x, ...more] = offers(base, mine, theirs);
  assert.deepEqual([x, more], [{ from: 2, gone: ['two'], come: ['TWO'], clash: false }, []]);
  assert.equal(take(mine, [x]), 'zero\none\nTWO\nthree\nfour\nfive\nsix!');
});
test('a change to a line that changed here too is said to clash, and taken only whole', () => {
  const base = 'a\nb\nc\nd',
    mine = 'a\nmine\nc\nd',
    theirs = 'a\ntheirs\nc\nD',
    all = offers(base, mine, theirs);
  assert.deepEqual(
    all.map((x) => [x.gone, x.come, x.clash]),
    [
      [['mine'], ['theirs'], true],
      [['d'], ['D'], false],
    ],
  );
  assert.equal(
    take(
      mine,
      all.filter((x) => !x.clash),
    ),
    'a\nmine\nc\nD',
  );
  assert.equal(take(mine, all), theirs);
  assert.deepEqual(offers(base, theirs, theirs), [], 'nothing left to take');
});
test('taking every offer never loses lines that didn’t clash', () => {
  let seed = 3;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const edit = (a, tag) =>
    a.flatMap((x, i) => (rand(6) ? [x] : rand(2) ? [`${tag}${i}`] : rand(2) ? [] : [x, `${tag}+${i}`]));
  for (let i = 0; i < 400; i++) {
    const base = Array.from({ length: 12 }, (_, n) => `l${n}`),
      mine = edit(base, 'm'),
      theirs = edit(base, 't'),
      [b, m, t] = [base, mine, theirs].map((x) => x.join('\n'));
    const all = offers(b, m, t);
    for (const o of all) assert.deepEqual(m.split('\n').slice(o.from, o.from + o.gone.length), o.gone);
    if (mine.length && theirs.length && base.length && !all.some((o) => o.clash))
      for (const line of [...mine, ...theirs])
        if (/[mt]/.test(line)) assert.ok(take(m, all).split('\n').includes(line), line);
    if (m === b) assert.equal(take(m, all), t);
  }
});
