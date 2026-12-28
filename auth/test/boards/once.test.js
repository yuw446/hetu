import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeOnce } from '../../src/boards/once.js';
import { makeDesk } from '../../src/boards/desk.js';
import { unread } from '../../src/boards/unread.js';

const setup = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE marks (id TEXT)');
  let t = 0,
    worked = 0;
  const once = makeOnce({ db, now: () => t }),
    ids = () =>
      once('ids', 'fran', () => {
        worked++;
        return db
          .prepare('SELECT id FROM marks')
          .all()
          .map((r) => r.id);
      });
  return { db, ids, later: (ms) => (t += ms), worked: () => worked };
};

test('an answer is kept until something is written, whatever it is', () => {
  const { db, ids, worked } = setup();
  ids();
  ids();
  assert.equal(worked(), 1);
  db.exec("INSERT INTO marks VALUES ('a')");
  assert.deepEqual(ids(), ['a']);
  db.exec('CREATE TABLE other (x)');
  db.exec('INSERT INTO other VALUES (1)');
  ids();
  assert.equal(worked(), 3);
});

test('nothing from a change that is taken back stays', () => {
  const { db, ids } = setup();
  assert.deepEqual(ids(), []);
  db.exec("SAVEPOINT apart; INSERT INTO marks VALUES ('tried')");
  assert.deepEqual(ids(), ['tried']);
  db.exec('ROLLBACK TO apart; RELEASE apart');
  assert.deepEqual(ids(), []);
});

test('after a second it is worked out again', () => {
  const { ids, later, worked } = setup();
  ids();
  later(1001);
  ids();
  assert.equal(worked(), 2);
});

test('a card marked as private is closed at once, and one that was changed by whoever asked is not', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    e = 'fran@example.com';
  desk.list(e);
  assert.equal(unread(desk, e).cards.size, 0);
  unread(desk, e).cards.add('mine');
  desk.privateCards(e).add('mine');
  assert.equal(unread(desk, e).cards.size, 0);
  assert.ok(!desk.privateCards(e).has('mine'));
  db.prepare("INSERT INTO desk_sensitive (email, card, at, kind) VALUES (?, 'p-1', 1, 'private')").run(e);
  assert.deepEqual([...unread(desk, e).cards], ['p-1']);
  db.exec('DELETE FROM desk_sensitive');
  assert.equal(unread(desk, e).cards.size, 0);
});
