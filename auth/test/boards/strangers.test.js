// Whose file a card came in (src/boards/strangers.js): from someone else, or sent by one's own AI, which only changes the words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeStrangers } from '../../src/boards/strangers.js';

const E = 'fran@example.com',
  C = `c-${'1'.repeat(16)}`,
  board = (id, ...panes) => ({ id, name: id, layout: { panes: panes.map((p) => (p.id ? p : { id: p })) } });

test('who sent a card is known for the very cards that came, and is never guessed', () => {
  const boards = [board('b-sent', 'p-1', 'p-new'), board('b-file', 'p-2')],
    s = makeStrangers({ db: new DatabaseSync(':memory:'), look: () => boards });
  s.markGiven(E, ['b-sent', 'p-1'], C);
  s.markGiven(E, ['b-file', 'p-2']);
  const g = s.given(E, new Set(['a-given'])),
    [sent, file] = boards;
  for (const b of boards) {
    assert.ok(g.board(b));
    for (const p of b.layout.panes) assert.ok(g.card(p, b), 'sent or not, it’s a stranger’s');
  }
  assert.equal(g.conn({ id: 'p-1' }, sent), C);
  assert.equal(g.conn({ id: 'p-new' }, sent), C, 'added to that board since');
  assert.equal(g.conn({ id: 'p-1' }, board('b-own')), C, 'moved to another');
  assert.equal(g.conn({ id: 'p-2' }, file), '');
  assert.equal(g.conn({ id: 'p-2' }, sent), '', 'someone else’s, moved to a board an AI sent');
  assert.equal(g.conn({ id: 'p-3', made: 'a-given' }, sent), '');
  assert.equal(g.conn({ id: 'p-4', board: 'b-file' }, sent), '');
  s.markGiven(E, ['p-2'], C);
  assert.equal(s.given(E).conn({ id: 'p-2' }, file), '', 'what came from someone else stays so');
});
test('boards sent before this was kept are found by what Hetu recorded then', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE desk_given (email TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (email, id));
    CREATE TABLE desk_sent_boards (id TEXT, email TEXT, conn TEXT, name TEXT, cards INTEGER, text TEXT, state TEXT, board TEXT, at INTEGER, ended INTEGER)`);
  const add = db.prepare('INSERT INTO desk_given VALUES (?, ?)');
  for (const id of ['b-0', 'p-0', 'b-1', 'b-2', 'p-1', 'p-2', 'p-3', 'b-9', 'p-9']) add.run(E, id);
  const sent = db.prepare("INSERT INTO desk_sent_boards VALUES (?, ?, ?, 'x', ?, '', ?, ?, 0, 0)");
  sent.run('1', E, C, 2, 'added', 'b-1');
  sent.run('2', E, C, 1, 'no', 'b-9');
  makeStrangers({ db, look: () => [] });
  makeStrangers({ db, look: () => [] });
  assert.deepEqual(
    db
      .prepare("SELECT id FROM desk_given WHERE conn != ''")
      .all()
      .map((r) => r.id),
    ['b-1', 'b-2', 'p-1', 'p-2'],
  );
});
