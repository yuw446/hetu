// The boards to look at (look in src/boards/desk.js): the same as list's, kept until a board changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';

const E = 'fran@example.com',
  boot = () => {
    const db = new DatabaseSync(':memory:'),
      desk = makeDesk({ db });
    desk.list(E);
    return { db, desk };
  };
const slider = (id, x = 0) => ({ id, app: 'slider', x, y: 0, w: 288, h: 168 });
const save = (desk, id, panes, more = {}) => {
  const b = desk.list(E).find((x) => x.id === id),
    r = desk.put(E, id, { name: 'B', position: 1, version: b?.version, layout: { panes, cables: [] }, ...more });
  assert.equal(r.status, 200);
};

test('it’s what list gives, after every kind of change', () => {
  const { db, desk } = boot(),
    same = () => assert.deepEqual(desk.look(E), desk.list(E));
  same();
  save(desk, 'two', [slider('a')]);
  same();
  save(desk, 'two', [slider('a', 40), slider('b')], { name: 'Else', position: 0 });
  same();
  assert.deepEqual(desk.look(E.toUpperCase()), desk.list(E));
  db.prepare("UPDATE desk_boards SET name = 'by hand' WHERE id = 'two'").run();
  same(); // whatever wrote it, and without a new version
  desk.remove(E, 'two');
  same();
  assert.equal(desk.look(E).length, 1);
  assert.deepEqual(
    desk.look('new@example.com').map((b) => b.id),
    ['desk'],
    'somebody new gets a board here too',
  );
});

test('the same boards again until one changes, and then only that one is new', () => {
  const { desk } = boot();
  save(desk, 'two', [slider('a')]);
  const was = desk.look(E);
  assert.equal(desk.look(E), was);
  save(desk, 'two', [slider('a', 80)]);
  const now = desk.look(E),
    at = (all, id) => all.find((b) => b.id === id);
  assert.notEqual(now, was);
  assert.equal(at(now, 'desk'), at(was, 'desk'));
  assert.notEqual(at(now, 'two'), at(was, 'two'));
  assert.equal(at(was, 'two').layout.panes[0].x, 0, 'who still holds the old ones sees them as they were');
});

test('nobody can change them, and list’s are one’s own to change', () => {
  const { desk } = boot();
  save(desk, 'two', [slider('a')]);
  const b = desk.look(E).find((x) => x.id === 'two');
  assert.throws(() => {
    b.layout.panes[0].x = 5;
  }, TypeError);
  assert.throws(() => {
    b.layout.panes.push(1);
  }, TypeError);
  assert.throws(() => desk.look(E).pop(), TypeError);
  const mine = desk.list(E).find((x) => x.id === 'two');
  mine.layout.panes[0].x = 5;
  assert.equal(desk.look(E).find((x) => x.id === 'two').layout.panes[0].x, 0);
});
