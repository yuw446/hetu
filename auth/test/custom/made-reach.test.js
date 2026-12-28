import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeMade } from '../../src/custom/made.js';
import { makeDesk } from '../../src/boards/desk.js';
import { flowsOf, reached } from '../../src/cards/private.js';

const ME = 'fran@example.com';
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  return { db, desk, made };
}
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 400, h: 300, ...more });

test('what’s asked of every card says the same as the whole card, also after a new version', () => {
  const { db, made } = boot();
  const add = (id, n, hosts, given) => {
    db.prepare(
      'INSERT INTO desk_made (email, id, name, version, updated_at, given) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT (email, id) DO UPDATE SET version = excluded.version',
    ).run(ME, id, id, n, given);
    db.prepare(
      'INSERT INTO desk_made_versions (email, id, n, code, ports, at, hosts) VALUES (?, ?, ?, ?, ?, 1, ?)',
    ).run(ME, id, n, `<p>${n}</p>`, '{"in":[],"out":[]}', JSON.stringify(hosts));
  };
  const same = (id) => {
    const whole = made.get(ME, id);
    assert.deepEqual(made.reach(ME, id), { hosts: whole.hosts, given: !!whole.given });
  };
  add('a1', 1, [], 0);
  add('a2', 1, ['api.example.com'], 1);
  add('a3', 1, [], 2);
  for (const id of ['a1', 'a2', 'a3']) same(id);
  add('a1', 2, ['other.example.com'], 0);
  same('a1');
  assert.deepEqual(made.reach(ME, 'a1').hosts, ['other.example.com']);
  assert.equal(made.reach(ME, 'gone'), null);
  assert.equal(made.reach('friend@example.com', 'a1'), null, 'someone else’s');
});

test('what reaches a card is worked out again as soon as a cord is plugged in', () => {
  const { desk } = boot();
  const b = desk.list(ME)[0];
  const put = (cables) => {
    const now = desk.list(ME).find((x) => x.id === b.id);
    const r = desk.put(ME, b.id, {
      ...now,
      layout: { ...now.layout, panes: [pane('f', 'feedback'), pane('t', 'ai'), pane('u', 'ai')], cables },
    });
    assert.equal(r.status, 200, r.error);
  };
  put([]);
  assert.ok(!desk.privateCards(ME).has('t'));
  assert.ok(!desk.privateCards(ME).has('t'), 'and the same when asked again');
  const out = [...flowsOf([{ id: 'x', layout: { panes: [], cables: [] } }])];
  assert.deepEqual(out, []);
  put([{ from: 'f', out: 'new', to: 't', in: 'text' }]);
  assert.ok(desk.privateCards(ME).has('t'), 'the cord counts at once');
  assert.ok(!desk.privateCards(ME).has('u'));
  // A board as it would be is never taken for the one that's kept.
  const as = desk.look(ME).find((x) => x.id === b.id);
  const next = {
    id: b.id,
    layout: { ...as.layout, cables: [...as.layout.cables, { from: 't', out: 'text', to: 'u', in: 'text' }] },
  };
  assert.ok(desk.privateCards(ME, next).has('u'));
  assert.ok(!desk.privateCards(ME).has('u'));
});

test('the ways there are besides the boards’ own count for that question alone', () => {
  const { desk } = boot(),
    boards = desk.look(ME),
    from = () => false;
  assert.ok(Object.isFrozen(boards));
  assert.deepEqual(
    [
      ...reached(boards, ['a'], from, false, [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'd'],
      ]),
    ].sort(),
    ['a', 'b', 'c', 'd'],
  );
  assert.deepEqual([...reached(boards, ['a'], from)], ['a']);
});
