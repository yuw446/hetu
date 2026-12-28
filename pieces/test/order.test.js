import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPart, turned, withPart } from '../src/order.js';

test('the empty lines round a text go, and what its first line is set in by stays', () => {
  assert.equal(
    withPart('\r\n \t\n\n  set in\n\nlast \n \n', [], '\n\none more\n', false),
    '  set in\n\nlast\n\none more',
  );
  assert.equal(withPart(' \n\t\n', [], 'first', false), 'first');
  assert.equal(withPart(null, [], 'first', true), 'first');
});

test('a long run of spaces doesn’t hold the notes up', () => {
  const run = ' '.repeat(100_000);
  for (const body of [`one${run}two\n\nthree`, `${run}one\n\nthree`, `${run}\n${run}\none\n\nthree${run}`, run]) {
    const at = performance.now();
    turned(body, [body]);
    withPart(body, ['', body], 'more', true);
    withPart(body, ['', body], 'more', false);
    hasPart(body, 'three');
    assert.ok(performance.now() - at < 1000, `${Math.round(performance.now() - at)} ms`);
  }
  assert.equal(turned(`one${run}two\n\nthree`, []), `three\n\none${run}two`);
});
