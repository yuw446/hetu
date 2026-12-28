import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makeMoves } from '../../src/boards/moves.js';
import { running } from '../../desk/agents/board-ai.js';

const E = 'fran@example.com';
const PC = { kind: 'pictures', who: 'client', model: 'pc/flux' };
const at = (panes) => panes.map((p, i) => ({ x: i * 400, y: 0, w: 360, h: 360, ...p }));

/** A desk with these boards, { id: its cards }, and a PC that makes pictures. */
function boot(boards, { owner = true } = {}) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: 1e12 },
    desk = makeDesk({ db, now: () => clock.at }),
    models = [
      { id: 'pc/flux', name: 'FLUX on PC', on: false },
      { id: 'pc/other', name: 'Other on PC', on: true },
    ];
  desk.list(E);
  const put = (id, panes, more = {}) => {
    const b = desk.list(E).find((x) => x.id === id);
    const r = desk.put(E, id, {
      name: id,
      version: b?.version ?? 0,
      layout: { panes: at(panes), cables: [] },
      ...more,
    });
    assert.equal(r.status, 200, r.error);
    return r.board;
  };
  for (const [id, panes] of Object.entries(boards)) put(id, panes);
  const ai = makeAi({
    db,
    desk,
    pictures: { cards: () => [], file: () => null, has: () => false, last: () => [], fits: () => true },
    clients: { waitsFor: () => 'PC', list: (_, what) => (what === 'picture' ? models : []) },
    isOwner: () => owner,
    hasKey: () => true,
    keyFor: () => 'key',
    readNote: async () => null,
    fetchImpl: async () => new Response('{}'),
  });
  const board = (id) => desk.list(E).find((x) => x.id === id),
    versions = () => Object.fromEntries(desk.list(E).map((b) => [b.id, b.version]));
  return {
    db,
    clock,
    desk,
    ai,
    put,
    board,
    versions,
    set: (o) => ai.setEverywhere(E, { ...PC, boards: [], versions: versions(), ...o }),
    who: (id, card) => {
      const p = running(board(id)).layout.panes.find((x) => x.id === card);
      return p.model || p.who || 'usual';
    },
  };
}
const paint = (id, more = {}) => ({ id, app: 'paint', ...more });

test('one choice for everywhere goes to the boards that were ticked, and no card on another changes', async () => {
  const g = boot({
    a: [paint('a1'), paint('a2', { who: 'openai' })],
    b: [paint('b1')],
    c: [paint('c1', { who: 'openai' })],
  });
  const c = g.board('c').version,
    r = await g.set({ boards: ['a'] });
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.everywhere, { pictures: { who: 'client', model: 'pc/flux' } });
  assert.deepEqual([g.who('a', 'a1'), g.who('a', 'a2')], ['pc/flux', 'pc/flux'], 'also while the PC is off');
  assert.deepEqual([g.who('b', 'b1'), g.who('c', 'c1')], ['usual', 'openai']);
  assert.equal(g.board('c').version, c, 'not even saved again');
});

test('a new board follows it, and so does one that gets its first picture card', async () => {
  const g = boot({ a: [paint('a1')], empty: [{ id: 'n', app: 'notes' }] });
  await g.set({ boards: ['a'] });
  assert.equal(g.board('empty').ai, undefined);
  g.put('empty', [{ id: 'n', app: 'notes' }, paint('e1')]);
  g.put('fresh', [paint('f1'), paint('f2', { who: 'openai' })]);
  assert.deepEqual(
    [g.who('empty', 'e1'), g.who('fresh', 'f1'), g.who('fresh', 'f2')],
    ['pc/flux', 'pc/flux', 'openai'],
  );
  // A board that has such cards and no choice was left out, and a new card there does as the others do.
  const h = boot({ a: [paint('a1')] });
  await h.set({});
  h.put('a', [paint('a1'), paint('a2')]);
  assert.deepEqual([h.who('a', 'a1'), h.who('a', 'a2')], ['usual', 'usual']);
});

test('another choice for everywhere takes along the boards that follow it, but for those left out', async () => {
  const g = boot({ a: [paint('a1')], b: [paint('b1')] });
  await g.set({ boards: ['a', 'b'] });
  await g.set({ model: 'pc/other', boards: ['a'] });
  assert.deepEqual([g.who('a', 'a1'), g.who('b', 'b1')], ['pc/other', 'pc/flux']);
  assert.equal(g.board('b').ai.pictures.all, undefined, 'its own from now on');
  // Taken away: everything goes on as it is.
  await g.set({ who: '', model: '' });
  assert.equal(g.desk.everywhere.of(E), null);
  assert.equal(g.who('a', 'a1'), 'pc/other');
  g.put('late', [paint('l1')]);
  assert.equal(g.who('late', 'l1'), 'usual');
});

test('a board can be given its own choice, and follow the one for everywhere again', async () => {
  const g = boot({ a: [paint('a1')] });
  await g.set({ boards: ['a'] });
  const own = (o) => g.ai.setBoard(E, 'a', { kind: 'pictures', cards: ['a1'], version: g.board('a').version, ...o });
  assert.equal((await own({ who: 'openai' })).status, 200);
  await g.set({ model: 'pc/other' });
  assert.equal(g.who('a', 'a1'), 'openai');
  assert.equal((await own({ who: 'all' })).status, 200);
  assert.equal(g.who('a', 'a1'), 'pc/other');
  assert.equal(g.board('a').ai.pictures.all, true);
  await g.set({ who: '', model: '' });
  assert.equal((await own({ who: 'all' })).status, 409);
});

test('it’s all of the boards or none, and a sensitive card asks for the check first', async () => {
  const g = boot({ a: [paint('a1')], b: [paint('b1')] });
  g.desk.locks.set(E, ['b1'], true);
  const before = g.versions(),
    r = await g.set({ boards: ['a', 'b'] });
  assert.equal(r.status, 423);
  assert.equal(r.locked, 'b');
  assert.deepEqual(g.versions(), before);
  assert.equal(g.desk.everywhere.of(E), null);
  assert.equal((await g.set({ boards: ['a'] })).status, 200);
});

test('what can’t be chosen, or was chosen on older boards, changes nothing', async () => {
  const g = boot({ a: [paint('a1')] }),
    no = async (o, status) => assert.equal((await g.set({ boards: ['a'], ...o })).status, status);
  await no({ kind: 'sounds' }, 400);
  await no({ boards: 'a' }, 400);
  await no({ who: 'nobody' }, 400);
  await no({ model: 'pc/gone' }, 400);
  await no({ versions: {} }, 409);
  assert.equal(g.desk.everywhere.of(E), null);
  // Someone who isn't an owner chooses too, but has no computer to choose.
  const theirs = boot({ a: [paint('a1')] }, { owner: false });
  assert.equal((await theirs.set({})).status, 400);
  assert.equal((await theirs.set({ who: 'gemini', model: '' })).status, 200);
});

test('an older version of a board brings back what ran it then, as its own', async () => {
  const g = boot({ a: [paint('a1')] });
  await g.set({ boards: ['a'] });
  const n = g.desk.history.list(E, 'a').versions[0].n;
  g.clock.at += 3600_000;
  await g.set({ model: 'pc/other', boards: ['a'] });
  const r = g.desk.goBack(E, 'a', n);
  assert.equal(r.status, 200, r.error);
  assert.equal(g.who('a', 'a1'), 'pc/flux');
  assert.equal(g.board('a').ai.pictures.all, undefined);
});

test('a card that moves to a board without any keeps the AI it had', async () => {
  const g = boot({ a: [paint('a1'), paint('a2')], b: [{ id: 'n', app: 'notes' }] });
  await g.set({});
  const moves = makeMoves({ db: g.db, desk: g.desk, made: makeMade({ db: g.db, desk: g.desk }), usual: () => 'usual' }),
    r = moves.move(E, {
      board: 'a',
      cards: ['a1'],
      to: 'b',
      version: g.board('a').version,
      toVersion: g.board('b').version,
    });
  assert.equal(r.status, 200, r.error);
  assert.equal(g.who('b', 'a1'), 'gemini');
});
