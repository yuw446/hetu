// The name they give a card (desk/cards/dress.js), and what else has to know of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calledIn, calledWith, cleanName, MAX_CALLED } from '../../desk/cards/dress.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { asksFor, difference, inWords, takeBack } from '../../desk/boards/undo.js';
import { did } from '../../desk/boards/history.js';
import { copyOf } from '../../desk/boards/copy.js';
import { onlyUse } from '../../desk/boards/fixed.js';

const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
const of = (app, name, more = {}) =>
  migrate({ v: LAYOUT_VERSION, panes: [pane('a', app, { name, ...more })] }).panes[0];

test('a name is one line without what can’t be seen', () => {
  assert.equal(cleanName('  Warm \n light\u202E  '), 'Warm light');
  assert.equal(cleanName('暖光'), '暖光');
  assert.equal(cleanName('x'.repeat(99)).length, MAX_CALLED);
  for (const none of ['', '  ', '\u202E', null, undefined, 5, ['a']]) assert.equal(cleanName(none), '');
});
test('any card keeps a name, over its own title; a stack, a Records card and a loop have only the one', () => {
  for (const app of ['slider', 'ai', 'note', 'made', 'invento', 'filter'])
    assert.equal(of(app, 'Warmth').name, 'Warmth', app);
  assert.equal(of('slider', '  ').name, undefined);
  for (const app of ['records', 'loop']) {
    const p = of(app, 'Mine', { title: 'Its own' });
    assert.deepEqual([p.name, p.title], [undefined, 'Its own']);
  }
  assert.equal(calledIn({ app: 'ai', title: 'Write a haiku', name: 'Poet' }), 'Poet');
  assert.equal(calledIn({ app: 'ai', title: 'Write a haiku' }), 'Write a haiku');
  assert.equal(calledIn({ app: 'slider' }), '');
  assert.equal(calledIn(undefined), '');
  assert.equal(
    calledWith({ app: 'made', name: 'Hetu asks' }, 'Labels'),
    'Hetu asks (Labels)',
    'a custom card always says whose code it is',
  );
});
test('a page from before names doesn’t take them off, and one that knows them can', () => {
  const stored = migrate({ v: LAYOUT_VERSION, panes: [pane('a', 'slider', { name: 'Warmth' }), pane('b', 'slider')] });
  const sent = (v) =>
    keepLook({ v, panes: [pane('a', 'slider'), pane('b', 'slider')] }, stored).panes.map((p) => p.name);
  assert.deepEqual(sent(49), ['Warmth', undefined]);
  assert.deepEqual(sent(30), ['Warmth', undefined]);
  assert.deepEqual(sent(LAYOUT_VERSION), [undefined, undefined]);
});
test('renaming is one step back, said as that, without drawing the card again; a sensitive card asks first', () => {
  const doc = (more) => ({
    name: 'B',
    layout: { panes: [pane('a', 'made', { made: 'abcdef', ...more })], cables: [], deck: ['a'] },
  });
  const d = difference(doc(), doc({ name: 'Warmth' })),
    r = takeBack(d, doc({ name: 'Warmth' }));
  assert.equal(
    inWords(d, () => 'Warmth'),
    'renamed “Warmth”',
  );
  assert.equal(r.doc.layout.panes[0].name, undefined);
  assert.deepEqual([[...r.ids], [...r.redraw]], [['a'], []]);
  assert.deepEqual([...asksFor(d)], ['a']);
  assert.equal(onlyUse(d), false, 'not in Play mode');
  assert.equal(did({ kind: 'set', sets: [{ key: 'name', was: null, now: 'Warmth' }] }), 'Renamed');
});
test('a copy keeps the name', () => {
  let n = 0;
  const l = migrate({ v: LAYOUT_VERSION, panes: [pane('a', 'slider', { name: 'Warmth' })] });
  assert.equal(copyOf(l, ['a'], () => `n${++n}`).panes[0].name, 'Warmth');
});
