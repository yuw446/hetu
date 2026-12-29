// Colours for code in a card's field (desk/shared/tint.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeReader } from '../../desk/shared/tint.js';
import { framePage } from '../../src/custom/made.js';

const seen = (text, how) => makeReader(how)(text).map(([kind, from, to]) => `${kind} ${text.slice(from, to)}`);

test('a line of a script: its call, its numbers, its quotes and its comment', () => {
  assert.deepEqual(seen('_plug = pipe(8.8 - gap, 2) | align(z, "min")  # 4 to 20 "mm"', { comment: '#' }), [
    'call pipe',
    'number 8.8',
    'number 2',
    'call align',
    'text "min"',
    'comment # 4 to 20 "mm"',
  ]);
});
test('what looks like one thing and is another', () => {
  assert.deepEqual(seen("don't cut the strip's end"), [], 'an apostrophe starts no text');
  assert.deepEqual(seen('"open\nbox(1)'), ['call box', 'number 1'], 'nor a quote that isn’t closed on its line');
  assert.deepEqual(seen('z0 = x2 + v1.5'), [], 'a number in a name');
  assert.deepEqual(seen('"a # b"', { comment: '#' }), ['text "a # b"']);
  assert.deepEqual(seen('{ "size": 12, "name": "cap" }'), ['number 12', 'text "cap"'], 'a name in JSON is plain');
  assert.deepEqual(seen('a // b\n/* c\nd */ if (e)', { words: ['if'] }), [
    'comment // b',
    'comment /* c\nd */',
    'word if',
  ]);
  assert.deepEqual(seen('-- a\n# b', { comment: ['--', '#'] }), ['comment -- a', 'comment # b']);
});
test('a long text that never closes what it opens is read quickly', () => {
  const from = performance.now();
  for (const bit of ['"', "'", '`', '/*', '\\"', '1e', '((', '" '])
    makeReader()(bit.repeat(Math.floor(40_000 / bit.length)));
  assert.ok(performance.now() - from < 2000, `${performance.now() - from} ms`);
});
test('only a card that names it gets the lines for it', () => {
  assert.doesNotMatch(framePage('<p>x</p>'), /function tintField/);
  for (const code of ["hetu.code('#a')", "hetu.code?.('#a')", "hetu.code('#a'); hetu.space(b)"]) {
    const page = framePage(`<textarea id="a"></textarea><script>${code}</script>`);
    assert.match(page, /function tintField/);
    for (const [, script] of page.matchAll(/<script>([\s\S]*?)<\/script>/g))
      assert.doesNotThrow(() => new Function(script));
  }
});
