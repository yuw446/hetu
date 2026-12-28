// How what's written in a chat's field is drawn (desk/agents/chat-marks.js): the text stays as it is, and every sign keeps its place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasBlocks, marksOf } from '../../desk/agents/chat-marks.js';
import { parts } from '../../desk/notes/markdown.js';

/** Each span as 'class:words'. */
const drawn = (text, links) => marksOf(text, links).spans.map((s) => `${s.class}:${text.slice(s.from, s.to)}`);
const kinds = (text) => marksOf(text).lines.map((l) => l?.class || '');

test('words in a line, with their signs', () => {
  assert.deepEqual(drawn('a **b** c'), ['m-sign:**', 'm-sign:**', 'm-strong:b']);
  assert.deepEqual(drawn('**灯**亮'), ['m-sign:**', 'm-sign:**', 'm-strong:灯']);
  assert.deepEqual(drawn('`a*b*`'), ['m-sign:`', 'm-sign:`', 'm-code:a*b*']);
  assert.deepEqual(drawn('**a *b***').at(-1), 'm-em:b');
  assert.deepEqual(
    drawn('~~x~~ _y_').filter((x) => !x.startsWith('m-sign')),
    ['m-s:x', 'm-em:y'],
  );
  assert.deepEqual(drawn('[w](https://a.b)'), ['m-sign:[', 'm-sign:](https://a.b)', 'm-link:w']);
  assert.deepEqual(drawn('see https://a.b/c.'), ['m-link:https://a.b/c']);
});
test('what only looks like styling is left alone, as where it’s read', () => {
  for (const s of ['2 * 3 * 4', 'snake_case_x', 'a ** b', '#tag', '-5 degrees', '[a](javascript:x)', 'half **bold'])
    assert.deepEqual(drawn(s), [], s);
  assert.deepEqual(drawn('\\*a\\*'), ['m-sign:\\', 'm-sign:\\']);
  assert.deepEqual(parts('2 * 3 * 4'), ['2 * 3 * 4']);
});
test('lines: headings, lists, quotes and code', () => {
  const text = '# Plan\n- one\n  1. **two**\n- [ ] three\n> said\n---\n```js\n- a **b**\n```\nend';
  assert.deepEqual(kinds(text), ['m-head', 'm-item', 'm-item', 'm-item', 'm-quote', '', 'm-pre', 'm-pre', 'm-pre', '']);
  assert.deepEqual(
    marksOf(text).lines.map((l) => l?.hang || ''),
    ['', '- ', '  1. ', '- [ ] ', '> ', '', '', '', '', ''],
  );
  assert.ok(!drawn(text).includes('m-strong:b'), 'code is only code');
  assert.ok(drawn(text).includes('m-strong:two'));
  assert.ok(hasBlocks(text));
  assert.ok(!hasBlocks('Only **words**\nin two lines'));
});
test('where the links that are written out lead', () => {
  const leads = (text) => marksOf(text).leads.map((l) => [text.slice(l.from, l.to), l.words, l.href || l.wiki]);
  assert.deepEqual(leads('**[[card:a]]**, ![b c](https://x.y/?card=b) https://x.y/?board=c. `[[card:d]]`'), [
    ['[[card:a]]', '', 'card:a'],
    ['[b c](https://x.y/?card=b)', 'b c', 'https://x.y/?card=b'],
    ['https://x.y/?board=c', '', 'https://x.y/?board=c'],
  ]);
  assert.deepEqual(leads('```\n[[card:a]]\n```'), []);
});
test('a link that isn’t written out, also over two lines', () => {
  assert.deepEqual(drawn('ask Lamp now', [{ start: 4, end: 8, card: 'x' }]), ['m-place:Lamp']);
  assert.deepEqual(drawn('one\ntwo', [{ start: 0, end: 7 }]), ['m-link:one', 'm-link:two']);
});
