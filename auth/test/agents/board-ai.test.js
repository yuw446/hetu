import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { asRun, follow, keepOwn, running, safeAi } from '../../desk/agents/board-ai.js';

const E = 'fran@example.com';
const MAC = {
  models: [{ id: 'mac/klein', name: 'klein on Studio' }],
  words: [{ id: 'mac/gemma', name: 'gemma on Studio' }],
};

/** A desk with a board of these cards, a computer that's on or off, and nothing that reaches the internet. */
function boot(
  panes,
  {
    on = true,
    keys = true,
    cables = [],
    reply = async () => {
      throw new Error('offline');
    },
  } = {},
) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: 1e12 },
    desk = makeDesk({ db, now: () => clock.at }),
    sent = [],
    asked = [],
    [b] = desk.list(E);
  assert.equal(
    desk.put(E, b.id, {
      name: 'Art',
      version: b.version,
      layout: { panes: panes.map((p, i) => ({ x: i * 400, y: 0, w: 360, h: 360, ...p })), cables },
    }).status,
    200,
  );
  const computer = { on },
    list = (what) => MAC[what].map((m) => ({ ...m, on: computer.on }));
  const clients = {
    waitsFor: () => (computer.on ? '' : 'Studio'),
    list: (_, what) => list(what === 'picture' ? 'models' : 'words'),
    ask: async (...a) => {
      asked.push(a);
      throw new Error('not here');
    },
    draw: async (...a) => {
      asked.push(a);
      throw new Error('not here');
    },
  };
  const pictures = { cards: () => [], file: () => null, has: () => false, last: () => [], fits: () => true };
  const ai = makeAi({
    db,
    desk,
    pictures,
    clients,
    hasKey: () => keys,
    keyFor: (_, s) => (keys ? `${s}-key` : ''),
    pause: async () => {},
    readNote: async () => null,
    fetchImpl: async (url) => {
      sent.push(String(url));
      return reply();
    },
  });
  const board = () => desk.list(E).find((x) => x.id === b.id),
    pane = (id) => board().layout.panes.find((p) => p.id === id);
  const set = (o) => ai.setBoard(E, b.id, { version: board().version, cards: [], ...o });
  return {
    db,
    clock,
    desk,
    ai,
    sent,
    asked,
    id: b.id,
    board,
    pane,
    set,
    computer,
    runs: (id) => running(board()).layout.panes.find((p) => p.id === id),
  };
}

test('a card without a choice of its own runs with its board’s, and one that has its own keeps it', () => {
  const ai = {
    words: { who: 'claude', model: 'claude-haiku-5-5' },
    pictures: { who: 'client', model: 'mac/klein', hurry: true },
  };
  assert.deepEqual(asRun({ id: 'a', app: 'paint' }, ai), {
    id: 'a',
    app: 'paint',
    who: 'client',
    model: 'mac/klein',
    hurry: true,
  });
  assert.deepEqual(asRun({ id: 'a', app: 'paint', who: 'gemini' }, ai), { id: 'a', app: 'paint', who: 'gemini' });
  assert.deepEqual(asRun({ id: 'a', app: 'ai' }, ai), { id: 'a', app: 'ai', model: 'claude-haiku-5-5' });
  for (const p of [{ app: 'route', by: 'model' }, { app: 'route' }, { app: 'notes' }])
    assert.equal(asRun(p, ai), p, 'nothing an AI answers');
  assert.equal(asRun({ app: 'route', by: 'claude' }, ai).model, 'claude-haiku-5-5');
  assert.equal(
    safeAi({ pictures: { who: '../x' }, words: { who: 'claude', hurry: true, key: 'secret' }, other: 1 }).words.hurry,
    undefined,
  );
  assert.deepEqual(safeAi({ words: { who: 'claude', key: 'secret' } }), { words: { who: 'claude' } });
  assert.equal(safeAi({}), null);
  const p = { app: 'ai', who: 'client', model: 'x', hurry: true, auto: true };
  follow(p);
  assert.deepEqual(p, { app: 'ai' });
  const w = { app: 'ai' };
  keepOwn(w, null, 'usual');
  assert.deepEqual(w, { app: 'ai', model: 'usual' });
  const d = { app: 'paint' };
  keepOwn(d, null, 'usual');
  assert.deepEqual(d, { app: 'paint', who: 'gemini' });
});

test('choosing for a board changes the cards that were ticked and no other', async () => {
  const g = boot([
    { id: 'a', app: 'paint' },
    { id: 'b', app: 'paint', who: 'openai' },
    { id: 'c', app: 'paint' },
    { id: 'w', app: 'ai' },
  ]);
  const r = await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a', 'b'] });
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.board.ai, { pictures: { who: 'client', model: 'mac/klein' } });
  assert.deepEqual(
    ['a', 'b', 'c', 'w'].map((id) => g.runs(id).who),
    ['client', 'client', 'gemini', undefined],
  );
  assert.equal(g.pane('a').who, undefined, 'it follows');
  assert.equal(g.pane('c').who, 'gemini', 'it keeps what it had, as its own');
  // Once more, for a board that’s set: those that follow go along only when they’re ticked.
  await g.set({ kind: 'pictures', who: 'openai', cards: ['a'] });
  assert.deepEqual(
    ['a', 'b', 'c'].map((id) => g.runs(id).who),
    ['openai', 'client', 'gemini'],
  );
  // None any more: nothing changes.
  await g.set({ kind: 'pictures', who: '' });
  assert.equal(g.board().ai ?? null, null);
  assert.deepEqual(
    ['a', 'b', 'c'].map((id) => g.runs(id).who),
    ['openai', 'client', 'gemini'],
  );
});

test('a card added later follows its board, one an agent adds too', async () => {
  const g = boot([{ id: 'a', app: 'paint' }]);
  await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a'] });
  const b = g.board();
  assert.equal(
    g.desk.put(E, g.id, {
      version: b.version,
      layout: { ...b.layout, panes: [...b.layout.panes, { id: 'n', app: 'paint', x: 0, y: 500, w: 360, h: 360 }] },
    }).status,
    200,
  );
  assert.deepEqual([g.runs('n').who, g.runs('n').model], ['client', 'mac/klein']);
  // A page from before this, or anything else that saves a board, can neither take the choice away nor make one.
  g.desk.put(E, g.id, { version: g.board().version, layout: g.board().layout, ai: { pictures: { who: 'openai' } } });
  assert.equal(g.board().ai.pictures.who, 'client');
});

test('a board set to their computer waits for it and never asks a paid AI', async () => {
  const g = boot([{ id: 'a', app: 'paint' }], { on: false });
  await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a'] });
  g.ai.save(E, 'a', { ask: 'A kite' });
  g.ai.run(E, g.id, 'a', 'you');
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(
    g.ai.pending(E).map((x) => [x.card, x.engine, x.model]),
    [['a', 'picture', 'mac/klein']],
    'and that computer is told what waits for it',
  );
  assert.deepEqual(g.sent, []);
  assert.ok(g.ai.state(E, g.id).cards.find((c) => c.card === 'a').waitsFor, 'it waits');
  g.ai.stop?.(E, g.id, 'a');
});

test('a choice that can’t be, or that was made on an older board, is refused and changes nothing', async () => {
  const g = boot([{ id: 'a', app: 'paint' }]),
    v = g.board().version,
    no = async (o, status, id = g.id) =>
      assert.equal(
        (await g.ai.setBoard(E, id, { version: v, kind: 'pictures', who: 'openai', cards: ['a'], ...o })).status,
        status,
      );
  await no({ kind: 'sounds' }, 400);
  await no({ who: 'nobody' }, 400);
  await no({ who: 'client', model: '' }, 400);
  await no({ who: 'client', model: 'mac/other' }, 400);
  await no({ version: v - 1 }, 409);
  await no({}, 404, 'elsewhere');
  assert.equal(g.board().version, v);
  assert.equal(g.pane('a').who, undefined);
  const bare = boot([{ id: 'a', app: 'paint' }], { keys: false });
  assert.match((await bare.set({ kind: 'pictures', who: 'openai', cards: ['a'] })).error, /API key/);
});

test('going back to a version brings back who ran it then', async () => {
  const g = boot([{ id: 'a', app: 'paint' }]);
  await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a'] });
  const n = () => g.desk.history.list(E, g.id).versions[0].n,
    mac = n();
  g.clock.at += 3600_000;
  await g.set({ kind: 'pictures', who: 'openai', cards: ['a'] });
  assert.equal(g.runs('a').who, 'openai');
  const r = g.desk.goBack(E, g.id, mac);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual([g.board().ai.pictures.who, g.runs('a').model], ['client', 'mac/klein']);
});

test('a sensitive card isn’t given another AI without the fresh check, and nothing is half done', async () => {
  const g = boot([
    { id: 'a', app: 'paint' },
    { id: 'b', app: 'paint' },
  ]);
  g.desk.locks.set(E, ['a'], true);
  const v = g.board().version,
    r = await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a', 'b'] });
  assert.equal(r.status, 423);
  assert.equal(r.locked, g.id);
  assert.equal(g.board().version, v);
  assert.equal(
    (await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['b'] })).status,
    200,
    'left as it is, it needs none',
  );
  assert.equal(
    (
      await g.desk.locks.during(
        () => {},
        () => g.set({ kind: 'pictures', who: 'openai', cards: ['a'] }),
      )
    ).status,
    200,
  );
});

test('while an allowed loop goes round, its board’s AI can’t be changed', async () => {
  const c = (from, out, to, into) => ({ from, out, to, in: into });
  let release;
  const slow = new Promise((go) => {
    release = go;
  });
  const g = boot(
    [
      { id: 'loop', app: 'loop', rounds: 2 },
      { id: 'w', app: 'ai' },
    ],
    { cables: [c('loop', 'round', 'w', 'text'), c('w', 'text', 'loop', 'back')], reply: () => slow },
  );
  g.ai.save(E, 'w', { ask: 'Go on' });
  const started = g.ai.run(E, g.id, 'loop', 'you', '', null, null, null, undefined, { approve: 2 });
  assert.equal(started.status, 200, started.error);
  const until = async (yes) => {
    for (let i = 0; i < 500 && !yes(); i++) await new Promise((r) => setTimeout(r, 2));
    assert.ok(yes());
  };
  await until(() => g.sent.length);
  const r = await g.set({ kind: 'words', who: 'openai', cards: ['w'] });
  assert.equal(r.status, 409);
  assert.match(r.error, /loop/);
  assert.equal(g.runs('w').who, undefined);
  g.ai.stop(E, g.id);
  release(new Response('{}', { status: 400 }));
});

test('a board’s file names neither their computer nor its model', async () => {
  const g = boot([
    { id: 'a', app: 'paint' },
    { id: 'w', app: 'ai' },
  ]);
  await g.set({ kind: 'pictures', who: 'client', model: 'mac/klein', cards: ['a'] });
  await g.set({ kind: 'words', who: 'client', model: 'mac/gemma', cards: ['w'] });
  const files = makeBoardFiles({
    db: g.db,
    desk: g.desk,
    made: makeMade({ db: g.db, desk: g.desk }),
    patches: makePatches({ db: g.db, desk: g.desk }),
    ai: g.ai,
    keys: { routers: () => [], inside: () => false },
    base: 'https://hetu.example',
    sources: () => [],
  });
  const seen = files.look(E, g.id);
  assert.equal(seen.status, 200, seen.error);
  const r = files.make(E, g.id, { stamp: seen.stamp });
  assert.equal(r.status, 200, r.error);
  assert.doesNotMatch(r.file, /mac\/|klein|gemma|Studio/);
});
