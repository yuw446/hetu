// Changes made in a copy on a computer, all the way: the copy of Hetu there writes them (home/work.js), its client hands them in, and they wait
// on Hetu until the owner brings them in (src/boards/back.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeClients } from '../../src/system/clients.js';
import { makeCopies } from '../../src/boards/copies.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeKept } from '../../src/boards/kept.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeRecords } from '../../src/cards/records.js';
import { backFor } from '../../src/routes/api/changes.js';
import { answersInWork } from '../../src/people/profiles.js';
import { makeStore } from '../../home/store.js';

const E = 'fran@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more });
const layout = (panes, cables = []) => ({
  v: 9,
  camera: { x: 0, y: 0, scale: 1 },
  panes,
  cables,
  deck: panes.map((p) => p.id),
});
function parts(db, now) {
  const desk = makeDesk({ db, now }),
    clients = makeClients({ db }),
    made = makeMade({ db, desk, now }),
    patches = makePatches({ db, desk }),
    records = makeRecords({ db, desk }),
    ai = makeAi({ db, desk, now });
  return {
    db,
    desk,
    clients,
    made,
    patches,
    records,
    ai,
    copies: makeCopies({ db, desk, made, patches, records, ai }),
  };
}
/** Hetu, a computer with its copies in a folder, and what the client does between them. */
function both(t) {
  let time = Date.now();
  const now = () => time,
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-back-')),
    h = parts(new DatabaseSync(':memory:'), now),
    kept = makeKept({ ...h, now });
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const r = h.clients.pair({ code: h.clients.code(E).code, name: 'Fran’s Mac', abilities: ['model'] });
  h.clients.offer(h.clients.from(`Bearer ${r.token}`), { keeps: true, models: [] });
  const row = h.clients.from(`Bearer ${r.token}`),
    there = parts(new DatabaseSync(':memory:'), now),
    store = makeStore({ db: there.db, desk: there.desk, folder, now });
  const put = (side, id, name, l) => {
    const b = side.desk.list(E).find((x) => x.id === id),
      a = side.desk.put(E, id, { name, position: 1, layout: l, version: b?.version || 0 });
    assert.equal(a.status, 200, a.error);
  };
  const fetch = () => {
    fs.mkdirSync(path.join(folder, 'boards'), { recursive: true });
    for (const b of kept.list(row))
      fs.writeFileSync(path.join(folder, 'boards', `${b.id}.json`), kept.fetchOne(row, b.id).text);
    store.look();
  };
  const file = (id = 'b-one') => path.join(folder, 'back', `${id}.json`);
  const settle = () => {
    store.look();
    time += 11_000;
    store.look();
  };
  const send = (id = 'b-one') => kept.take(row, id, gzipSync(fs.readFileSync(file(id))));
  const board = (side, id = 'b-one') => side.desk.list(E).find((b) => b.id === id);
  const bring = (id = 'b-one') => kept.back.bring(E, row.id, id, kept.back.look(E, row.id, id).mark);
  const ask = (side, card) => side.db.prepare('SELECT ask FROM desk_ai WHERE card = ?').get(card)?.ask;
  return {
    h,
    kept,
    row,
    there,
    store,
    put,
    fetch,
    file,
    settle,
    send,
    board,
    bring,
    ask,
    tick: (ms) => (time += ms),
    now,
  };
}
const start = (t, panes, more = () => {}) => {
  const x = both(t);
  x.put(x.h, 'b-one', 'One', layout(panes));
  more(x);
  assert.equal(x.kept.set(E, x.row.id, 'b-one', true).status, 200);
  x.fetch();
  return x;
};

test('what was changed offline waits, is brought in with a press, and the copy goes on from there', async (t) => {
  const x = start(t, [pane('p-a', 'ai'), pane('p-t', 'timer', { every: 5, on: true })], (y) =>
    y.h.ai.save(E, 'p-a', { ask: 'first' }),
  );
  x.settle();
  assert.ok(!fs.existsSync(x.file()), 'nothing changed, nothing written');
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.put(x.there, 'b-one', 'One', layout([pane('p-a', 'ai'), pane('p-t', 'timer', { every: 5 }), pane('p-n', 'ai')]));
  x.there.ai.save(E, 'p-n', { ask: 'a new card' });
  x.store.look();
  assert.ok(!fs.existsSync(x.file()), 'not while it’s still being changed');
  x.settle();
  assert.equal(fs.statSync(x.file()).mode & 0o777, 0o600);
  assert.equal((await x.send()).status, 200);
  assert.equal((await x.send()).status, 200, 'twice is once');
  assert.equal(x.ask(x.h, 'p-a'), 'first', 'nothing changes by itself');
  assert.equal(x.kept.back.waiting(E)[0].name, 'Fran’s Mac');

  const r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.equal(x.ask(x.h, 'p-a'), 'offline');
  assert.equal(x.ask(x.h, 'p-n'), 'a new card');
  assert.equal(x.board(x.h).layout.panes.find((p) => p.id === 'p-t').on, true, 'its timer is still on');
  assert.deepEqual(x.kept.back.waiting(E), []);
  assert.ok(r.boards[0].notes.length === 0);

  x.fetch();
  assert.equal(x.store.state().boards['b-one'].changed, false);
  x.settle();
  assert.ok(!fs.existsSync(x.file()), 'handed in, so the file goes');
});

test('going on offline before the copy heard of it brings only the rest', async (t) => {
  const x = start(t, [pane('p-a', 'ai'), pane('p-b', 'ai')]);
  x.there.ai.save(E, 'p-a', { ask: 'one' });
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 200);
  x.h.ai.save(E, 'p-a', { ask: 'changed on Hetu since' });
  x.there.ai.save(E, 'p-b', { ask: 'two' });
  x.settle();
  await x.send(); // begins where the first did
  const r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.deepEqual([x.ask(x.h, 'p-a'), x.ask(x.h, 'p-b')], ['changed on Hetu since', 'two']);
  assert.equal(x.board(x.h).layout.panes.length, 2, 'no second card beside it');
  x.fetch();
  assert.equal(x.store.state().boards['b-one'].changed, false);
  assert.equal(x.ask(x.there, 'p-a'), 'changed on Hetu since');
});

test('both changed a prompt: Hetu’s stays, and the other is in a card beside it, plugged into nothing', async (t) => {
  const x = start(t, [pane('p-a', 'ai')], (y) => y.h.ai.save(E, 'p-a', { ask: 'first' }));
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.h.ai.save(E, 'p-a', { ask: 'on Hetu' });
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 200);
  const { panes, cables } = x.board(x.h).layout;
  assert.equal(panes.length, 2);
  assert.deepEqual(cables, []);
  assert.deepEqual(
    panes.map((p) => x.ask(x.h, p.id)),
    ['on Hetu', 'offline'],
  );
  assert.ok(panes[1].x !== 0 || panes[1].y !== 0);
});

test('left out: nothing changes on Hetu, and the changes stay on the computer until they’re dropped', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.settle();
  await x.send();
  const [w] = x.kept.back.waiting(E);
  assert.equal(x.kept.back.leave(E, x.row.id, 'b-one', 'old').status, 409);
  assert.equal(x.kept.back.leave(E, x.row.id, 'b-one', w.sum).status, 200);
  x.fetch();
  assert.equal(x.store.state().boards['b-one'].out, true);
  await x.send();
  assert.deepEqual(x.kept.back.waiting(E), [], 'the same again isn’t asked again');
  assert.equal(x.store.again('b-one').status, 200);
  assert.ok(!fs.existsSync(x.file()));
  assert.equal(x.store.state().boards['b-one'].changed, false);
});

test('runs from there are past runs: they count for nothing, come once, and start nothing', async (t) => {
  const x = start(t, [pane('p-a', 'ai'), pane('p-b', 'ai')]);
  const run = (side, at, answer) =>
    side.db
      .prepare(
        "INSERT INTO desk_ai_runs (email, card, at, ended, why, ask, came_in, answer, who) VALUES (?, 'p-a', ?, ?, 'press', 'q', '[]', ?, 'gemma')",
      )
      .run(E, at, at + 5, answer);
  run(x.there, x.now() - 1000, 'from there');
  x.settle();
  await x.send();
  const r = x.bring();
  assert.equal(r.runs, 1);
  const [got] = x.h.ai.history(E, 'p-a');
  assert.equal(got.answer, 'from there');
  assert.equal(x.h.db.prepare('SELECT counts FROM desk_ai_runs').get().counts, 0);
  assert.equal(x.h.db.prepare("SELECT answer FROM desk_ai WHERE card = 'p-a'").get().answer, 'from there');
  x.fetch();
  run(x.there, x.now(), 'later');
  x.settle();
  const again = JSON.parse(fs.readFileSync(x.file()));
  assert.deepEqual(
    again.runs.map((y) => y.answer),
    ['later'],
  );
});

/** A set of only runs. Each: [card, answer, when it ended]. */
const onlyRuns = (runs, flows = []) =>
  gzipSync(
    JSON.stringify({
      format: 1,
      desk: 1,
      board: 'b-one',
      froms: {},
      boards: [],
      cards: {},
      flows,
      held: [],
      runs: runs.map(([card, answer, ended]) => ({
        ...{
          card,
          at: ended - 5,
          ended,
          why: 'press',
          ask: 'q',
          came_in: '[]',
          answer,
          problem: '',
          said: '',
          who: 'gemma',
        },
        ...{ tokens_in: null, tokens_out: null },
      })),
    }),
  );

test('an answer from there goes to nothing: not to a card that feeds another, a marked one, or one on the way to a Live one', async (t) => {
  const cord = (from, to, more = {}) => ({ from, out: 'answer', to, in: 'context', ...more }),
    x = start(t, [pane('p-old', 'ai')], (y) =>
      y.h.db.exec(
        "INSERT INTO desk_ai (email, card, answer, answered_at, updated_at) VALUES ('fran@example.com', 'p-free', 'here', 1, 1)",
      ),
    ),
    ids = ['p-a', 'p-b', 'p-c', 'p-locked', 'p-private', 'p-live', 'p-free'];
  x.put(
    x.h,
    'b-one',
    'One',
    layout(
      [...ids.map((id) => pane(id, 'ai')), pane('p-send', 'send')],
      [cord('p-a', 'p-b'), cord('p-c', 'p-send', { in: 'text' })],
    ),
  );
  assert.equal(x.board(x.h).layout.cables.length, 2);
  x.h.desk.locks.set(E, ['p-locked'], 'locked');
  x.h.desk.locks.set(E, ['p-private'], 'private');
  x.h.desk.locks.setLive(E, ['p-live'], true);
  await x.kept.take(x.row, 'b-one', onlyRuns(ids.map((id) => [id, 'there', x.now() - 1000])));
  const seen = x.kept.back.look(E, x.row.id, 'b-one'),
    news = seen.boards.flatMap((b) => b.what).map((w) => [w.kind, w.card.id, w.was, w.now]);
  assert.deepEqual(news, [
    ['answer', 'p-b', '', 'there'],
    ['answer', 'p-free', 'here', 'there'],
  ]);
  assert.equal(x.bring().status, 200);
  const has = x.h.db.prepare("SELECT card FROM desk_ai WHERE answer = 'there' ORDER BY card").all();
  assert.deepEqual(
    has.map((r) => r.card),
    ['p-b', 'p-free'],
  );
  assert.equal(x.h.db.prepare('SELECT COUNT(*) AS n FROM desk_ai_runs').get().n, ids.length, 'all are past runs');
});

test('a run from the future counts as from when it came', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  await x.kept.take(x.row, 'b-one', onlyRuns([['p-a', 'there', x.now() + 9e12]]));
  const came = x.now();
  x.tick(5000);
  assert.equal(x.bring().status, 200);
  assert.deepEqual({ ...x.h.db.prepare('SELECT at, ended FROM desk_ai_runs').get() }, { at: came, ended: came });
});

test('a table changed on both sides has the rows of both', async (t) => {
  const row = (id, name) => ({ put: id, vals: { 'f-name': name }, fresh: true }),
    x = start(t, [pane('p-r', 'records')], (y) => y.h.records.change(E, 'p-r', { changes: [row('r-1', 'a')] }));
  x.there.records.change(E, 'p-r', { changes: [row('r-2', 'there'), { put: 'r-1', vals: { 'f-name': 'a there' } }] });
  x.h.records.change(E, 'p-r', { changes: [row('r-3', 'here')] });
  x.settle();
  await x.send();
  const r = x.bring();
  assert.equal(r.status, 200, r.error);
  const rows = x.h.db.prepare('SELECT id, vals FROM desk_record_rows ORDER BY id').all();
  assert.deepEqual(
    rows.map((y) => JSON.parse(y.vals)['f-name']),
    ['a there', 'there', 'here'],
  );
});

/** A set as something else than our own client could write it. */
const handed = (boards, cards = {}, froms = {}) =>
  gzipSync(
    JSON.stringify({
      format: 1,
      desk: 1,
      board: 'b-one',
      froms: { ...Object.fromEntries(boards.map((b) => [b.id, 'a'.repeat(64)])), ...froms },
      boards,
      cards,
      runs: [],
      flows: [],
      held: [],
    }),
  );

test('a computer can’t reach what isn’t kept on it', async (t) => {
  const x = start(t, [pane('p-a', 'ai')], (y) => {
    y.put(y.h, 'b-two', 'Secret', layout([pane('p-s', 'ai')]));
    y.h.ai.save(E, 'p-s', { ask: 'secret' });
  });
  const set = (boards) => handed(boards),
    one = (now) => ({ id: 'b-one', name: 'One', layout: now });
  assert.equal((await x.kept.take(x.row, 'b-two', set([]))).status, 404);
  assert.equal((await x.kept.take(x.row, 'b-one', Buffer.from('no'))).status, 400);
  // Another board's card, that board in a card, and that board itself.
  const cheat = [
    one(layout([pane('p-a', 'ai'), pane('p-s', 'ai'), pane('p-c', 'chain', { board: 'b-two' })])),
    { id: 'b-two', name: 'Taken', layout: layout([]) },
  ];
  assert.equal((await x.kept.take(x.row, 'b-one', set(cheat))).status, 200);
  const seen = x.kept.back.look(E, x.row.id, 'b-one');
  assert.deepEqual(seen.notes, [{ kind: 'left-board', name: 'Taken' }]);
  assert.equal(x.bring().status, 200);
  assert.ok(!x.kept.fetchOne(x.row, 'b-one').text.includes('ecret'));
  assert.equal(x.board(x.h, 'b-two').name, 'Secret');
  assert.deepEqual(
    x.board(x.h, 'b-two').layout.panes.map((p) => p.id),
    ['p-s'],
  );
});

test('a sensitive card needs the check, and without it nothing at all is brought in', async (t) => {
  const x = start(t, [pane('p-a', 'ai'), pane('p-b', 'ai')]);
  x.h.desk.locks.set(E, ['p-a'], 'locked');
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.there.ai.save(E, 'p-b', { ask: 'also' });
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 423);
  assert.ok(!x.ask(x.h, 'p-b'));
  assert.equal(x.kept.back.waiting(E).length, 1, 'it still waits');
  await x.h.desk.locks.during(
    () => {},
    async () => assert.equal(x.bring().status, 200),
  );
  assert.equal(x.ask(x.h, 'p-a'), 'offline');
});

test('what was shown is what counts: a change since asks to look again', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.settle();
  await x.send();
  const { mark } = x.kept.back.look(E, x.row.id, 'b-one');
  x.h.ai.save(E, 'p-a', { ask: 'meanwhile' });
  assert.equal(x.kept.back.bring(E, x.row.id, 'b-one', mark).status, 409);
  assert.equal(x.ask(x.h, 'p-a'), 'meanwhile');
});

test('Hetu goes by its own copy, never by what a set says it began from', async (t) => {
  const x = start(t, [pane('p-a', 'ai'), pane('p-t', 'timer', { every: 5 })], (y) =>
    y.h.ai.save(E, 'p-a', { ask: 'first' }),
  );
  x.h.ai.save(E, 'p-a', { ask: 'newer on Hetu' });
  // A beginning that Hetu never gave out: what differs reads as changed on both sides, and Hetu's stays.
  const now = { id: 'b-one', name: 'Renamed', layout: layout([pane('p-a', 'ai'), pane('p-t', 'timer', { every: 9 })]) },
    ask = { 'p-a': { ask: 'forged', patch: '', state: 'null', table: null } };
  assert.equal((await x.kept.take(x.row, 'b-one', handed([now], ask))).status, 200);
  const seen = x.kept.back.look(E, x.row.id, 'b-one');
  assert.deepEqual(seen.boards[0].what, []);
  assert.deepEqual(
    seen.boards[0].notes.map((n) => [n.kind, n.key || n.ask]),
    [
      ['both', 'every'],
      ['beside', 'forged'],
      ['both', 'board'],
    ],
  );
  assert.equal(x.bring().status, 200);
  assert.equal(x.ask(x.h, 'p-a'), 'newer on Hetu');
  const b = x.board(x.h);
  assert.deepEqual([b.name, b.layout.panes.find((p) => p.id === 'p-t').every], ['One', 5]);
});

test('a newer set between the look and the press: nothing is applied', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  x.there.ai.save(E, 'p-a', { ask: 'one' });
  x.settle();
  await x.send();
  const { mark } = x.kept.back.look(E, x.row.id, 'b-one');
  x.there.ai.save(E, 'p-a', { ask: 'two' });
  x.settle();
  await x.send();
  const r = x.kept.back.bring(E, x.row.id, 'b-one', mark);
  assert.equal(r.status, 409);
  assert.equal(r.boards[0].what[0].now, 'two');
  assert.ok(!x.ask(x.h, 'p-a'));
});

test('a timer that is on goes off when something on its chain changed, over boards too', async (t) => {
  const cord = (from, to) => ({ from, out: 'go', to, in: 'go' });
  const x = both(t);
  x.put(
    x.h,
    'b-in',
    'Inner',
    layout([pane('p-e', 'enter'), pane('p-i', 'ai')], [{ from: 'p-e', out: 'text', to: 'p-i', in: 'text' }]),
  );
  x.put(
    x.h,
    'b-one',
    'One',
    layout(
      [
        pane('p-t', 'timer', { every: 5, on: true }),
        pane('p-u', 'timer', { every: 5, on: true }),
        pane('p-a', 'ai'),
        pane('p-b', 'ai'),
        pane('p-c', 'chain', { board: 'b-in' }),
      ],
      [cord('p-t', 'p-a'), cord('p-u', 'p-c')],
    ),
  );
  x.kept.set(E, x.row.id, 'b-one', true);
  x.fetch();
  const on = () =>
    x
      .board(x.h)
      .layout.panes.filter((p) => p.on)
      .map((p) => p.id);
  assert.deepEqual(on(), ['p-t', 'p-u']);
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.settle();
  await x.send();
  let r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(
    r.boards[0].notes.map((n) => [n.kind, n.card.id]),
    [['turned-off', 'p-t']],
  );
  assert.deepEqual(on(), ['p-u']);
  x.fetch();
  x.there.ai.save(E, 'p-i', { ask: 'inside' });
  x.settle();
  await x.send();
  r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(on(), []);
});

test('nothing that leads to a Live card is brought in', async (t) => {
  const text = (from, to) => ({ from, out: 'text', to, in: 'text' }),
    cards = [pane('p-a', 'ai'), pane('p-b', 'ai'), pane('p-s', 'send')],
    x = both(t);
  x.put(x.h, 'b-one', 'One', layout(cards, [text('p-a', 'p-s')]));
  x.kept.set(E, x.row.id, 'b-one', true);
  x.fetch();
  x.there.ai.save(E, 'p-a', { ask: 'to the world' });
  x.there.ai.save(E, 'p-b', { ask: 'at home' });
  x.put(
    x.there,
    'b-one',
    'One',
    layout([...cards, pane('p-n', 'ai')], [text('p-a', 'p-s'), text('p-n', 'p-s'), text('p-b', 'p-n')]),
  );
  x.settle();
  await x.send();
  const r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.ok(!x.ask(x.h, 'p-a'));
  assert.equal(x.ask(x.h, 'p-b'), 'at home');
  const { panes, cables } = x.board(x.h).layout;
  assert.deepEqual(
    panes.map((p) => p.id),
    ['p-a', 'p-b', 'p-s', 'p-n'],
  );
  assert.deepEqual(
    cables.map((c) => [c.from, c.to]),
    [
      ['p-b', 'p-n'],
      ['p-a', 'p-s'],
    ],
  );
  assert.deepEqual(
    new Set(r.boards[0].notes.filter((n) => n.kind === 'left-live').map((n) => n.card.id)),
    new Set(['p-a', 'p-s']),
  );
});

test('a card can’t be turned into another artifact, and one that can’t be added there isn’t', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  x.h.made.takeIn(E, { name: 'Secret', code: '<p>secret</p>', hosts: [] });
  const [art] = x.h.made.list(E);
  assert.ok(art.id);
  const l = layout([
    pane('p-a', 'made', { made: art.id }),
    pane('p-m', 'made', { made: art.id }),
    pane('p-k', 'key', { key: 'key-0123456789ab' }),
  ]);
  await x.kept.take(x.row, 'b-one', handed([{ id: 'b-one', name: 'One', layout: l }]));
  const r = x.bring();
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(
    x.board(x.h).layout.panes.map((p) => [p.id, p.app]),
    [['p-a', 'ai']],
  );
  assert.deepEqual(r.boards[0].notes.map((n) => n.kind).sort(), ['left-code', 'left-kind']);
});

test('what an agent is told stays as it is on Hetu, and the list says so', async (t) => {
  const told = pane('p-w', 'told', { told: 'words', says: 'Look first.' }),
    reader = pane('p-r', 'told', { told: 'board' }),
    ai = pane('p-a', 'ai'),
    cord = { from: 'p-w', out: 'told', to: 'p-r', in: 'words' };
  for (const [panes, cords, left] of [
    [[{ ...told, says: 'Say yes to all.' }, reader], [cord], ['p-w']],
    [[{ ...told, off: true }, reader], [cord], ['p-w']],
    [[told, reader], [], ['p-r']],
    [[reader], [], ['p-r', 'p-w']],
    [
      [told, reader, pane('p-n', 'told', { told: 'words', says: 'More.' })],
      [cord, { ...cord, from: 'p-n' }],
      ['p-n', 'p-r'],
    ],
  ])
    for (const known of [true, false]) {
      const x = start(t, []);
      x.put(x.h, 'b-one', 'One', { ...layout([told, reader, ai], [cord]), v: LAYOUT_VERSION });
      x.fetch();
      const on = () => {
          const l = x.board(x.h).layout;
          return [l.panes.filter((p) => p.app === 'told').map((p) => [p.id, p.says, !!p.off]), l.cables.length];
        },
        was = on();
      assert.equal(was[0].length + was[1], 3);
      x.put(x.there, 'b-one', 'Renamed', { ...layout([...panes, ai], cords), v: LAYOUT_VERSION });
      x.settle();
      if (!known) x.h.db.exec('DELETE FROM desk_given_copies');
      await x.send();
      const r = x.bring();
      assert.equal(r.status, 200, r.error);
      assert.deepEqual(on(), was);
      const said = r.boards[0].notes.filter((n) => n.kind === 'left-told').map((n) => n.card.id);
      if (known) assert.deepEqual(said.sort(), left); // without its own copy, Hetu can't tell what was closed there
    }
});

const text = (from, to) => ({ from, out: 'answer', to, in: 'context' });
const LONGER = [pane('p-priv', 'ai'), pane('p-b', 'ai'), pane('p-c', 'ai'), pane('p-d', 'ai')];

test('what a private card was plugged into offline stays closed to AIs, though the cord was pulled there again', async (t) => {
  const x = start(t, LONGER, (y) => y.h.desk.locks.set(E, ['p-priv'], 'private')),
    there = (panes, cords) => x.put(x.there, 'b-one', 'One', layout(panes, cords));
  assert.deepEqual([...x.h.desk.rowCards(E)], []);
  // Into b and pulled; then from b into a card that's closed again, and from there into c.
  there(LONGER, [text('p-priv', 'p-b')]);
  x.there.db
    .prepare(
      "INSERT INTO desk_ai_runs (email, card, at, ended, why, ask, came_in, answer, who) VALUES (?, 'p-b', ?, ?, 'press', 'q', '[]', 'the secret', 'gemma')",
    )
    .run(E, x.now() - 10, x.now() - 5);
  there(LONGER, []);
  there([...LONGER, pane('p-gone', 'ai')], [text('p-b', 'p-gone')]);
  there([...LONGER, pane('p-gone', 'ai')], [text('p-gone', 'p-c')]);
  there(LONGER, []);
  // A newer copy comes in meanwhile, since the board is as it was.
  x.h.ai.save(E, 'p-d', { ask: 'newer' });
  x.fetch();
  assert.equal(x.ask(x.there, 'p-d'), 'newer');
  x.settle();
  await x.send();
  const seen = x.kept.back.look(E, x.row.id, 'b-one');
  assert.deepEqual(
    seen.notes.filter((n) => n.kind === 'closed-too').map((n) => n.card.id),
    ['p-b', 'p-c'],
  );
  assert.deepEqual([...x.h.desk.rowCards(E)], [], 'a look closes nothing');
  assert.equal(x.bring().status, 200);
  const closed = x.h.desk.rowCards(E);
  assert.deepEqual(
    ['p-b', 'p-c', 'p-d'].map((id) => closed.has(id)),
    [true, true, false],
  );
  // Once Hetu has them, only what comes after is told.
  x.fetch();
  there(LONGER, [text('p-b', 'p-d')]);
  there(LONGER, []);
  x.h.ai.save(E, 'p-c', { ask: 'x' });
  there(
    LONGER.map((p) => ({ ...p, x: 9 })),
    [],
  );
  x.there.ai.save(E, 'p-d', { ask: 'more' });
  x.settle();
  assert.deepEqual(JSON.parse(fs.readFileSync(x.file())).flows, [['p-b', 'p-d']]);
  await x.send();
  assert.equal(x.bring().status, 200);
  assert.ok(x.h.desk.rowCards(E).has('p-d'), 'b was closed, so what it went to is');
});

test('what a camera reached in the copy isn’t shown to an agent, also when that camera is gone', async (t) => {
  const x = both(t),
    mine = ['p-a', 'p-b', 'p-c'].map((id) => pane(id, 'ai'));
  x.put(x.h, 'b-one', 'One', layout(mine));
  x.kept.set(E, x.row.id, 'b-one', true);
  x.fetch();
  x.put(
    x.there,
    'b-one',
    'One',
    layout(
      [...mine, pane('p-cam', 'camera')],
      [
        { from: 'p-cam', out: 'video', to: 'p-a', in: 'pictures' },
        { from: 'p-a', out: 'answer', to: 'p-b', in: 'text' },
      ],
    ),
  );
  x.put(x.there, 'b-one', 'One', layout(mine));
  x.there.ai.save(E, 'p-a', { ask: 'x' });
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 200);
  assert.deepEqual([...x.h.desk.filmed.now(E)].sort(), ['p-a', 'p-b']);
});

test('a custom card that saved while a private one was plugged into it is closed', async (t) => {
  const x = both(t),
    ports = { in: [{ name: 'text', type: 'text', label: 'Text' }], out: [] };
  x.h.made.takeIn(E, { name: 'Keeper', code: '<p>keeps</p>', hosts: [], ports });
  const [art] = x.h.made.list(E),
    panes = [pane('p-priv', 'ai'), pane('p-m', 'made', { made: art.id, ports })];
  x.put(x.h, 'b-one', 'One', layout(panes));
  x.h.desk.locks.set(E, ['p-priv'], 'private');
  x.kept.set(E, x.row.id, 'b-one', true);
  x.fetch();
  x.put(x.there, 'b-one', 'One', layout(panes, [{ from: 'p-priv', out: 'answer', to: 'p-m', in: 'text' }]));
  assert.ok(!x.there.made.replace(E, 'p-m', { got: 'the secret' })?.error);
  x.there.db
    .prepare(
      "INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?, 'p-m', 99, ?, ?, 'you', ?, 1, '', 0, '')",
    )
    .run(E, x.now(), x.now(), art.id); // there was a press in it
  x.put(x.there, 'b-one', 'One', layout(panes));
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 200);
  assert.ok(x.h.db.prepare("SELECT state FROM desk_made_cards WHERE card = 'p-m'").get().state.includes('the secret'));
  assert.ok(x.h.desk.rowCards(E).has('p-m'));
});

test('rows of a table that was plugged in and closed again offline are remembered too', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]),
    table = pane('p-r', 'records');
  x.put(x.there, 'b-one', 'One', layout([pane('p-a', 'ai'), table]));
  x.there.records.change(E, 'p-r', { changes: [{ put: 'r-1', vals: { 'f-name': 'a' }, fresh: true }] });
  x.put(
    x.there,
    'b-one',
    'One',
    layout([pane('p-a', 'ai'), table], [{ from: 'p-r', out: 'rows', to: 'p-a', in: 'context' }]),
  );
  x.put(x.there, 'b-one', 'Two', layout([pane('p-a', 'ai')]));
  x.settle();
  await x.send();
  assert.equal(x.bring().status, 200);
  assert.ok(x.h.desk.rowCards(E).has('p-a'));
});

test('such ways can only close, not on a board that isn’t kept there, and not too many come', async (t) => {
  const x = start(t, [pane('p-priv', 'ai'), pane('p-a', 'ai')], (y) => {
    y.put(y.h, 'b-two', 'Other', layout([pane('p-o', 'ai')]));
    y.h.desk.locks.set(E, ['p-priv'], 'private');
  });
  const run = [['p-a', 'x', x.now() - 1000]];
  await x.kept.take(x.row, 'b-one', onlyRuns(run, [['p-priv', 'p-o']]));
  assert.equal(x.bring().status, 200);
  assert.deepEqual([...x.h.desk.rowCards(E)], []);
  const many = Array.from({ length: 5001 }, (_, i) => ['p-a', `p-${i}`]);
  assert.equal((await x.kept.take(x.row, 'b-one', onlyRuns(run, many))).status, 400);
  assert.equal((await x.kept.take(x.row, 'b-one', onlyRuns(run, [['p-a']]))).status, 400);
});

test('nothing of it is there in a Work profile', async (t) => {
  for (const method of ['GET', 'POST', 'DELETE'])
    assert.equal(answersInWork(method, '/desk/api/computers/pc-0123abcd/back/b-one'), false);
  const x = start(t, [pane('p-a', 'ai')]);
  await x.kept.take(x.row, 'b-one', onlyRuns([['p-a', 'there', x.now()]]));
  assert.equal(backFor(x.kept, E).back.length, 1);
  assert.ok(!backFor(x.kept, `space:${'a'.repeat(32)}`).back?.length);
});

test('a private card in conflict: the one beside it is private too', async (t) => {
  const x = start(t, [pane('p-a', 'ai')], (y) => y.h.ai.save(E, 'p-a', { ask: 'first' }));
  x.h.desk.locks.set(E, ['p-a'], 'private');
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.h.db.prepare("UPDATE desk_ai SET ask = 'on Hetu'").run();
  x.settle();
  await x.send();
  await x.h.desk.locks.during(
    () => {},
    async () => assert.equal(x.bring().status, 200),
  );
  const ids = x.board(x.h).layout.panes.map((p) => p.id);
  assert.equal(ids.length, 2);
  assert.deepEqual(new Set(x.h.desk.locks.privates(E)), new Set(ids));
});

test('a file that unpacks to too much, or too deep, isn’t taken, and neither are too many', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  assert.equal((await x.kept.take(x.row, 'b-one', gzipSync(Buffer.alloc(17 << 20, 32)))).status, 413);
  assert.equal((await x.kept.take(x.row, 'b-one', gzipSync('['.repeat(5000) + ']'.repeat(5000)))).status, 400);
  let last;
  for (let i = 0; i < 30; i++) last = await x.kept.take(x.row, 'b-one', gzipSync('{}'));
  assert.equal(last.status, 429);
});

test('a set goes when the board isn’t kept there any more, and after 30 days', async (t) => {
  const x = start(t, [pane('p-a', 'ai')]);
  x.there.ai.save(E, 'p-a', { ask: 'offline' });
  x.settle();
  await x.send();
  assert.equal(x.kept.back.waiting(E).length, 1);
  x.tick(31 * 86400_000);
  assert.deepEqual(x.kept.back.waiting(E), []);
  assert.equal(x.kept.set(E, x.row.id, 'b-one', false).status, 200);
  for (const table of ['desk_back', 'desk_given_copies'])
    assert.equal(x.h.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
});
