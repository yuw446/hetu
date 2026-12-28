// How busy a paired computer is: its line, the past ones, and what the desk makes of the wait (workload.js, desk/agents/work.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeWorkload } from '../../src/system/workload.js';
import { makeClients } from '../../src/system/clients.js';
import { behind, clock, placeIn, roughly, waitOf } from '../../desk/agents/work.js';

const PC = 'pc-1',
  E = 'fran@example.com',
  S = 1000;
const job = (id, more = {}) => ({ id, card: `p-${id}`, engine: 'model', model: 'gemma', name: 'gemma4', ...more });
function begin(db = new DatabaseSync(':memory:')) {
  const at = { t: 1e12 };
  return { at, db, w: makeWorkload({ db, now: () => at.t }) };
}

test('the first in line is worked on, and the next begins when it ends', () => {
  const { at, w } = begin();
  w.add(PC, job('a'));
  at.t += 2 * S;
  w.add(PC, job('b'));
  w.add(PC, job('c'));
  assert.deepEqual(
    w.of(PC).line.map((x) => [x.id, x.began !== null]),
    [
      ['a', true],
      ['b', false],
      ['c', false],
    ],
  );
  at.t += 8 * S;
  w.end(PC, 'c', 'stopped');
  assert.equal(w.of(PC).line[1].began, null, 'one taken out from behind starts nothing');
  w.end(PC, 'a', 'done');
  const { line, recent, day } = w.of(PC);
  assert.equal(line[0].began, at.t);
  assert.equal(line.length, 1);
  assert.deepEqual(
    recent.map((x) => [x.card, x.went, x.began === null]),
    [
      ['p-a', 'done', false],
      ['p-c', 'stopped', true],
    ],
  );
  assert.deepEqual([day.done, day.failed, day.worked], [1, 0, 10 * S]);
});
test('how long one usually takes is said only when enough are known, and is still known after a restart', () => {
  const { at, w, db } = begin(),
    go = (id, s, went = 'done') => {
      w.add(PC, job(id));
      at.t += s * S;
      w.end(PC, id, went);
    };
  go('a', 40);
  go('b', 1, 'failed');
  go('c', 30);
  w.add(PC, job('d'));
  assert.equal(w.of(PC).line[0].usual, null, 'two that worked are too few');
  at.t += 35 * S;
  w.end(PC, 'd', 'done');
  const again = begin(db);
  again.w.add(PC, job('e'));
  again.w.add(PC, job('f', { model: 'other' }));
  assert.deepEqual(
    again.w.of(PC).line.map((x) => x.usual),
    [35 * S, null],
  );
  assert.deepEqual(again.w.of(PC).recent, []);
  assert.ok(
    !JSON.stringify(db.prepare('SELECT * FROM desk_computer_pace').all()).includes('p-a'),
    'only how long, not for which card',
  );
  again.w.forget(PC);
  assert.deepEqual(db.prepare('SELECT * FROM desk_computer_pace').all(), []);
});
test('those of over a day ago are gone', () => {
  const { at, w } = begin();
  w.add(PC, job('a'));
  w.end(PC, 'a', 'done');
  at.t += 25 * 3600 * S;
  const x = w.of(PC);
  assert.deepEqual([x.recent, x.day.done, x.day.from], [[], 0, undefined]);
});

test('a wait is never made up', () => {
  const now = 1e6,
    a = { card: 'a', began: now - 10 * S, usual: 40 * S },
    b = { card: 'b', began: null, usual: 60 * S },
    c = { card: 'c', began: null, usual: null };
  assert.equal(waitOf([a, b, c], 1, now), 30 * S);
  assert.equal(waitOf([a, b, c], 2, now), 90 * S);
  assert.equal(waitOf([a, c, b], 2, now), null, 'one ahead isn’t known');
  assert.equal(waitOf([{ ...a, began: now - 50 * S }, b], 1, now), null, 'the first already takes longer than usual');
  const at = (card, line = [a, b, c]) => placeIn([{ line: [] }, { line }], card, now);
  assert.deepEqual(
    [at('a'), at('b'), at('c'), at('z')],
    ['', 'Next in line, about 30 s', '2 ahead of it, about 2 min', ''],
  );
  assert.equal(
    at(
      'b',
      [c, b].map((x, i) => (i ? x : { ...x, began: now })),
    ),
    'Next in line',
  );
  assert.equal(behind({ line: [a, b], pending: ['x'] }), 2);
  assert.equal(behind({}), 0);
});
test('times as they’re written', () => {
  assert.deepEqual([0, 59_900, 60_000, 3_725_000].map(clock), ['0 s', '59 s', '1:00', '1:02:05']);
  assert.deepEqual([1, 34_000, 50_000, 100_000, 56 * 60_000, 7_300_000].map(roughly), [
    '10 s',
    '30 s',
    '1 min',
    '2 min',
    '1 hour',
    '2 hours',
  ]);
});

/** A paired computer with a line, by hand. */
function computer(c, name) {
  const { token } = c.pair({ code: c.code(E).code, name, abilities: ['model'] }),
    row = c.from(`Bearer ${token}`),
    sent = [];
  c.open(
    row,
    {
      writeHead() {},
      on() {},
      end() {},
      write: (s) => {
        const m = /^data: (.*)/.exec(s);
        if (m) sent.push(JSON.parse(m[1]));
      },
    },
    'run',
  );
  c.offer(row, { offers: [{ engine: 'model', id: 'gemma', name: 'gemma4', on: true }] });
  return { row, sent, ids: () => sent.filter((x) => x.type === 'job').map((x) => x.job) };
}
test('someone takes their own out of the line, and nobody else can', async () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    mac = computer(c, 'Mac'),
    ask = (card) => {
      const p = c.ask(E, `${mac.row.id}/gemma`, { messages: [] }, { card });
      p.catch(() => {});
      return p;
    };
  const one = ask('p-1'),
    two = ask('p-2'),
    [a, b] = mac.ids();
  assert.deepEqual(
    c.present(E)[0].line.map((x) => [x.card, x.name]),
    [
      ['p-1', 'gemma4'],
      ['p-2', 'gemma4'],
    ],
  );
  assert.equal(c.cancel('friend@example.com', b).status, 404);
  assert.equal(c.cancel(E, 'nothing').status, 404);
  assert.equal(c.cancel(E, b).status, 200);
  await assert.rejects(two, (e) => e.offline === true && e.message === 'Taken out of the line on Mac.');
  assert.deepEqual(mac.sent.at(-1), { type: 'stop', job: b });
  assert.equal(c.cancel(E, b).status, 404);
  assert.equal(c.cancel(E, a).status, 200);
  await assert.rejects(one, (e) => e.offline === false);
  assert.deepEqual(
    c.present(E)[0].recent.map((x) => x.went),
    ['stopped', 'stopped'],
  );
  const text = JSON.stringify(c.present(E));
  assert.ok(!text.includes('messages'));
});
test('a card that hasn’t been sent is told of at the computers it may go to', () => {
  let t = 1e12;
  const c = makeClients({ db: new DatabaseSync(':memory:'), now: () => t++ }),
    mac = computer(c, 'Mac'),
    mini = computer(c, 'Mini'),
    x = (card, model, engine = 'model') => ({ card, model, engine });
  const at = c.present(E, [x('p-1', `${mac.row.id}/gemma`), x('p-2', 'any/gemma'), x('p-3', 'any/gemma', 'picture')]);
  assert.deepEqual(
    at.map((k) => k.pending),
    [['p-1', 'p-2'], ['p-2']],
  );
  assert.equal(mini.sent.length, 1);
});
test('what a computer says of a job is kept once, and only of one in its line', () => {
  const { w } = begin();
  w.add(PC, job('a'));
  assert.deepEqual([w.note(PC, 'a', 'got'), w.note(PC, 'a', 'got'), w.note(PC, 'x', 'got')], [true, false, false]);
  assert.equal(w.note(PC, 'a', 'begun'), true);
  const [a] = w.of(PC).line;
  assert.deepEqual([a.got, a.begun], [true, true]);
  w.end(PC, 'a', 'done');
  assert.equal(w.note(PC, 'a', 'got'), false);
});
