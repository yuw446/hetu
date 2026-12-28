import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeMoves } from '../../src/boards/moves.js';
import { cutBy, going, moved } from '../../desk/boards/move.js';
import { USUAL } from '../../desk/boards/grow-rules.js';
import { migrate } from '../../desk/boards/layout.js';
import { difference, makeSteps, takeBack } from '../../desk/boards/undo.js';
import { makeLocal } from '../../desk/boards/local.js';

const E = 'fran@example.com',
  pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 168, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });
const layout = (panes = [], cables = []) =>
    migrate({ v: 42, camera: { x: 0, y: 0, scale: 1 }, panes, cables, deck: panes.map((p) => p.id) }),
  ids = (l) => l.panes.map((p) => p.id).sort();
const chain = () =>
  layout(
    [pane('a', 'ai', { wait: true }), pane('b', 'ai', { x: 480, y: 240 }), pane('c', 'ai', { x: 960 })],
    [cord('a', 'text', 'b', 'text'), cord('b', 'text', 'c', 'text')],
  );

test('cards go with the cords between them, as they were arranged; cords to those that stay are unplugged', () => {
  const l = chain(),
    r = moved(l, ['a', 'b'], layout());
  assert.deepEqual(
    [ids(r.from), ids(r.to), r.cut, r.from.cables.length, r.to.cables.length],
    [['c'], ['a', 'b'], 1, 0, 1],
  );
  assert.equal(cutBy(l, going(l, ['a', 'b'])).length, 1);
  const at = (id) => r.to.panes.find((p) => p.id === id);
  assert.deepEqual([at('b').x - at('a').x, at('b').y - at('a').y, at('a').wait], [480, 240, true]);
  assert.deepEqual([ids(l), l.cables.length], [['a', 'b', 'c'], 2], 'neither layout is changed');
  // On a board with cards, under them.
  const under = moved(l, ['a'], layout([pane('z', 'slider', { x: 96, y: 96 })])).to.panes.find((p) => p.id === 'a');
  assert.ok(under.y >= 96 + 168);
  assert.equal(under.x, 96);
});

test('a stack takes its cards along, and a card out of a stack stands by itself', () => {
  const l = layout(
    [
      pane('f', 'folder', { title: 'Mine' }),
      pane('a', 'ai', { folder: 'f' }),
      pane('b', 'ai', { folder: 'f' }),
      pane('z', 'ai'),
    ],
    [cord('a', 'text', 'b', 'text'), cord('b', 'text', 'z', 'text')],
  );
  const r = moved(l, ['f'], layout());
  assert.deepEqual([ids(r.to), ids(r.from), r.tops, r.cut], [['a', 'b', 'f'], ['z'], ['f'], 1]);
  const one = moved(l, ['a', 'b'], layout());
  assert.deepEqual([ids(one.from), one.to.panes.some((p) => p.folder)], [['z'], false], 'the empty stack goes');
});

test('a board that’s full takes no more', () => {
  const full = layout(Array.from({ length: USUAL }, (_, i) => pane(`s${i}`, 'slider', { x: i * 300 })));
  assert.match(moved(chain(), ['a'], full).problem, /hasn’t room/);
  assert.ok(moved(chain(), ['gone'], layout()).problem);
});

function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    moves = makeMoves({ db, desk, made, usual: () => 'usual-1' });
  const board = (id) => desk.list(E).find((b) => b.id === id),
    put = (id, l, more = {}) => {
      const r = desk.put(E, id, { name: id, position: 1, version: 0, layout: l, ...more });
      assert.equal(r.status, 200, r.error);
      return r.board;
    };
  desk.list(E);
  put('one', chain());
  put('two', layout([pane('z', 'slider')]));
  const go = (cards, more = {}) =>
    moves.move(E, {
      board: 'one',
      version: board('one').version,
      cards,
      ...(more.name ? {} : { to: 'two', toVersion: board('two').version }),
      ...more,
    });
  return { db, desk, made, moves, board, put, go };
}

test('both boards are saved, or neither', () => {
  const a = boot(),
    r = a.go(['a', 'b']);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual([ids(a.board('one').layout), ids(a.board('two').layout)], [['c'], ['a', 'b', 'z']]);
  const n = a.go(['c'], { name: 'New one' });
  assert.equal(n.status, 200, n.error);
  assert.deepEqual(
    [a.board(n.to.id).name, ids(a.board(n.to.id).layout), ids(a.board('one').layout)],
    ['New one', ['c'], []],
  );
  const b = boot(),
    real = b.desk.put;
  b.desk.put = (e, id, ...x) => (id === 'one' ? { status: 413, error: 'no' } : real(e, id, ...x));
  assert.equal(b.go(['a']).status, 413);
  assert.deepEqual([ids(b.board('one').layout), ids(b.board('two').layout)], [['a', 'b', 'c'], ['z']]);
  assert.equal(b.go(['a'], { name: 'X' }).status, 413);
  assert.equal(
    b.desk.list(E).some((x) => x.name === 'X'),
    false,
    'and no new board is left behind',
  );
  b.desk.put = () => {
    throw Error('broke');
  };
  assert.throws(() => b.go(['a']));
  assert.deepEqual(ids(b.board('one').layout), ['a', 'b', 'c']);
});

test('what’s refused: old versions, other people’s boards, a board into itself', () => {
  const a = boot();
  assert.equal(a.go(['a'], { version: 0 }).status, 409);
  assert.equal(a.go(['a'], { toVersion: 99 }).status, 409);
  assert.equal(a.moves.move('friend@example.com', { board: 'one', version: 1, cards: ['a'], name: 'x' }).status, 404);
  assert.equal(a.go(['a'], { to: 'nope' }).status, 404);
  assert.equal(a.go(['a'], { to: 'one' }).status, 400);
  assert.equal(a.moves.move(E, null).status, 404);
  const one = a.board('one');
  one.layout.panes.push(pane('w', 'folder', { board: 'two' }));
  a.desk.put(E, 'one', one);
  assert.match(a.go(['w']).error, /is that board/);
});

test('a sensitive card moves only after the check, and stays sensitive', async () => {
  const a = boot();
  a.desk.locks.set(E, ['a'], true);
  assert.equal(a.go(['a']).status, 423);
  assert.deepEqual(ids(a.board('two').layout), ['z']);
  await a.desk.locks.during(
    () => {
      throw Error('428');
    },
    async () => assert.throws(() => a.go(['a']), /428/),
  );
  assert.deepEqual([ids(a.board('one').layout), ids(a.board('two').layout)], [['a', 'b', 'c'], ['z']]);
  await a.desk.locks.during(
    () => {},
    async () => assert.equal(a.go(['a']).status, 200),
  );
  assert.deepEqual(a.desk.locks.list(E), ['a']);
});

test('the same AI goes on answering, and a stranger’s card stays one', () => {
  const a = boot();
  a.put('three', layout([pane('q', 'ai'), pane('own', 'ai', { who: 'openai' })]), { ai: { words: { who: 'gemini' } } });
  a.desk.markGiven(E, ['three']);
  const r = a.moves.move(E, {
    board: 'three',
    version: a.board('three').version,
    cards: ['q', 'own'],
    to: 'two',
    toVersion: a.board('two').version,
  });
  assert.equal(r.status, 200, r.error);
  const at = (id) => a.board('two').layout.panes.find((p) => p.id === id);
  assert.deepEqual([at('q').who, at('own').who], ['gemini', 'openai']);
  assert.ok(a.desk.given(E).card(at('q'), a.board('two')));
  const two = a.board('two');
  a.desk.setAi(E, 'two', { ...two, ai: { words: { who: 'openai' } } }, 'usual-1');
  assert.equal(a.go(['a']).status, 200);
  assert.equal(at('a').model, 'usual-1');
});

test('one step takes it back on both boards, from either of them', () => {
  const steps = makeSteps(),
    one = { id: 'one', name: 'One', layout: chain() },
    two = { id: 'two', name: 'Two', layout: layout([pane('z', 'slider')]) };
  steps.know(one);
  steps.know(two);
  const r = moved(one.layout, ['a', 'b'], two.layout),
    was = [one, two].map((b) => structuredClone(b));
  one.layout = r.from;
  two.layout = r.to;
  assert.ok(steps.note([one, two], () => 'x', { says: 'moved', far: true }));
  assert.ok(steps.top(new Set(['one'])));
  assert.ok(steps.top(new Set(['two'])));
  assert.equal(steps.top(new Set(['three'])), null);
  const s = steps.top(new Set(['one'])),
    back = s.parts.map(({ id, d }) => takeBack(d, id === 'one' ? one : two).doc.layout);
  assert.deepEqual(
    back.map(ids),
    was.map((b) => ids(b.layout)),
  );
  assert.equal(back[0].cables.length, 2);
  assert.ok(difference(was[0], { name: 'One', layout: back[0] }) === null);
});

test('without signing in, in the browser', async () => {
  const kept = new Map(),
    local = makeLocal({
      storage: {
        getItem: (k) => kept.get(k) ?? null,
        setItem: (k, v) => kept.set(k, v),
        removeItem: (k) => kept.delete(k),
      },
    }),
    ask = async (path, method, body) => {
      const r = await local(path, { method, body: body && JSON.stringify(body) });
      return { status: r.status, ...(await r.json()) };
    };
  const b = (await ask('/desk/api/state')).boards[0],
    saved = await ask(`/desk/api/boards/${b.id}`, 'PUT', { ...b, layout: chain() });
  const r = await ask('/desk/api/move', 'POST', {
    board: b.id,
    version: saved.board.version,
    cards: ['a'],
    name: 'There',
  });
  assert.equal(r.status, 200, r.error);
  const all = (await ask('/desk/api/state')).boards;
  assert.deepEqual(
    all.map((x) => ids(x.layout)),
    [['b', 'c'], ['a']],
  );
  assert.equal(all[1].name, 'There');
});
