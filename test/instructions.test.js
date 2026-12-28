// What agents are told: only of the apps linked here, and always by the owner's name. A Hetu of someone else's puts its owner's name
// where Fran's stands, so a "she" or "her" would be about the wrong person.
import test from 'node:test';
import assert from 'node:assert/strict';
import { instructionsFor } from '../src/door.js';
import { makePeople } from '../src/people.js';
import { makeBoards } from '../src/boards.js';

test('the instructions name the linked apps, and no others', () => {
  const all = instructionsFor({ apps: ['invento', 'garden', 'erb', 'pieces', 'todo'], boards: true });
  for (const x of [
    'Invento (things',
    'thought garden',
    'pieces (notes',
    'erb (Chinese',
    'to-do app',
    'invento_',
    'start_here',
  ])
    assert.ok(all.includes(x), x);
  const one = instructionsFor({ apps: ['pieces'], boards: true });
  assert.ok(one.includes('pieces_') && one.includes('desk_docs'));
  assert.doesNotMatch(one, /invento|garden|\berb\b|to-do|undefined|false|null|, and and/i);
  assert.doesNotMatch(instructionsFor(), /start_here|pending_messages|undefined|false/);
});

test('no tool calls the owner “she” or “her”', () => {
  const tools = [
    ...makePeople({ url: 'http://127.0.0.1:1', token: 'x' }).tools,
    ...makeBoards({ url: 'http://127.0.0.1:1', token: 'x' }).tools,
  ];
  assert.ok(tools.length > 10);
  for (const t of tools) assert.doesNotMatch(JSON.stringify(t), /\b(she|hers?|herself)\b/i, t.name);
});
