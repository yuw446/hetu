import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupsOf, lasted, running } from '../../desk/agents/chat.js';

const step = (id) => ({ id, kind: 'step', text: id, icon: 'globe', state: 'done' });
test('steps in a row are one group, and what a person said or was asked parts them', () => {
  const g = groupsOf([
    { id: 'a', kind: 'you', text: 'go' },
    step('1'),
    step('2'),
    { id: 'b', kind: 'you', text: 'faster' },
    step('3'),
    { id: 'q', kind: 'ask' },
    step('4'),
    { id: 'z', kind: 'answer', text: 'done' },
  ]);
  assert.deepEqual(
    g.map((x) => (x.kind === 'steps' ? x.steps.map((s) => s.id).join('') : x.id)),
    ['a', '12', 'b', '3', 'q', '4', 'z'],
  );
  assert.equal(new Set(g.map((x) => x.id)).size, g.length, 'each has an id of its own, that stays as steps are added');
  assert.equal(groupsOf([step('1')])[0].id, groupsOf([step('1'), step('2')])[0].id);
});
test('how long something took, to read at a glance', () => {
  assert.deepEqual([0, 20, 400, 9940, 9960, 59_400, 59_600, 125_000].map(lasted), [
    '0.0 s',
    'under 0.1 s',
    '0.4 s',
    '9.9 s',
    '10 s',
    '59 s',
    '1:00',
    '2:05',
  ]);
  assert.deepEqual([-5, 900, 1000, 59_999, 60_000, 3_605_000].map(running), [
    '0 s',
    '0 s',
    '1 s',
    '59 s',
    '1:00',
    '60:05',
  ]);
});
