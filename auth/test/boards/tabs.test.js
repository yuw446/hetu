// The boards' tabs (desk/boards/tabs.js) and where their groups are kept (src/boards/desk.js).
import { widthAt } from '../../desk/boards/bar-edge.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { between, coloured } from '../../desk/boards/tabs.js';
import { inGroups, orderAfter, regroup } from '../../desk/boards/tab-tree.js';
import { asTabs, movedTo, nudged, placeAt, spotOf, spots } from '../../desk/boards/carry.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const boards = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
test('a group stands where the first of its boards is, and a board that’s gone is left out', () => {
  const g = { id: 'g', name: 'G', boards: ['d', 'b', 'gone'] };
  assert.deepEqual(
    inGroups(boards, [g]).map((x) => x.board?.id || x.boards.map((b) => b.id)),
    ['a', ['b', 'd'], 'c'],
  );
  assert.deepEqual(inGroups(boards, [{ id: 'h', name: 'H', boards: ['gone'] }]).length, 4);
});
test('a board is in one group at most, and an empty group is gone', () => {
  const groups = [
    { id: 'g', name: 'G', boards: ['a'] },
    { id: 'h', name: 'H', boards: ['b'] },
  ];
  assert.deepEqual(regroup(groups, 'a', 'h'), [{ id: 'h', name: 'H', boards: ['b', 'a'] }]);
  assert.deepEqual(regroup(groups, 'b', ''), [groups[0]]);
  assert.deepEqual(groups[0].boards, ['a'], 'what it was given stays');
  assert.deepEqual(
    regroup(groups, ['c', 'a'], 'h'),
    [{ id: 'h', name: 'H', boards: ['b', 'c', 'a'] }],
    'several at once',
  );
  assert.deepEqual(regroup(groups, ['a', 'b'], ''), []);
});
test('each group has a colour: its own, or the first that no other has', () => {
  const of = (...colours) => coloured(colours.map((colour, i) => ({ id: `g${i}`, colour }))).map((g) => g.colour);
  assert.deepEqual(of(undefined, 'blue', undefined), ['green', 'blue', 'violet']);
  assert.deepEqual(of('blue', 'blue'), ['blue', 'blue'], 'two may have the same, if that was chosen');
  assert.equal(new Set(of(...Array(10))).size, 10);
  assert.ok(of(...Array(14)).every(Boolean));
});
test('from one board to another, either way, without those folded away', () => {
  const rows = [{ board: 'a' }, { boards: ['b', 'c'] }, { board: 'd' }, { board: 'e' }];
  assert.deepEqual(between(rows, 'a', 'd'), ['a', 'd']);
  assert.deepEqual(between(rows, 'e', 'a'), ['a', 'd', 'e']);
  assert.deepEqual(between(rows, 'c', 'd'), ['d'], 'from a folded group, what comes after it');
  assert.deepEqual(between(rows, 'gone', 'd'), ['d']);
});
const said = (rows) => rows.map((r) => r.board?.id || `${r.group.id}(${r.boards.map((b) => b.id).join('')})`).join(' ');
const G = [{ id: 'g', name: 'G', boards: ['c', 'b'] }],
  rows = () =>
    inGroups(
      ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id })),
      G,
      ['d', 'g', 'a'],
    );
test('an order of their own: boards, groups and the boards in them; one it doesn’t name comes last', () => {
  assert.equal(said(rows()), 'd g(cb) a e');
  assert.equal(said(inGroups(boards, [], ['gone', 'c'])), 'c a b d');
});
test('a board, several or a group go to a place, and an empty group is gone', () => {
  const to = (held, at) => said(movedTo(rows(), held, at));
  assert.equal(to({ boards: ['a'] }, { into: 'g', before: 'b' }), 'd g(cab) e');
  assert.equal(to({ boards: ['c'] }, { into: '', before: 'd' }), 'c d g(b) a e');
  assert.equal(to({ boards: ['e', 'c'] }, { into: '', before: 'd' }), 'c e d g(b) a', 'in the order they stood');
  assert.equal(to({ boards: ['b', 'c'] }, { into: '', before: null }), 'd a e c b');
  assert.equal(to({ boards: ['d'] }, { onto: 'g' }), 'g(cbd) a e');
  assert.equal(to({ group: 'g' }, { into: '', before: null }), 'd a e g(cb)');
});
test('letting go where it was changes nothing, and every place is reached with the keys', () => {
  for (const held of [{ boards: ['a'] }, { boards: ['c'] }, { boards: ['b'] }, { group: 'g' }, { boards: ['b', 'c'] }])
    assert.equal(said(movedTo(rows(), held, spotOf(rows(), held))), said(rows()));
  let now = rows(),
    seen = [];
  const held = { boards: ['e'] };
  for (let to; (to = nudged(now, held, -1, () => false));) {
    now = movedTo(now, held, to);
    seen.push(said(now));
  }
  assert.deepEqual(seen, ['d g(cb) e a', 'd g(cbe) a', 'd g(ceb) a', 'd g(ecb) a', 'd e g(cb) a', 'e d g(cb) a']);
  assert.equal(
    said(
      movedTo(
        rows(),
        { boards: ['a'] },
        nudged(rows(), { boards: ['a'] }, -1, () => true),
      ),
    ),
    'd a g(cb) e',
    'past a folded group',
  );
  assert.equal(nudged(rows(), { boards: ['d'] }, -1), null);
  assert.equal(spots(rows(), { group: 'g' }).length, 4, 'a group goes in no group');
});
test('what the tabs don’t show stays in its group, and the menus leave each board where it was', () => {
  const kept = asTabs(
    movedTo(rows(), { boards: ['b', 'c'] }, { into: '', before: null }),
    [{ ...G[0], boards: ['c', 'b', 'card'] }],
    new Set(['a', 'b', 'c', 'd', 'e']),
  );
  assert.deepEqual(kept, { groups: [{ ...G[0], boards: ['card'] }], order: ['d', 'a', 'e', 'c', 'b'] });
  assert.deepEqual(orderAfter(rows(), []), ['d', 'c', 'b', 'a', 'e'], 'ungrouped');
  assert.deepEqual(orderAfter(rows(), [...G, { id: 'h', boards: ['a', 'e'] }]), ['d', 'g', 'h'], 'a new group');
  assert.deepEqual(
    orderAfter(rows(), [{ ...G[0], boards: ['c', 'b', 'd'] }]),
    ['g', 'a', 'e'],
    'into one further down',
  );
});
test('the gap follows the middle of what’s carried, and stays where it is while a hand shakes', () => {
  // Rows of 36 with 2 between; a folded group at 76.
  const places = [{ y: 0 }, { y: 38 }, { y: 76 }, { onto: 'g', y: 76, size: 36 }, { y: 114 }, { y: 152 }],
    go = (from, ...ps) => {
      let at = { i: from, from: 'before' };
      return ps.map((p) => (at = placeAt(places, at, p, 36)).i);
    };
  assert.deepEqual(go(0, 18, 38, 42, 38, 36, 32), [0, 0, 1, 1, 1, 0]);
  assert.deepEqual(go(2, 94, 118, 130, 142), [2, 3, 3, 4], 'over the folded group, then past it');
  assert.deepEqual(go(4, 130, 108, 90, 80), [4, 3, 3, 2], 'and from below');
  assert.deepEqual(go(0, 900, -900), [5, 0], 'far at once');
  for (let i = 0; i < places.length; i++)
    for (let p = -50; p < 250; p++) {
      const a = placeAt(places, { i, from: 'before' }, p, 36),
        b = placeAt(places, a, p, 36);
      assert.deepEqual(a, b, `settled at ${p}`);
    }
});
test('each person’s groups are kept, and anything else is refused', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await w.call('/login?rd=/');
  const put = (body) => w.call('/desk/api/settings', { method: 'PUT', body, headers: { origin: w.base } }),
    now = async () => (await (await w.call('/desk/api/state')).json()).settings;
  assert.equal((await now()).tabs, undefined);
  const g = (id, ...ids) => ({ id, name: 'Home', boards: ids }),
    mine = { top: true, groups: [{ ...g('g-1', 'desk', 'b-2'), colour: 'teal' }] };
  assert.deepEqual((await (await put({ tabs: { ...mine, more: 1 } })).json()).settings.tabs, mine);
  for (const bad of [
    null,
    [],
    { groups: [] },
    { top: false },
    { top: false, groups: [g('g', 'a'), g('h', 'a')] },
    { top: false, groups: [g('g'), g('g')] },
    { top: false, groups: [{ ...g('g'), name: ' ' }] },
    { top: false, groups: [{ ...g('g'), name: 'x'.repeat(61) }] },
    { top: false, groups: [g('"><b>')] },
    { top: false, groups: [g('g', 5)] },
    { top: false, groups: [null] },
    { top: false, groups: [{ ...g('g'), colour: 'red;x' }] },
    { top: false, groups: [{ ...g('g'), colour: 'constructor' }] },
  ])
    assert.equal((await put({ tabs: bad })).status, 400, JSON.stringify(bad));
  const ordered = { ...mine, order: ['b-2', 'g-1'] };
  assert.deepEqual((await (await put({ tabs: ordered })).json()).settings.tabs, ordered);
  for (const order of ['a', ['a', 'a'], [1], Array.from({ length: MAX_BOARDS + 101 }, (_, i) => `b${i}`)])
    assert.equal((await put({ tabs: { ...mine, order } })).status, 400);
  await put({ tabs: mine });
  await put({ marks: false });
  assert.deepEqual(
    await now(),
    { dev: false, marks: false, quick: null, tabs: mine, canDev: false },
    'another setting leaves it be',
  );
});

test('what’s folded goes with the person, one change at a time, and anything else is refused', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await w.call('/login?rd=/');
  const put = (body) => w.call('/desk/api/settings', { method: 'PUT', body, headers: { origin: w.base } }),
    folded = async (change) => (await (await put({ folded: change })).json()).settings.folded,
    g = (id, ...boards) => ({ id, name: id, boards });
  await put({ tabs: { top: false, groups: [g('g-1', 'a'), g('g-2', 'b')] } });
  assert.deepEqual(await folded({ narrow: true }), { narrow: true });
  assert.deepEqual(await folded({ groups: { 'g-2': true, gone: true } }), { narrow: true, groups: ['g-2'] });
  assert.deepEqual(await folded({ groups: { 'g-1': true } }), { narrow: true, groups: ['g-1', 'g-2'] });
  assert.deepEqual(await folded({ groups: { 'g-2': false }, narrow: false }), { narrow: false, groups: ['g-1'] });
  await put({ tabs: { top: false, groups: [g('g-2', 'b')] } });
  assert.deepEqual(await folded({ groups: {} }), { narrow: false, groups: [] }, 'a group that’s gone leaves the list');
  assert.deepEqual(await folded({ foot: true }), { narrow: false, groups: [], foot: true });
  assert.deepEqual(await folded({ peek: true }), { narrow: false, groups: [], foot: true, peek: true });
  const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`g${i}`, true]));
  for (const bad of [
    null,
    {},
    [],
    'g-2',
    { narrow: 1 },
    { narrow: null },
    { foot: 1 },
    { foot: null },
    { peek: 1 },
    { peek: null },
    { groups: null },
    { groups: ['g-2'] },
    { groups: { 'g-2': 1 } },
    { groups: many },
  ])
    assert.equal((await put({ folded: bad })).status, 400, JSON.stringify(bad));
  const { settings } = await (await w.call('/desk/api/state')).json();
  assert.deepEqual(settings.folded, { narrow: false, groups: [], foot: true, peek: true });
});

test('the side bar’s edge stops at a least and a most width, and further in it’s the narrow bar', () => {
  const at = (want, room = 1440, more) => widthAt(want, room, more);
  assert.deepEqual(
    [300, 209.6, 207, 131, 129, -40].map((x) => at(x)),
    [300, 210, 208, 208, 0, 0],
  );
  assert.deepEqual([at(900), at(900, 800)], [480, 400]);
  assert.equal(at(200, 1440, { key: true }), 0, 'a key goes on from the least to narrow');
  assert.equal(at(68, 1440, { key: true, narrow: true }), 208, 'and back');
});
