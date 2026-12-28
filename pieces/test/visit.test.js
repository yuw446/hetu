// What a friend writes in a note during a live show (auth/src/friends/writing.js), as the notes keep it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore, Invalid } from '../src/store.js';

const FRAN = 'fran@example.com';
let clock = 1_700_000_000_000;
const fresh = () => openStore(':memory:', { now: () => (clock += 1000) });

test('a visitor’s words are a version under their id, on the version they had, and the note says so from then on', () => {
  const s = fresh(),
    run = 'a'.repeat(24),
    by = 'visitor:0123456789ab',
    n = s.createNote(FRAN, { text: '# Alicia\n\nHello', by: FRAN });
  assert.throws(() => s.visit(FRAN, n.id, { only: 1, body: 'x', by: 'mira@example.com', run }), Invalid);
  assert.equal(s.visit(FRAN, n.id, { only: 7, body: 'x', by, run }), null);
  const v = s.visit(FRAN, n.id, { only: 1, body: 'Hello\n\nHi there', by, run });
  assert.deepEqual([v.version, v.title, v.meta.visited], [2, 'Alicia', true]);
  assert.equal(s.history(FRAN, n.id).versions[0].by, by);
  assert.match(s.version(FRAN, n.id, 1).content, /Hello/);
  assert.equal(s.saveNote(FRAN, n.id, { text: '# Alicia\n\nAll mine', by: FRAN }).meta.visited, true);
  assert.equal(s.restore(FRAN, n.id, 1, FRAN).meta.visited, true);
});
