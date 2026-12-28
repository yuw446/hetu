// Boards as cards on other boards (desk/boards/nest.js): one layout for the page, taken apart again to be saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compose,
  partsOf,
  boardsIn,
  goesRound,
  usesOf,
  moveOut,
  copied,
  pointTo,
  joined,
  placedIn,
  ownId,
  wayOf,
  stepsOf,
  LAYERS,
  MOST,
} from '../../desk/boards/nest.js';
import { coverOf, facesOf, insideOf, isFolder, makeFolder, OUT, roomsOf, viewOf } from '../../desk/boards/folder.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { callersOf, feeders, leadsTo, sendersAhead, setsOff, textFrom, toolOf } from '../../desk/agents/uses.js';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { armedOn } from '../../src/agents/armed.js';
import { makeUses } from '../../src/agents/uses.js';
import { addCopy } from '../../desk/boards/local.js';
import { reachedByFeedback } from '../../src/cards/private.js';

const pane = (id, app, x = 0, more = {}) => ({ id, app, x, y: 0, w: 240, h: 240, ...more });
const cord = (from, out, to, into) => ({ from, out, to, in: into });
const video = (a, b) => cord(a, 'video', b, 'video');
const board = (id, panes, cables = [], more = {}) => ({
  id,
  name: id,
  layout: migrate({ panes, cables, camera: { x: 5, y: 6, scale: 1 }, ...more }),
});
/** stage: a camera into `one`, a second use `two`; look: a filter, then glow; glow: a slider that moves a filter. */
const three = () => [
  board(
    'stage',
    [
      pane('cam', 'camera'),
      pane('one', 'folder', 300, { board: 'look', view: 'one.f1' }),
      pane('two', 'folder', 600, { board: 'look', faces: ['in two.f1 amount'] }),
      pane('end', 'capture', 900),
    ],
    [video('cam', 'one.f1'), video('one.g.f2', 'end'), video('one.g.f2', 'two.f1')],
  ),
  board('look', [pane('f1', 'filter'), pane('g', 'folder', 300, { board: 'glow' })], [video('f1', 'g.f2')]),
  board(
    'glow',
    [pane('s', 'slider', 0, { value: 0.2 }), pane('f2', 'filter', 300)],
    [cord('s', 'level', 'f2', 'amount')],
  ),
];
const stored = (boards) => Object.fromEntries(boards.map((b) => [b.id, b.layout]));
const taken = (c) => Object.fromEntries([...partsOf(c.layout, c.parts, c.inside)].map(([way, l]) => [way, l]));

test('a stored board keeps its board cards, and the cords to what is in them', () => {
  const [stage] = three();
  assert.equal(stage.layout.cables.length, 3);
  assert.equal(stage.layout.panes.find((p) => p.id === 'one').view, 'one.f1');
  assert.deepEqual(stage.layout.panes.find((p) => p.id === 'two').faces, ['in two.f1 amount']);
  assert.deepEqual(migrate(stage.layout), stage.layout);
  // Only into a board card.
  assert.equal(
    migrate({ panes: [pane('a', 'camera'), pane('b', 'filter')], cables: [video('a', 'b.c'), video('a', 'x.c')] })
      .cables.length,
    0,
  );
});

test('composed: every card once for each use, with its cords, and back again unchanged', () => {
  const boards = three(),
    was = structuredClone(stored(boards));
  for (const inside of ['', 'one', 'one.g', 'two.g']) {
    const c = compose(boards, 'stage', inside),
      ids = c.layout.panes.map((p) => p.id).filter((x) => x !== OUT);
    assert.deepEqual([...ids].sort(), [
      'cam',
      'end',
      'one',
      'one.f1',
      'one.g',
      'one.g.f2',
      'one.g.s',
      'two',
      'two.f1',
      'two.g',
      'two.g.f2',
      'two.g.s',
    ]);
    assert.equal(c.layout.cables.length, 3 + 2 * 1 + 2 * 1);
    const t = taken(c);
    assert.deepEqual(t[''], was.stage);
    for (const way of ['one', 'two']) {
      assert.deepEqual(t[way], was.look);
      assert.deepEqual(t[`${way}.g`], was.glow);
    }
  }
  assert.deepEqual(stored(boards), was, 'the stored boards aren’t touched');
});

test('folders’ rules hold for board cards', () => {
  const { layout: l } = compose(three(), 'stage'),
    one = l.panes.find((p) => p.id === 'one');
  assert.equal(viewOf(l, one).id, 'one.f1', 'the one they chose');
  assert.equal(
    viewOf(
      l,
      l.panes.find((p) => p.id === 'two'),
    ).id,
    'two.g.f2',
    'or the last in the flow',
  );
  assert.equal(
    coverOf(
      l,
      l.panes.find((p) => p.id === 'one.g.s'),
    ).id,
    'one',
  );
  const shown = (id) =>
    facesOf(l, id)
      .in.filter((f) => f.shown)
      .map((f) => `${f.card} ${f.port.name}`)
      .sort();
  assert.deepEqual(shown('one'), ['one.f1 amount', 'one.f1 video']);
  assert.deepEqual(shown('two'), ['two.f1 amount', 'two.f1 video']);
});

test('gone in: its cards stand on the board, and all the rest is folded away', () => {
  const c = compose(three(), 'stage', 'one'),
    l = c.layout,
    stands = l.panes.filter((p) => p.id !== OUT && !coverOf(l, p)).map((p) => p.id);
  assert.deepEqual(stands, ['one.f1', 'one.g']);
  assert.equal(roomsOf(l).length, 2);
  assert.equal(
    coverOf(
      l,
      l.panes.find((p) => p.id === 'cam'),
    ).id,
    OUT,
  );
  // A way that isn't there any more: as far in as there is something.
  assert.equal(compose(three(), 'stage', 'one.zz').inside, 'one');
  assert.equal(compose(three(), 'stage', 'zz').inside, '');
});

test('changes made inside are the inner board’s, and cords go where both ends are', () => {
  const c = compose(three(), 'stage', 'one'),
    l = c.layout;
  l.panes.find((p) => p.id === 'one.f1').x = 48;
  l.camera.x = 77;
  l.panes.push(pane('one.new', 'filter', 700));
  l.deck.push('one.new');
  l.cables.push(video('one.g.f2', 'one.new'), cord('one.g.s', 'level', 'one.new', 'amount'));
  const t = taken(c);
  assert.deepEqual(t[''], three()[0].layout, 'not the outer board’s');
  assert.equal(t.one.panes[0].x, 48);
  assert.equal(t.one.camera.x, 77);
  assert.deepEqual(t.one.deck, ['f1', 'g', 'new']);
  assert.deepEqual(
    t.one.panes.find((p) => p.id === 'new'),
    pane('new', 'filter', 700),
  );
  assert.deepEqual(t.one.cables.slice(-2), [video('g.f2', 'new'), cord('g.s', 'level', 'new', 'amount')]);
});

test('a board that’s gone, one inside itself, and too many layers', () => {
  const boards = three().filter((b) => b.id !== 'glow'),
    c = compose(boards, 'stage');
  assert.ok(c.layout.panes.some((p) => p.id === 'one.g'));
  assert.ok(!c.layout.panes.some((p) => p.id.startsWith('one.g.')));
  assert.deepEqual(taken(c)[''].cables.length, 3, 'its cords are kept, for when it’s back');
  assert.ok(goesRound(three(), 'glow', 'stage'));
  assert.ok(goesRound(three(), 'glow', 'glow'));
  assert.ok(!goesRound(three(), 'stage', 'glow'));
  assert.deepEqual([...boardsIn(three(), 'stage')], ['look', 'glow']);
  assert.deepEqual(
    usesOf(three(), 'glow').map((b) => b.id),
    ['look'],
  );
  // Stored so by someone else: it still ends.
  const round = [
    board('a', [pane('x', 'folder', 0, { board: 'b' })]),
    board('b', [pane('y', 'folder', 0, { board: 'a' })]),
  ];
  assert.deepEqual(
    compose(round, 'a').layout.panes.map((p) => p.id),
    ['x', 'x.y'],
  );
  const deep = Array.from({ length: 20 }, (_, i) =>
    board(`b${i}`, [pane('n', 'folder', 0, { board: `b${i + 1}` }), pane('f', 'filter')]),
  );
  assert.equal(compose(deep, 'b0').parts.size, LAYERS);
  const wide = [
    board(
      'w',
      Array.from({ length: 40 }, (_, i) => pane(`c${i}`, 'folder', 0, { board: 'v' })),
    ),
    board(
      'v',
      Array.from({ length: 30 }, (_, i) => pane(`d${i}`, 'filter')),
    ),
  ];
  assert.equal(compose(wide, 'w').layout.panes.length, MOST);
});

test('cards the server runs are away inside, with their ports, and saved as they were', () => {
  const boards = [
      board('a', [pane('n', 'folder', 0, { board: 'b' }), pane('ai', 'ai')], [cord('n.ai', 'text', 'ai', 'text')]),
      board('b', [pane('ai', 'ai', 0, { title: 'Hi' })]),
    ],
    c = compose(boards, 'a');
  const inner = c.layout.panes.find((p) => p.id === 'n.ai');
  assert.equal(inner.app, 'away');
  assert.deepEqual(portsOf(inner), portsOf({ app: 'ai' }));
  assert.equal(c.layout.panes.find((p) => p.id === 'ai').app, 'ai');
  assert.deepEqual(taken(c).n, boards[1].layout);
});

test('a folder gets a board of its own, and nothing else changes', () => {
  const l = migrate({
    panes: [pane('cam', 'camera'), pane('f1', 'filter', 300), pane('f2', 'filter', 600), pane('end', 'capture', 900)],
    cables: [video('cam', 'f1'), video('f1', 'f2'), video('f2', 'end')],
  });
  makeFolder(l, ['f1'], 'in');
  makeFolder(l, ['in', 'f2'], 'f');
  Object.assign(
    l.panes.find((p) => p.id === 'f'),
    { view: 'f1', faces: ['in f2 amount'] },
  );
  const inner = moveOut(l, 'f', { id: 'new', name: 'New', layout: migrate({}) });
  assert.deepEqual(
    l.panes.map((p) => p.id),
    ['cam', 'end', 'f'],
  );
  assert.deepEqual(
    l.cables,
    [video('cam', 'f.f1'), video('f.f2', 'end')].sort((a, b) => 0),
  );
  assert.deepEqual([l.panes[2].view, l.panes[2].faces, l.panes[2].board], ['f.f1', ['in f.f2 amount'], 'new']);
  assert.deepEqual(inner.layout.cables, [video('f1', 'f2')]);
  assert.equal(inner.layout.panes.find((p) => p.id === 'f2').folder, undefined);
  assert.equal(inner.layout.panes.find((p) => p.id === 'f1').folder, 'in');
  for (const x of [l, inner.layout]) assert.deepEqual(migrate(x), x);
  const c = compose([{ id: 'l', layout: l }, inner], 'l');
  assert.equal(
    viewOf(
      c.layout,
      c.layout.panes.find((p) => p.id === 'f'),
    ).id,
    'f.f1',
  );
});

test('two changes to one board: cords into a board card are kept while the card is', () => {
  const base = three()[0].layout,
    mine = structuredClone(base),
    theirs = structuredClone(base);
  mine.panes[0].x = 24;
  theirs.panes = theirs.panes.filter((p) => p.id !== 'two');
  theirs.cables = theirs.cables.filter((c) => !c.to.startsWith('two'));
  const m = merge(base, mine, theirs);
  assert.equal(m.panes[0].x, 24);
  assert.deepEqual(m.cables, base.cables.slice(0, 2));
});

test('a page from before board cards doesn’t take them apart', () => {
  const was = three()[0].layout,
    old = { ...structuredClone(was), v: 18, panes: was.panes.filter((p) => !isFolder(p)), cables: [] };
  const kept = migrate(keepLook(old, was));
  assert.equal(kept.panes.filter((p) => p.board).length, 2);
  assert.equal(kept.cables.length, 3);
});

test('names on the way in', () => {
  assert.equal(ownId('a.b.c'), 'c');
  assert.equal(ownId('c'), 'c');
  assert.equal(wayOf('a.b.c'), 'a.b');
  assert.equal(wayOf('c'), '');
  assert.deepEqual(stepsOf('a.b'), ['a', 'a.b']);
  assert.deepEqual(stepsOf(''), []);
  assert.equal(insideOf(compose(three(), 'stage').layout, 'one').length, 4);
});

test('versions tell of a cord into a board card, and going back brings it back', () => {
  const E = 'fran@example.com',
    desk = makeDesk({ db: new DatabaseSync(':memory:') });
  desk.list(E);
  const [stage, look, glow] = three(),
    put = (id, layout, version) => {
      const r = desk.put(E, id, { name: id, position: 1, layout, version });
      assert.equal(r.status, 200, r.error);
      return r.board;
    };
  put('glow', glow.layout);
  put('look', look.layout);
  const first = put('stage', stage.layout);
  put('stage', { ...stage.layout, cables: [] }, first.version);
  const what = desk.history.list(E, 'stage').versions.flatMap((v) => v.what);
  assert.ok(what.length);
  const n = desk.history.list(E, 'stage').versions.at(-1).n;
  assert.equal(desk.history.look(E, 'stage', n).status, 200);
});

test('feedback is followed into a board card, and out of it', () => {
  const at = [
    board(
      'a',
      [
        pane('f', 'note'),
        pane('src', 'feedback'),
        pane('ev', 'arrival'),
        pane('k', 'folder', 0, { board: 'b' }),
        pane('end', 'note'),
      ],
      [cord('src', 'events', 'ev', 'events'), cord('ev', 'text', 'k.n', 'text'), cord('k.n', 'text', 'end', 'text')],
    ),
    board('b', [pane('n', 'note')]),
  ];
  for (const b of at) for (const p of b.layout.panes) if (p.app === 'note') p.piece = 'abcd1234';
  assert.deepEqual([...reachedByFeedback(at, [])].sort(), ['end', 'ev', 'n']);
});

test('a copy has cards of its own, and the cords into it go along', () => {
  const [stage, look] = three();
  let n = 0;
  const { ids, layout } = copied(look.layout, () => `new${++n}`),
    l = structuredClone(stage.layout);
  assert.deepEqual(layout.cables, [video(ids.get('f1'), `${ids.get('g')}.f2`)]);
  pointTo(l, 'one', 'copy', ids);
  assert.deepEqual(l.cables, [
    video('cam', `one.${ids.get('f1')}`),
    video(`one.${ids.get('g')}.f2`, 'end'),
    video(`one.${ids.get('g')}.f2`, 'two.f1'),
  ]);
  assert.deepEqual([l.panes[1].board, l.panes[1].view, l.panes[2].board], ['copy', `one.${ids.get('f1')}`, 'look']);
});

test('a file of the open board’s boards: their copies are cards on each other, not on the old ones', () => {
  const r = addCopy({ boards: [], notes: [] }, { boards: three(), notes: [] }),
    [stage, look, glow] = r.boards;
  assert.deepEqual(
    stage.layout.panes.filter((p) => p.board).map((p) => p.board),
    [look.id, look.id],
  );
  assert.equal(look.layout.panes.find((p) => p.board).board, glow.id);
  const before = compose(three(), 'stage').layout,
    after = compose(r.boards, stage.id).layout;
  assert.equal(after.panes.length, before.panes.length);
  assert.equal(after.cables.length, before.cables.length);
});

test('cards that agents use: what a tool can set off, and what reaches its caller, is followed through a board card', () => {
  const made = (id, more = {}) =>
    pane(id, 'made', 0, {
      made: id,
      ports: { in: [{ name: 'in', type: 'text', label: 'In' }], out: [{ name: 'out', type: 'text', label: 'Out' }] },
      ...more,
    });
  const boards = [
    board(
      'outer',
      [made('tool'), pane('bc', 'folder', 300, { board: 'inner' }), pane('ai', 'ai')],
      [cord('tool', 'out', 'bc.sends', 'in'), cord('bc.back', 'out', 'ai', 'text')],
    ),
    board('inner', [made('sends'), made('back')], [cord('sends', 'out', 'back', 'in')]),
    board('alone', [made('x')]),
  ];
  assert.equal(boards[0].layout.cables.length, 2);
  const hosts = (p) => (p.id === 'sends' ? ['api.example.com'] : []);
  assert.deepEqual(setsOff(boards[0].layout, 'tool', hosts), [], 'the board by itself doesn’t show it');
  const [whole, , alone] = joined(boards, true);
  assert.deepEqual(setsOff(whole.layout, 'tool', hosts), [{ why: 'sends', card: 'sends' }]);
  assert.ok(leadsTo(whole.layout, 'tool', 'ai'));
  assert.equal(alone, boards[2], 'a board on its own stays as it is');
  assert.deepEqual(
    sendersAhead(joined(boards), 'tool', hosts, 'ai').map((x) => x.pane.id),
    ['sends'],
  );
  assert.deepEqual(
    feeders(joined(boards), 'ai').map((x) => [x.board.id, x.pane.id]),
    [
      ['outer', 'ai'],
      ['inner', 'back'],
      ['inner', 'sends'],
      ['outer', 'tool'],
    ],
  );
  assert.ok(textFrom(joined(boards), (p) => p.id === 'sends').has('ai'));
  // Nothing in a board card is a tool for a card outside it.
  boards[0].layout.cables.push(cord('bc.back', 'agent', 'ai', 'tools'));
  assert.deepEqual(callersOf(joined(boards, true)[0].layout, 'back'), []);
});

test('new cards from the library go on the board they are in, under its names', () => {
  const boards = three(),
    c = compose(boards, 'stage', 'one'),
    was = structuredClone(boards[1].layout);
  const r = placedIn(
    {
      panes: [pane('nf', 'folder', 0, { view: 'na' }), pane('na', 'ai', 0, { folder: 'nf' }), pane('ns', 'slider')],
      cables: [cord('na', 'answer', 'nf', 'x')],
    },
    'one',
  );
  assert.deepEqual(
    r.panes.map((p) => [p.id, p.app, p.was, p.folder, p.view]),
    [
      ['one.nf', 'folder', undefined, undefined, 'one.na'],
      ['one.na', 'away', 'ai', 'one.nf', undefined],
      ['one.ns', 'slider', undefined, undefined, undefined],
    ],
  );
  c.layout.panes.push(...r.panes);
  c.layout.deck.push(...r.panes.map((p) => p.id));
  const l = partsOf(c.layout, c.parts, c.inside).get('one');
  assert.deepEqual(
    l.panes.slice(was.panes.length).map((p) => [p.id, p.app, p.folder, p.view]),
    [
      ['nf', 'folder', undefined, 'na'],
      ['na', 'ai', 'nf', undefined],
      ['ns', 'slider', undefined, undefined],
    ],
  );
});

test('a board card, or a card in one, isn’t offered as a tool: the server wouldn’t take it', () => {
  const ports = { in: [{ name: 'x', type: 'text', label: 'X' }], out: [{ name: 'y', type: 'text', label: 'Y' }] };
  const boards = [
    {
      id: 'outer',
      layout: migrate({ v: LAYOUT_VERSION, panes: [pane('a', 'ai'), pane('bc', 'folder', 0, { board: 'inner' })] }),
    },
    {
      id: 'inner',
      layout: migrate({ v: LAYOUT_VERSION, panes: [pane('m', 'made', 0, { made: 'a0123456789ab', ports })] }),
    },
  ];
  const { layout } = compose(boards, 'outer');
  for (const from of ['bc', 'bc.m']) {
    assert.equal(toolOf(layout, from), null);
    assert.match(refusal(layout, { from, out: 'agent', to: 'a', in: 'tools' }), /can’t be used as a tool/);
  }
  assert.ok(toolOf(boards[1].layout, 'm'), 'on its own board it can');
});

test('a cord to a card that’s gone, or whose board is, doesn’t stop a board from being saved', () => {
  const E = 'fran@example.com',
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  const records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count });
  makeUses({ db, desk, made, records, promptOf: () => '' });
  const save = (id, panes, cables = []) => {
    const b = desk.list(E).find((x) => x.id === id),
      r = desk.put(E, id, {
        name: id,
        position: 5,
        version: b?.version || 0,
        layout: { v: LAYOUT_VERSION, panes, cables },
      });
    assert.ok(!r.error, r.error);
  };
  desk.list(E);
  save('inner', [pane('m', 'ai'), pane('n', 'ai')]);
  save('outer', [pane('h', 'hook'), pane('bc', 'folder', 0, { board: 'inner' })], [cord('h', 'text', 'bc.m', 'text')]);
  save('inner', [pane('n', 'ai')]);
  save('other', [pane('s', 'slider')]);
  save('other', [pane('s', 'slider', 24)]);
  desk.remove(E, 'inner');
  save('other', [pane('s', 'slider', 48)]);
});

test('an inlet that a custom card calls "tools" is followed like any other, into a board card too', () => {
  const ports = {
    in: [{ name: 'tools', type: 'text', label: 'Tools' }],
    out: [{ name: 'text', type: 'text', label: 'Text' }],
  };
  const boards = [
    board(
      'outer',
      [pane('h', 'hook'), pane('bc', 'folder', 0, { board: 'inner' }), pane('a', 'ai')],
      [cord('h', 'text', 'bc.m', 'tools'), cord('bc.m', 'text', 'a', 'text')],
    ),
    board('inner', [pane('m', 'made', 0, { made: 'a0123456789ab', ports }), pane('i', 'ai')]),
  ];
  assert.ok(textFrom(joined(boards), (p) => p.app === 'hook').has('a'));
  // One into a Semantic card's own socket is a tool's, wherever that card is, and still not from here.
  boards[0].layout.cables.push(cord('a', 'agent', 'bc.i', 'tools'));
  assert.ok(!joined(boards)[0].layout.cables.some((c) => c.to === 'i'));
});

test('a folder that holds a board card, at any depth, isn’t a tool: a yes wouldn’t cover the code in there', () => {
  const ports = { in: [{ name: 'x', type: 'text', label: 'X' }], out: [{ name: 'y', type: 'text', label: 'Y' }] },
    own = pane('own', 'made', 0, { made: 'a0123456789ab', ports, folder: 'f' });
  assert.ok(toolOf(migrate({ v: LAYOUT_VERSION, panes: [pane('f', 'folder'), own] }), 'f'));
  assert.equal(
    toolOf(
      migrate({
        v: LAYOUT_VERSION,
        panes: [pane('f', 'folder'), own, pane('bc', 'folder', 0, { board: 'inner', folder: 'f' })],
      }),
      'f',
    ),
    null,
  );
  assert.equal(
    toolOf(
      migrate({
        v: LAYOUT_VERSION,
        panes: [
          pane('f', 'folder'),
          own,
          pane('g', 'folder', 0, { folder: 'f' }),
          pane('bc', 'folder', 0, { board: 'inner', folder: 'g' }),
        ],
      }),
      'f',
    ),
    null,
  );
});

test('a chain’s board with a board card that has a Semantic card with tools counts as one with tools', () => {
  const boards = [
    board('chain', [pane('in', 'enter'), pane('bc', 'folder', 0, { board: 'inner' })]),
    board('inner', [pane('a', 'ai'), pane('sl', 'slider')], [cord('sl', 'agent', 'a', 'tools')]),
    board('plain', [pane('b', 'ai')]),
  ];
  assert.equal(armedOn(boards)({ app: 'chain', board: 'chain' }), true);
  assert.equal(armedOn(boards)({ app: 'chain', board: 'plain' }), false);
});
