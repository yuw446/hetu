// The letters that stand for a name in the narrow side bar (desk/boards/letters.js), and boards from before it was kept whether they were opened (src/boards/unopened.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { lettersOf } from '../../desk/boards/letters.js';
import { makeDesk } from '../../src/boards/desk.js';

test('a name’s letters: of two words, of one, of signs, and without the group’s own name', () => {
  for (const [name, letters, group] of [
    ['Hetu design', 'HD'],
    ['Red, part by part', 'RP'],
    ['lamplight', 'La'],
    ['节庆 guide', '节'],
    ['Festival guide 节庆', 'FG'],
    ['Festival 节庆', 'Fe'],
    ['3D', '3D'],
    ['A', 'A'],
    ['✨', '✨'],
    ['  ', '–'],
    ['Lamplight stairs', 'St', 'Lamplight'],
    ['Lamplight', 'La', 'Lamplight'],
    ['Hetu designs', 'HD', 'Hetu design'],
  ])
    assert.equal(lettersOf(name, group), letters, name);
});

test('boards that agents made before this was kept count as opened', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE desk_makers (email TEXT NOT NULL, board TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board))',
  );
  db.exec("INSERT INTO desk_makers VALUES ('fran@example.com', 'old', 'Claude', 5)");
  const desk = makeDesk({ db });
  desk.put('fran@example.com', 'old', { name: 'Old', position: 1, layout: { panes: [], cables: [] } });
  assert.deepEqual(desk.makers('fran@example.com'), { old: { name: 'Claude', at: 5 } });
});
