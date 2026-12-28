// Where Hetu's code can be got (SOURCE_URL): the public copy's licence asks for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceOf } from '../../src/routes/pages.js';
import { bootAuth } from '../helpers.js';

test('the first page leads to the code', async (t) => {
  const { call } = await bootAuth(t, { dev: '', source: 'https://example.com/hetu' });
  assert.match(await (await call('/account')).text(), /<a href="\/source">Source code<\/a>/);
  const r = await call('/source');
  assert.equal(r.headers.get('location'), 'https://example.com/hetu');
});

test('without an address there’s no link and no page', async (t) => {
  const { call } = await bootAuth(t, { dev: '' });
  assert.doesNotMatch(await (await call('/account')).text(), /\/source/);
  assert.equal((await call('/source')).status, 404);
});

test('only a plain https address counts', () => {
  assert.equal(sourceOf('https://example.com/a/b-c'), 'https://example.com/a/b-c');
  for (const x of [undefined, '', 'http://example.com', 'javascript:alert(1)', 'https://a.b/"><x', ' https://a.b'])
    assert.equal(sourceOf(x), '', String(x));
});
