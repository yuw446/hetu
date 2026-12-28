// Where a custom card came from, the beginning of its story (src/custom/beginning.js, desk/agents/beginning.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { beginningText } from '../../desk/agents/beginning.js';
import { lineOf, titleOf } from '../../desk/agents/card-story.js';

const E = 'fran@example.com';
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  const says = (id) => beginningText(made.beginning(E, id));
  return { db, made, says };
}
const code = { name: 'Dial', about: '', code: 'one', hosts: [], ports: { in: [], out: [] }, dress: {} };

test('each way a card comes in is the beginning of its story', async () => {
  const { made, says } = boot();
  const ai = made.tool(E, 'artifact_make', { name: 'A', code: 'a' }).artifact;
  assert.equal(says(ai), 'Made by an AI');
  assert.ok(made.beginning(E, ai).at > 0);
  assert.equal(says((await made.paste(E, 'b', 'B')).made.id), 'Pasted in by you');
  assert.equal(says(made.takeLinked(E, 'c', 'C').made.id), 'Came from a link');
  const kept = await made.bringBack(E, '', code, 'library');
  assert.equal(says(kept.made.id), 'Copied from your library');
  // The same code again is the same card, and keeps its beginning.
  const again = await made.bringBack(E, '', code, 'package', 'Dials');
  assert.equal(again.made.id, kept.made.id);
  assert.equal(says(kept.made.id), 'Copied from your library');
  const packed = await made.bringBack(E, '', { ...code, code: 'two' }, 'package', 'Dials');
  assert.equal(says(packed.made.id), 'Came in the package “Dials”');
  const file = made.takeIn(E, { name: 'F', code: 'f' }).artifact;
  assert.equal(says(file), 'Came in a file');
  made.cameWith(
    E,
    [{ name: 'Room', cards: [{ code: 'k1' }] }],
    new Map([
      ['k1', file],
      ['k2', ai],
    ]),
    new Set([ai]),
  );
  assert.equal(says(file), 'Came with the board “Room”');
  assert.equal(says(ai), 'Made by an AI');
  assert.equal(made.beginning(E, 'a000000000000'), null);
});

test('a card from before says only what is known of it', () => {
  const { db, made, says } = boot();
  const own = made.tool(E, 'artifact_make', { name: 'A', code: 'a', author: 'you' }).artifact;
  assert.equal(says(own), 'Added by you');
  const id = made.tool(E, 'artifact_make', { name: 'B', code: 'b' }).artifact;
  made.tool(E, 'artifact_update', { artifact: id, code: 'b2', from_version: 1 });
  db.prepare('DELETE FROM desk_made_versions WHERE id = ? AND n = 1').run(id);
  assert.deepEqual(made.beginning(E, id), { how: 'unknown' });
  assert.equal(says(id), 'Its first version isn’t kept any more');
});

test('the line of a story ends with the beginning', () => {
  const began = { how: 'board', name: 'Room', at: 1 },
    v = (n) => ({ n, at: n, by: 'file' }),
    said = (x) => lineOf(x).map((y) => [y.n, titleOf(y).text]);
  const fix = { what: 'No flash', kind: 'fix', version: 2, by: 'ai', at: 2 };
  assert.deepEqual(said({ versions: [v(1), v(2)], notes: [fix], began }), [
    [2, 'No flash'],
    [1, 'Came with the board “Room”'],
  ]);
  assert.deepEqual(said({ versions: [v(2)], notes: [fix], began: { how: 'unknown' } }), [
    [2, 'No flash'],
    [1, 'Its first version isn’t kept any more'],
  ]);
  // An AI's own note on the first version says more than that an AI made it.
  const note = { what: 'A dial', kind: 'new', version: 1, by: 'ai', at: 1 };
  assert.deepEqual(said({ versions: [v(1)], notes: [note], began: { how: 'ai', at: 1 } }), [[1, 'A dial']]);
  assert.deepEqual(said({ versions: [v(2)], notes: [note], began: { how: 'unknown' } }), [
    [2, 'No note'],
    [1, 'A dial'],
  ]);
});
