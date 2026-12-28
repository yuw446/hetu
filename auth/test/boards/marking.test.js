// Locked and private cards (src/boards/locks.js), how far a private one closes (spread.js), and what marking asks and says (marking.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMarking } from '../../src/boards/marking.js';
import { unread } from '../../src/boards/unread.js';

const E = 'fran@example.com';
const card = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 300, h: 200, ...more });
const cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
function world(panes, cables = []) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    b = desk.list(E)[0] || desk.look(E)[0];
  const id = b?.id || 'desk';
  const at = () => desk.list(E).find((x) => x.id === id);
  const save = (fn) => {
    const now = at() || { name: 'Desk', layout: { panes: [], cables: [] } };
    fn(now.layout);
    return desk.locks.during(
      () => {},
      () => desk.put(E, id, now),
    );
  };
  return {
    db,
    desk,
    id,
    at,
    save,
    marking: makeMarking({ desk }),
    begin: () =>
      save((l) => {
        l.panes = panes;
        l.cables = cables;
      }),
  };
}
const sorted = (x) => [...x].sort();

test('a locked card is read and not changed, a private one neither, and one from before the kinds is private', async () => {
  const w = world([card('a', 'note', { piece: 'aaaa1111' }), card('b', 'note', { piece: 'bbbb1111' })]);
  assert.equal((await w.begin()).status, 200);
  w.desk.locks.set(E, ['a'], 'locked');
  w.desk.locks.set(E, ['b'], 'private');
  assert.deepEqual(sorted(unread(w.desk, E).cards), ['b']);
  assert.deepEqual(sorted(w.desk.locks.list(E)), ['a', 'b']);
  assert.ok(w.desk.locks.agent(E, 'a'));
  w.db.exec("UPDATE desk_sensitive SET kind = ''");
  assert.deepEqual(sorted(unread(w.desk, E).cards), ['a', 'b']);
  w.db.exec("UPDATE desk_sensitive SET kind = 'something new'");
  assert.deepEqual(sorted(unread(w.desk, E).cards), ['a', 'b'], 'a kind this version doesn’t know');
});

test('what a private card feeds is closed, also after the cord is pulled or the card is gone, until its own mark is off', async () => {
  const w = world(
    [
      card('a', 'note', { piece: 'aaaa1111' }),
      card('ask', 'ai'),
      card('log', 'note', { piece: 'llll1111' }),
      card('twin', 'note', { piece: 'llll1111' }),
      card('end', 'ai'),
      card('other', 'note', { piece: 'oooo1111' }),
    ],
    [cord('a', 'ask'), cord('ask', 'log'), cord('twin', 'end')],
  );
  await w.begin();
  assert.deepEqual(
    w.marking
      .reach(E, ['a'])
      .closes.map((x) => x.id)
      .sort(),
    ['ask', 'end', 'log', 'twin'],
  );
  assert.deepEqual([...w.desk.rowCards(E)], [], 'looking closes nothing');
  w.desk.locks.set(E, ['a'], 'private');
  const closed = () => [sorted(unread(w.desk, E).cards), sorted(unread(w.desk, E).notes), sorted(w.desk.rowCards(E))];
  const all = closed();
  assert.deepEqual(all[0], ['a', 'log', 'twin']);
  assert.deepEqual(all[1], ['aaaa1111', 'llll1111']);
  assert.deepEqual(all[2], ['ask', 'end', 'log', 'twin']);
  assert.deepEqual(w.marking.marked(E).closed.sort(), ['ask', 'end', 'log', 'twin']);
  await w.save((l) => {
    l.cables = [];
  });
  assert.deepEqual(closed(), all);
  await w.save((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'a');
  });
  assert.deepEqual(closed()[1], all[1], 'a closed card can come back');
  w.desk.closed.forget(E, w.id, ['a']);
  assert.deepEqual(closed()[1], all[1], 'and one that’s deleted for good opens nothing');
  assert.deepEqual(w.marking.closers(E, 'log'), { live: [], gone: ['a'] });
  w.desk.locks.set(E, ['a'], '');
  assert.deepEqual(closed(), [[], [], []]);
});

test('a card that got something later passes it on, though the first cord is gone', async () => {
  const w = world([card('a', 'note', { piece: 'aaaa1111' }), card('ask', 'ai'), card('end', 'ai')], [cord('a', 'ask')]);
  await w.begin();
  w.desk.locks.set(E, ['a'], 'private');
  w.desk.spread.now(E);
  await w.save((l) => {
    l.cables = [cord('ask', 'end')];
  });
  assert.deepEqual(sorted(w.desk.rowCards(E)), ['ask', 'end']);
});

test('taking one mark off says which cards another one keeps closed', async () => {
  const w = world(
    [
      card('a', 'note', { piece: 'aaaa1111', title: 'Codes' }),
      card('b', 'note', { piece: 'bbbb1111' }),
      card('ask', 'ai'),
    ],
    [cord('a', 'b'), cord('b', 'ask')],
  );
  await w.begin();
  w.desk.locks.set(E, ['a', 'b'], 'private');
  w.desk.locks.set(E, ['b'], '');
  const [still] = w.marking.still(E, ['b']);
  assert.deepEqual([still.id, still.by], ['b', ['Codes']]);
});

test('a stack’s cards are marked with it, one put in later too, and none loses its mark by going out', async () => {
  const w = world([
    card('s', 'folder', { title: 'Stack' }),
    card('a', 'ai', { folder: 's' }),
    card('b', 'ai', { folder: 's' }),
    card('c', 'ai'),
    card('d', 'ai'),
  ]);
  await w.begin();
  w.desk.locks.set(E, ['b'], 'private');
  const apply = (ids, kind) => {
    const p = w.marking.plan(E, ids, kind);
    for (const [id, k] of p.marks) w.desk.locks.set(E, [id], k);
    return p;
  };
  assert.equal(apply(['s'], 'locked').loosens, false);
  assert.deepEqual(
    Object.fromEntries(w.desk.locks.kinds(E)),
    { b: 'private', s: 'locked', a: 'locked' },
    'b stays the stricter',
  );
  assert.equal(
    (
      await w.save((l) => {
        l.panes.find((p) => p.id === 'c').folder = 's';
      })
    ).status,
    200,
  );
  assert.equal(w.desk.locks.kinds(E).get('c'), 'locked');
  // An agent puts nothing in and takes nothing out.
  const by = (fn) => w.desk.change(E, w.id, fn);
  assert.equal(by((l) => void (l.panes.find((p) => p.id === 'd').folder = 's')).status, 423);
  assert.equal(by((l) => void delete l.panes.find((p) => p.id === 'c').folder).status, 423);
  assert.equal(w.desk.locks.kinds(E).get('d'), undefined);
  await w.save((l) => {
    delete l.panes.find((p) => p.id === 'c').folder;
  });
  assert.equal(w.desk.locks.kinds(E).get('c'), 'locked');
  const off = apply(['s'], '');
  assert.deepEqual([off.loosens, off.opens], [false, true]);
  assert.deepEqual(Object.fromEntries(w.desk.locks.kinds(E)), { b: 'private', c: 'locked' });
});

test('more marks than there can be: the whole save is refused', async () => {
  const w = world([card('s', 'folder'), card('a', 'ai', { folder: 's' }), card('c', 'ai')]);
  await w.begin();
  w.desk.locks.set(E, ['s', 'a', ...Array.from({ length: 498 }, (_, i) => `x${i}`)], 'locked');
  const r = await w.save((l) => {
    l.panes.find((p) => p.id === 'c').folder = 's';
  });
  assert.equal(r.status, 400);
  assert.equal(w.at().layout.panes.find((p) => p.id === 'c').folder, undefined);
});

test('a copy of a card that a private one reached is closed too', async () => {
  const w = world([card('a', 'note', { piece: 'aaaa1111' }), card('ask', 'ai')], [cord('a', 'ask')]);
  await w.begin();
  w.desk.locks.set(E, ['a'], 'private');
  w.desk.alike(E, [['ask', 'ask2']]);
  await w.save((l) => {
    l.panes.push(card('ask2', 'ai'));
  });
  assert.ok(w.desk.rowCards(E).has('ask2'));
});
