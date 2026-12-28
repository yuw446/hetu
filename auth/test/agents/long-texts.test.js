// Long texts in a chat: which are cut short (desk/agents/talk-long.js), and the line ends of an agent's sentences (src/agents/board-lines.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstOf, isLong } from '../../desk/agents/talk-long.js';
import { lined, sentences } from '../../src/agents/board-lines.js';

test('ten lines show whole, more are cut short', () => {
  assert.equal(isLong('one\n'.repeat(9) + 'ten'), false);
  assert.equal(isLong('one\n'.repeat(10) + 'eleven'), true);
  assert.equal(isLong('a'.repeat(44 * 10)), false);
  assert.equal(isLong('a'.repeat(44 * 10 + 1)), true);
});

test('sentences keep their line ends, and what can’t be seen is still spelled out', () => {
  assert.equal(sentences(' One.\r\nTwo\u202E.\tThree. ', 100), 'One.\nTwo[U+202E]. Three.');
  assert.equal(sentences('abcdef', 4), 'abc…');
  assert.equal(sentences(undefined, 4), '');
});

test('texts kept from before get their line ends back, and nothing else changes', () => {
  assert.equal(lined('One.[U+000D][U+000A]Two.[U+000A][U+000A]Three[U+202E]'), 'One.\nTwo.\n\nThree[U+202E]');
  assert.equal(lined(null), '');
});

test('a text without a note shows its own first sentence', () => {
  assert.equal(
    firstOf('In START.draw, let 6 touches glow. Then more.\nAnd more.'),
    'In START.draw, let 6 touches glow.',
  );
  assert.equal(firstOf('## A heading\nText'), 'A heading');
  assert.equal(firstOf('先画。再写。'), '先画。');
  assert.equal(firstOf(`${'word '.repeat(60)}`), `${'word '.repeat(28).trim()}…`);
});
