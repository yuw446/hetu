// Groups of boards in other groups (desk/boards/tab-tree.js), carrying them (carry.js), and keeping them (src/boards/tabs-kept.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { asTabs, movedTo, nudged, spotOf, spots } from '../../desk/boards/carry.js';
import * as tree from '../../desk/boards/tab-tree.js';
import { keptTabs } from '../../src/boards/tabs-kept.js';

const boards = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id })),
  g = (id, ...holds) => ({ id, name: id, boards: holds }),
  G = [g('x', 'a', 'y'), g('y', 'b', 'c'), g('z', 'd')], // y is in x
  rows = (groups = G, order = ['x', 'z', 'e']) => tree.inGroups(boards, groups, order),
  said = (list) => list.map((r) => r.board?.id || `${r.group.id}(${said(r.rows)})`).join(' '),
  lists = (groups) => groups.map((x) => `${x.id}:${x.boards}`).join(' ');

test('a group stands in another, with all its boards counted, and one with nothing to show isn’t there', () => {
  assert.equal(said(rows()), 'x(a y(b c)) z(d) e');
  assert.deepEqual(
    rows()[0].boards.map((b) => b.id),
    ['a', 'b', 'c'],
  );
  assert.equal(said(rows([g('x', 'y', 'a'), g('y', 'gone')])), 'x(a) e b c d');
  assert.equal(said(rows([g('x', 'y'), g('y', 'gone')])), 'e a b c d');
  assert.equal(said(tree.inGroups(boards, G)), 'x(a y(b c)) z(d) e', 'without an order');
});

test('a group is carried into another, open or folded, and out, and takes what’s in it along', () => {
  const to = (held, at) => said(movedTo(rows(), held, at));
  assert.equal(to({ group: 'z' }, { into: 'x', before: 'y' }), 'x(a z(d) y(b c)) e');
  assert.equal(to({ group: 'z' }, { onto: 'y' }), 'x(a y(b c z(d))) e');
  assert.equal(to({ group: 'y' }, { into: '', before: null }), 'x(a) z(d) e y(b c)');
  assert.equal(to({ group: 'x' }, { onto: 'z' }), 'z(d x(a y(b c))) e');
  assert.equal(
    to({ boards: ['b', 'c'] }, { into: 'x', before: null }),
    'x(a b c) z(d) e',
    'the one left empty is gone',
  );
  assert.equal(
    said(movedTo(rows([g('x', 'y'), g('y', 'b')]), { boards: ['b'] }, { into: '', before: null })),
    'e a c d b',
    'and the one around it',
  );
  for (const held of [{ group: 'x' }, { group: 'y' }, { boards: ['b'] }, { boards: ['c'] }, { boards: ['a'] }])
    assert.equal(said(movedTo(rows(), held, spotOf(rows(), held))), said(rows()), 'let go where it was');
});

test('a group never goes in itself, nor deeper than three', () => {
  const into = (held) => [...new Set(spots(rows(), held).map((s) => s.into))].sort().join();
  assert.equal(into({ group: 'x' }), ',z');
  assert.equal(into({ group: 'z' }), ',x,y');
  assert.ok(tree.canHold(G, 'z', ['x']));
  assert.ok(tree.canHold(G, 'y', ['z']));
  assert.ok(!tree.canHold(G, 'x', ['x']) && !tree.canHold(G, 'y', ['x']), 'in itself');
  const deep = [g('x', 'y'), g('y', 'z'), g('z', 'a'), g('w', 'b')];
  assert.ok(!tree.canHold(deep, 'z', ['w']) && !tree.canHold(deep, 'w', ['y', 'x']));
  assert.ok(tree.canHold(deep, 'z', ['b']), 'a board goes in any');
  assert.ok(!spots(rows(deep, ['x', 'w']), { group: 'w' }).some((s) => s.into === 'z'));
  assert.ok(!tree.canWrap(deep, ['x']) && tree.canWrap(deep, ['y']));
});

test('with the keys a group goes through every level and back by the same steps', () => {
  const walk = (list, by) => {
    const seen = [];
    for (let to; (to = nudged(list, { group: 'z' }, by, () => false));)
      seen.push(said((list = movedTo(list, { group: 'z' }, to))));
    return [seen, list];
  };
  const [up, top] = walk(rows(), -1),
    [down] = walk(top, 1);
  assert.deepEqual(up, [
    'x(a y(b c) z(d)) e',
    'x(a y(b c z(d))) e',
    'x(a y(b z(d) c)) e',
    'x(a y(z(d) b c)) e',
    'x(a z(d) y(b c)) e',
    'x(z(d) a y(b c)) e',
    'z(d) x(a y(b c)) e',
  ]);
  assert.deepEqual(down.slice(0, up.length), [...up.slice(0, -1).reverse(), said(rows())]);
});

test('the menus put groups in others, take them one level out, group them where they are and take a group apart', () => {
  assert.equal(lists(tree.regroup(G, 'z', 'y')), 'x:a,y y:b,c,z z:d');
  assert.equal(lists(tree.takenOut(G, ['b'])), 'x:a,y,b y:c z:d', 'one level');
  assert.equal(lists(tree.takenOut(G, ['b', 'c'])), 'x:a,b,c z:d');
  const out = tree.takenOut(G, ['y']);
  assert.deepEqual(tree.orderAfter(rows(), out), ['x', 'y', 'z', 'e'], 'right after the one it was in');
  assert.equal(lists(tree.wrapped(G, g('n'), ['b'])), 'x:a,y y:n,c z:d n:b');
  assert.equal(lists(tree.wrapped(G, g('n'), ['y'])), 'x:a,n y:b,c z:d n:y');
  assert.equal(lists(tree.wrapped(G, g('n'), ['b', 'd'])), 'x:a,y y:c n:b,d', 'from two groups: in neither');
  assert.deepEqual(tree.orderAfter(rows(), tree.wrapped(G, g('n'), ['z'])), ['x', 'n', 'e']);
  assert.equal(lists(tree.ungrouped(G, 'y')), 'x:a,b,c z:d');
  assert.deepEqual(tree.orderAfter(rows(), tree.ungrouped(G, 'x')), ['a', 'y', 'z', 'e']);
});

test('what doesn’t show stays in its group, at any level', () => {
  const groups = [g('x', 'a', 'y', 'w'), g('y', 'b', 'c', 'card'), g('z', 'd'), g('w', 'card2')],
    now = movedTo(rows(groups), { group: 'y' }, { into: '', before: null }),
    kept = asTabs(now, groups, new Set(boards.map((b) => b.id)));
  assert.equal(lists(kept.groups), 'x:a,w y:b,c,card z:d w:card2');
  assert.deepEqual(kept.order, now.map(tree.keyOf));
});

test('groups in groups are kept, and loops, too many levels or a thing in two places are refused', () => {
  const kept = (...groups) => keptTabs({ top: false, groups });
  assert.deepEqual(kept(...G), { top: false, groups: G });
  assert.ok(kept(g('x', 'y'), g('y', 'z'), g('z', 'a')));
  assert.equal(kept(g('x', 'y'), g('y', 'z'), g('z', 'w'), g('w', 'a')), null, 'four levels');
  assert.equal(kept(g('x', 'x')), null);
  assert.equal(kept(g('x', 'y', 'a'), g('y', 'x', 'b')), null);
  assert.equal(kept(g('x', 'z'), g('y', 'z'), g('z', 'a')), null);
});
