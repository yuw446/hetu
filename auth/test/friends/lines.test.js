// A note's text for a friend who may write in it (src/friends/lines.js): what's left out stays out, and can't be lost or found by what they send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLines, PRIVATE } from '../../src/friends/lines.js';

const L = makeLines({ host: 'hetu.example.com', hide: (x) => x.includes('fran@example.com') });
const sentBack = (o) => o.parts.map((x) => (typeof x === 'string' ? x : x.cut));

test('what only its owner can open is left out, and those lines are numbered', () => {
  const secrets = [
    '![Plan](/desk/file/1)',
    '[the plan](/desk/file/2)',
    '[k]: /desk/file/3',
    '<img src="/desk/file/4">',
    'see /desk/file/5 there',
    'www.hetu.example.com/?card=p-0123456789abcdef',
    'https://hetu.example.com/?board=b-0011223344556677',
    'example.com/secret-path',
    '[[A private thought@v3]]',
    'it is in B-004',
    'write to fran@example.com',
    'obsidian://vault/secret-path',
    'turned \u202eround',
    'one <!-- hidden --> word',
  ];
  const o = L.open(['Alicia: Hi!', ...secrets, 'https://other.org/a stays, and [so](https://other.org/b)'].join('\n'));
  assert.equal(o.kept.length, secrets.length);
  assert.deepEqual(o.kept, secrets);
  assert.equal(o.parts[0], 'Alicia: Hi!');
  assert.equal(typeof o.parts.at(-1), 'string');
  const seen = JSON.stringify(o.parts);
  for (const no of ['/desk', 'example.com', 'secret', '[[', '@v3', 'B-004', 'hidden', '\u202e', 'p-0123', 'b-0011'])
    assert.ok(!seen.includes(no), `${no} went out: ${seen}`);
  assert.ok(seen.includes(PRIVATE));
  assert.deepEqual(L.close(o, sentBack(o)), {
    body: ['Alicia: Hi!', ...secrets, 'https://other.org/a stays, and [so](https://other.org/b)'].join('\n'),
  });
});

test('a comment over several lines stays whole, also one that never ends', () => {
  const text = 'a\nb <!-- c\nsecret\nd --> e\nf\n<!-- g\nsecret';
  const o = L.open(text);
  assert.ok(!JSON.stringify(o.parts).includes('secret'));
  assert.equal(L.close(o, ['new', ...sentBack(o).slice(1)]).body, text.replace('a', 'new'));
});

test('two lines that look the same stay apart, and none can be left out, moved or sent twice', () => {
  const o = L.open('[x](/desk/file/1)\nx\n[x](/desk/file/2)');
  assert.deepEqual(
    o.parts.map((p) => p.text ?? p),
    ['x', 'x', 'x'],
  );
  assert.equal(L.close(o, [0, 'more', 1]).body, '[x](/desk/file/1)\nmore\n[x](/desk/file/2)');
  for (const bad of [['x', 'x', 'x'], [0, 'x'], [1, 'x', 0], [0, 0, 1], [0, 1, 1], [0, 1, 2], [], [0, 1.5]])
    assert.ok(L.close(o, bad).no, JSON.stringify(bad));
  for (const bad of [null, 'x', [0, { cut: 1 }], [0, null, 1]]) assert.equal(L.close(o, bad).no, 'form');
});

test('nothing a friend writes leads into Hetu, ties itself to a note, or hides', () => {
  const o = L.open('start');
  const as = (x) => L.close(o, [x]).body;
  assert.equal(as('![pixel](https://spy.example.org/a.png)'), 'pixel');
  assert.equal(as('[here](https://other.org/a "t")'), 'here (https://other.org/a)');
  assert.equal(as('[here](/desk/file/1)'), 'here');
  assert.equal(as('[[Diary]]'), 'Diary');
  assert.equal(as('[[[[Diary]]]]'), 'Diary');
  assert.equal(as('B-004'), 'B 004');
  assert.equal(as('a <!-- b'), 'a  b');
  assert.equal(as('<<!--!-- b'), ' b');
  assert.equal(as('[k]: https://other.org'), 'k: https://other.org');
  assert.equal(as('a\u202eb\u200bc\u0000'), 'abc');
  assert.equal(as('👩‍🚀 你好 **Alicia:** hi'), '👩‍🚀 你好 **Alicia:** hi');
  assert.ok(!as('<img src=x onerror=alert(1)>').includes('<img'));
  for (const x of ['a\nb', 'a\r\nb', 'a\u2028b']) assert.equal(as(x), 'a\nb');
  // It reads the same the next time, so no line of theirs is one they can't change.
  for (const x of ['![a](https://x.org/1)', 'x [[y]] B-123 /desk/a', '[a]: b', 'hetu.example.com/x'])
    assert.equal(L.open(as(x)).kept.length, 0, as(x));
});

test('a friend can’t hide or uncover a line with what they write around it', () => {
  const o = L.open('a\n<!-- secret -->\nb');
  assert.equal(L.close(o, ['a <!--', 0, '--> b']).body, 'a \n<!-- secret -->\n b');
});
