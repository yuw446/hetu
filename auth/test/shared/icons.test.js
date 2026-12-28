import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, KINDS } from '../../desk/shared/icons.js';
import { MORE_ICONS } from '../../desk/shared/more-icons.js';
import { portTypes } from '../../desk/cords/patch.js';
import { deskFile, deskScripts } from '../source.js';

test('every icon the desk asks for by name is in the set', () => {
  for (const f of deskScripts) {
    const code = deskFile(f);
    for (const [, name] of code.matchAll(/(?:\biconButton\(|\bicon\(|\bicon: )'([^']+)'/g))
      if (f !== 'shared/menu.js') assert.ok(ICONS[name], `${f} uses "${name}"`);
  }
});
test('icons are drawings and nothing else', () => {
  for (const [name, d] of Object.entries(ICONS)) assert.match(d, /^M[\dMmLlHhVvCcAaZz .,-]+$/, name);
  for (const [name, d] of Object.entries(MORE_ICONS)) assert.match(d, /^M[\dMmLlHhVvCcSsQqTtAaZz .,-]+$/, name);
});
test('every type of port has a mark of its own', () => {
  assert.deepEqual(Object.keys(KINDS).sort(), portTypes().sort());
  assert.equal(new Set(Object.values(KINDS).map((k) => JSON.stringify(k))).size, Object.keys(KINDS).length);
  for (const k of Object.values(KINDS))
    for (const [how, d] of Object.entries(k)) {
      assert.match(how, /^(line|solid)$/);
      assert.match(d, /^M[\dMmLlHhVvCcAaZz .,-]+$/);
    }
});
