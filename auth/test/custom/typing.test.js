// What the code editor does with the text (desk/custom/typing.js), and the marks it draws (desk/custom/code.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  find,
  nextFound,
  replaceFound,
  langAt,
  comment,
  moveLines,
  pair,
  unpair,
  newLine,
  matching,
} from '../../desk/custom/typing.js';
import { colours, withMarks } from '../../desk/custom/code.js';

/** A text with | at the caret, or two around what's selected → what an edit makes of it, written the same way. */
const act = (marked, fn) => {
  const a = marked.indexOf('|'),
    rest = marked.replace('|', ''),
    second = rest.indexOf('|'),
    b = second < 0 ? a : second,
    code = rest.replace('|', '');
  const x = fn(code, a, b);
  if (!x) return null;
  const out = code.slice(0, x.from) + x.text + code.slice(x.to);
  return x.a === x.b
    ? `${out.slice(0, x.a)}|${out.slice(x.a)}`
    : `${out.slice(0, x.a)}|${out.slice(x.a, x.b)}|${out.slice(x.b)}`;
};

test('finding and replacing: any capitals unless told apart, nothing read as a pattern, all in one edit', () => {
  assert.deepEqual(find('a.b A.B axb', 'a.b'), [
    [0, 3],
    [4, 7],
  ]);
  assert.deepEqual(find('a.b A.B axb', 'a.b', { exact: true }), [[0, 3]]);
  assert.deepEqual(find('x', ''), []);
  assert.equal(find('$1 (a) [b] \\ / -', '\\ / -').length, 1);
  const found = find('one two one', 'one');
  assert.equal(nextFound(found, 1), 1);
  assert.equal(nextFound(found, 9), 0);
  assert.equal(
    act('|one two one', (c) => replaceFound(c, find(c, 'one'), '$&1')),
    '$&1 two $&1|',
  );
  assert.equal(replaceFound('x', [], 'y'), null);
});

test('comments follow the language of their place, and come off again', () => {
  const page = '<p>a</p>\n<style>\n  p { }\n</style>\n<script>\n  go();\n</script>\n<b>';
  assert.deepEqual(
    ['<p>a', 'p {', 'go', '<b>'].map((t) => langAt(page, page.indexOf(t))),
    ['html', 'css', 'js', 'html'],
  );
  assert.equal(langAt('const a = 1', 5), 'js');
  const twice = (m) => {
    const once = act(m, comment);
    return [once, act(once, comment)];
  };
  assert.deepEqual(twice('  a|b();'), ['  // a|b();', '  a|b();']);
  assert.deepEqual(twice('|a\n\n  b\n|c'), ['|// a\n\n//   b|\nc', '|a\n\n  b|\nc']);
  assert.deepEqual(twice('<p>|a</p>'), ['<!-- <p>|a</p> -->', '<p>|a</p>']);
  assert.equal(act('<p>|a <!-- b --> c</p>', comment), null, 'no comment inside a comment');
  assert.equal(act('|', comment), null);
});

test('lines move and are copied, with the caret, and stop at the ends', () => {
  const up = (c, a, b) => moveLines(c, a, b, -1),
    down = (c, a, b) => moveLines(c, a, b, 1);
  assert.equal(act('a\nb|b\nc', up), 'b|b\na\nc');
  assert.equal(act('a\nb|b\nc', down), 'a\nc\nb|b');
  assert.equal(act('a|\nb', up), null);
  assert.equal(act('a\nb|', down), null);
  assert.equal(act('a\n|b\nc\n|d', down), 'a\nd\n|b\nc|');
  assert.equal(act('\n|x', up), '|x\n');
  assert.equal(
    act('a|a\nb', (c, a, b) => moveLines(c, a, b, 1, true)),
    'aa\na|a\nb',
  );
  assert.equal(
    act('a|a\nb', (c, a, b) => moveLines(c, a, b, -1, true)),
    'a|a\naa\nb',
  );
});

test('brackets and quotes close themselves, only where that helps', () => {
  const press = (key, ours) => (c, a, b) => pair(c, a, b, key, ours);
  assert.equal(act('f|', press('(')), 'f(|)');
  assert.equal(act('f|x', press('(')), null);
  assert.equal(act('|ab|', press('"')), '"|ab|"');
  assert.equal(act('don|', press("'")), null, 'an apostrophe');
  assert.equal(act('a = |', press("'")), "a = '|'");
  assert.equal(act('f(|)', press(')', true)), 'f()|');
  assert.equal(act('f(|)', press(')')), null, 'one they typed themselves is typed again');
  assert.equal(act('f(|)', unpair), 'f|');
  assert.equal(act('f(|x)', unpair), null);
  assert.equal(act('  if (a) {|}', newLine), '  if (a) {\n    |\n  }');
  assert.equal(act('  a|', newLine), '  a\n  |');
  assert.equal(act('a|', newLine), null);
});

test('a bracket finds its other half, past those in words and comments', () => {
  const at = (c, i) => matching(colours(c), i),
    code = 'f({ a: ")" /* } */ })';
  assert.deepEqual(at(code, 1), [1, code.length - 1]);
  assert.deepEqual(at(code, code.length), [code.length - 1, 1]);
  assert.deepEqual(at(code, 3), [2, code.length - 2]);
  assert.equal(at('(]', 0), null);
  assert.equal(at('(', 1), null);
  assert.equal(at('ab', 1), null);
});

test('marks cut the colours and lose no text', () => {
  const runs = [
    ['word', 'const'],
    ['', ' a = '],
    ['number', '12'],
  ];
  assert.deepEqual(withMarks(runs, [[3, 8, 'is-found']]), [
    [['is-word'], 'con'],
    [['is-word', 'is-found'], 'st'],
    [['is-found'], ' a '],
    [[], '= '],
    [['is-number'], '12'],
  ]);
  assert.deepEqual(
    withMarks(runs, [])
      .map(([, t]) => t)
      .join(''),
    'const a = 12',
  );
});
