// A custom card that goes over to another artifact, with all that's on it (src/custom/made-swap.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';

const E = 'fran@example.com',
  num = (name) => ({ name, type: 'number' });
/** Source → Old on a board, with a latest version of the same card elsewhere. */
function boot({
  code = '<p>two</p>',
  older = '<p>one</p>',
  copy = '<p>two</p>\n',
  inlets = [num('x')],
  outlets = [num('y')],
  ...more
} = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, ...more }),
    tool = (name, args) => made.tool(E, name, args),
    ok = (r) => {
      assert.equal(r.status, 200, r.message);
      return r;
    };
  const source = ok(tool('artifact_make', { name: 'Source', code: '<p>s</p>', outlets: [num('level')] })),
    old = ok(tool('artifact_make', { name: 'Old', code: copy, inlets: [num('x')], outlets })),
    latest = ok(tool('artifact_make', { name: 'Latest', code: older, inlets, outlets, place: false }));
  ok(tool('artifact_update', { artifact: latest.artifact, code, from_version: 1 }));
  ok(tool('board_cords', { plug: [{ from: source.card, out: 'level', to: old.card, in: 'x' }] }));
  const save = (state, turn = made.turnOf(E, old.card)) =>
      made.keep(E, old.card, { state: JSON.stringify(state), by: 'you', version: 1, turn }),
    layout = () => desk.list(E)[0].layout,
    pane = () => layout().panes.find((p) => p.id === old.card),
    swap = (args = {}) => tool('board_swap_card', { card: old.card, artifact: latest.artifact, ...args }),
    saved = () =>
      JSON.parse(db.prepare('SELECT state FROM desk_made_cards WHERE card = ?').get(old.card)?.state || 'null');
  return { db, desk, made, tool, ok, source, old, latest, save, layout, pane, swap, saved };
}

test('a card goes over to the latest with what it saved, its cords and its place, and back', () => {
  const b = boot();
  assert.equal(b.save({ lamps: [1, 2] }).status, 200);
  const was = b.pane(),
    cords = b.layout().cables,
    turn = b.made.turnOf(E, b.old.card),
    r = b.ok(b.swap());
  assert.equal(r.code, 'same');
  const is = b.pane();
  assert.equal(is.made, b.latest.artifact);
  assert.equal(is.title, 'Latest');
  for (const k of ['id', 'x', 'y', 'w', 'h']) assert.equal(is[k], was[k], k);
  assert.deepEqual(b.layout().cables, cords);
  assert.deepEqual(b.saved(), { lamps: [1, 2] });
  // A page that's still open with the old code doesn't save over it.
  b.save({ lamps: [] }, turn);
  assert.deepEqual(b.saved(), { lamps: [1, 2] });
  b.ok(b.swap({ artifact: r.before.artifact }));
  assert.deepEqual([b.pane().made, b.saved()], [b.old.artifact, { lamps: [1, 2] }]);
});

test('an older version of the latest is known as one, and other code only goes in when the agent says so', () => {
  const b = boot({ copy: '<p>one</p>' });
  assert.equal(b.ok(b.swap()).code, 'older');
  const c = boot({ copy: '<p>else</p>' }),
    no = c.swap();
  assert.equal(no.status, 400);
  assert.match(no.message, /differs/);
  assert.equal(c.pane().made, c.old.artifact);
  assert.equal(c.ok(c.swap({ different: true })).code, 'different');
});

test('a card that saved nothing goes over too, and an open page can’t save over it', () => {
  const b = boot(),
    turn = b.made.turnOf(E, b.old.card);
  assert.equal(b.ok(b.swap()).saved, 'The card had saved nothing.');
  b.save({ late: true }, turn);
  assert.equal(b.saved(), null);
});

test('words from someone else stay theirs: the mark goes from the artifact onto the card, and stays when it’s swapped back', () => {
  const carried = [],
    b = boot({ carried: (...a) => carried.push(a) }),
    board = b.desk.list(E)[0].id,
    theirs = () => b.made.foreign(E, { p: b.pane(), b: b.desk.list(E)[0] });
  b.save({ words: 'a stranger’s' });
  assert.equal(theirs(), false);
  b.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(b.old.artifact);
  assert.equal(theirs(), true);
  b.ok(b.swap());
  assert.equal(b.pane().made, b.latest.artifact);
  assert.equal(theirs(), true);
  assert.ok(b.tool('board_get', { board, card: b.old.card }).card.from_file);
  assert.deepEqual(carried, [[E, b.old.artifact, b.old.card]]);
  // Back to the code it had, though that artifact came from someone else.
  b.ok(b.swap({ artifact: b.old.artifact }));
  assert.equal(theirs(), true);
  // Other code from someone else isn't an agent's to put under what a card of Fran's saved.
  const c = boot({ copy: '<p>else</p>' });
  c.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(c.latest.artifact);
  assert.match(c.swap({ different: true }).message, /came from someone else/);
});

test('an older version is known when a swap is taken back', () => {
  const b = boot({ copy: '<p>one</p>' });
  assert.equal(b.ok(b.swap()).code, 'older');
  assert.equal(b.ok(b.swap({ artifact: b.old.artifact })).code, 'newer');
});

test('a socket in use has to be there, of the same type', () => {
  for (const inlets of [[num('z')], [{ name: 'x', type: 'text' }]]) {
    const b = boot({ inlets }),
      r = b.swap();
    assert.match(r.message, /inlet "x"/);
    assert.equal(b.pane().made, b.old.artifact);
    assert.equal(b.layout().cables.length, 1);
  }
});

test('what’s Fran’s to decide stays theirs: marked cards, sites, items, rows and code nobody let run', () => {
  const locked = boot();
  locked.desk.locks.set(E, [locked.old.card], true);
  assert.notEqual(locked.swap().status, 200);
  assert.equal(locked.pane().made, locked.old.artifact);

  const site = boot();
  site.ok(
    site.tool('artifact_update', { artifact: site.latest.artifact, hosts: ['api.example.com'], from_version: 2 }),
  );
  assert.match(site.swap().message, /asks a site/);

  let given = false;
  const item = boot({ takesItem: () => given });
  given = true;
  assert.match(item.swap().message, /item from Invento/);

  const rows = boot({ rowsIn: () => 2, outlets: [{ name: 'y', type: 'text' }] }),
    { layout: on, ...board } = rows.desk.list(E)[0],
    table = { id: 'r', app: 'records', title: 'Rows', x: 0, y: 900, w: 360, h: 288 },
    cord = { from: rows.old.card, out: 'y', to: 'r', in: 'changes' };
  const put = rows.desk.put(E, board.id, {
    ...board,
    layout: { ...on, panes: [...on.panes, table], cables: [...on.cables, cord] },
  });
  assert.equal(put.status, 200, put.error);
  assert.match(rows.swap().message, /rows of a Records card/);

  const held = boot();
  held.db.prepare('UPDATE desk_made_versions SET held = 1 WHERE id = ?').run(held.latest.artifact);
  assert.match(held.swap().message, /let run/);

  const b = boot();
  assert.match(b.swap({ artifact: b.old.artifact }).message, /already uses/);
  assert.match(b.swap({ artifact: 'nope' }).message, /no artifact/);
});
