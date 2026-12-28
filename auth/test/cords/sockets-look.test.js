import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deskText } from '../source.js';

const css = deskText('desk.css').replace(/\/\*[\s\S]*?\*\//g, '');
test('nothing on the desk takes the names of the upstream and downstream colours for something else, or their icons lose their colour', () => {
  for (const name of ['--up', '--down'])
    assert.equal([...css.matchAll(new RegExp(`(?<![\\w-])${name}:`, 'g'))].length, 1, name);
});
