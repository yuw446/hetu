import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bootAuth } from '../helpers.js';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { makeRecords } from '../../src/cards/records.js';
import { MAX_ALL, MAX_ROWS, MAX_VALUE, asJson, asTable, bytesOf, logOf, withChanges } from '../../desk/cards/rows.js';
import { nextInLine, passing, ready, refusal, texts } from '../../desk/cords/patch.js';

const DAY = 86_400_000,
  ME = 'fran@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 384, ...more });
function boot(panes = [pane('r', 'records')]) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 23) },
    now = () => clock.at,
    desk = makeDesk({ db, now }),
    records = makeRecords({ db, desk, now });
  const board = (list) =>
    desk.put(ME, 'desk', { name: 'Desk', version: desk.list(ME)[0].version, layout: { v: 14, panes: list } });
  board(panes);
  const send = (changes, since = 0, card = 'r') => records.change(ME, card, { since, changes }),
    cord = (...log) => records.change(ME, 'r', { log });
  const rows = (card = 'r') => JSON.parse(records.textOf(ME, card, 'rows'));
  return { db, clock, desk, board, records, send, cord, rows };
}
const row = (id, name, more = {}) => ({ put: id, vals: { 'f-name': name, ...more }, fresh: true });

test('two pages change the same card, and neither loses what the other did', () => {
  const b = boot(),
    start = b.send([row('a', 'Rice'), { column: { id: 'f-q', name: 'How much', kind: 'text' } }]).rev;
  // Both know the card as it was then. One adds a row and fills in a column, the other adds one and renames the first.
  const one = b.send([row('b', 'Eggs'), { put: 'a', vals: { 'f-q': '2 kg' }, was: { 'f-q': '' } }], start);
  const two = b.send(
    [row('c', 'Tea'), { put: 'a', vals: { 'f-name': 'Brown rice' }, was: { 'f-name': 'Rice' } }],
    start,
  );
  assert.deepEqual([one.no, two.no], [[], []]);
  assert.deepEqual(b.rows(), [
    { id: 'a', Name: 'Brown rice', 'How much': '2 kg' },
    { id: 'b', Name: 'Eggs', 'How much': '' },
    { id: 'c', Name: 'Tea', 'How much': '' },
  ]);
  assert.deepEqual(
    two.rows.map((r) => r.id),
    ['a', 'b', 'c'],
    'the answer brings the other page’s changes',
  );
  assert.equal(two.whole, false);
  assert.deepEqual(
    b.records.read(ME, 'r', one.rev).rows.map((r) => r.id),
    ['a', 'c'],
    'and a page that asks later gets only what’s new',
  );
});
test('the same value changed on both pages: the second is told, not written over', () => {
  const b = boot();
  b.send([row('a', 'Rice')]);
  b.send([{ put: 'a', vals: { 'f-name': 'Brown rice' }, was: { 'f-name': 'Rice' } }]);
  const late = b.send([{ put: 'a', vals: { 'f-name': 'White rice' }, was: { 'f-name': 'Rice' } }]);
  assert.equal(late.no[0].now, 'Brown rice');
  assert.equal(b.rows()[0].Name, 'Brown rice');
  assert.deepEqual(b.send([{ put: 'a', vals: { 'f-name': 'White rice' }, was: { 'f-name': 'Brown rice' } }]).no, []);
  assert.equal(b.rows()[0].Name, 'White rice');
});
test('a change sent twice, since its answer got lost, is made once', () => {
  const b = boot();
  b.send([row('a', 'Rice')]);
  b.send([{ put: 'a', vals: { 'f-name': 'Brown rice' }, was: { 'f-name': 'Rice' } }]);
  assert.deepEqual(b.send([row('a', 'Rice')]).no, []);
  assert.deepEqual(b.rows(), [{ id: 'a', Name: 'Brown rice' }], 'and what came between stays');
  const rev = b.records.read(ME, 'r').rev;
  assert.equal(b.send([{ drop: 'x' }]).rev, rev, 'a change of nothing isn’t one');
});
test('a deleted row can come back, with what it held, and other pages hear of both', () => {
  const b = boot(),
    at = b.send([row('a', 'Rice'), row('b', 'Eggs')]).rev,
    gone = b.send([{ drop: 'a' }], at);
  assert.deepEqual([gone.gone, gone.rows], [['a'], []]);
  assert.match(b.send([{ put: 'a', vals: { 'f-name': 'x' } }]).no[0].error, /deleted/);
  assert.deepEqual(
    b.send([{ back: 'a' }], gone.rev).rows.map((r) => r.vals['f-name']),
    ['Rice'],
  );
  assert.deepEqual(
    b.rows().map((r) => r.Name),
    ['Rice', 'Eggs'],
    'in its old place',
  );
});
test('newest first is kept with the rows, other pages hear of it, and what goes out keeps its order', () => {
  const b = boot();
  b.send([{ newest: true }]);
  assert.equal(b.records.read(ME, 'r').newest, true, 'also before there are rows');
  const at = b.send([row('a', 'Rice'), row('b', 'Eggs')]).rev;
  assert.deepEqual(
    b.rows().map((r) => r.id),
    ['a', 'b'],
  );
  assert.equal(b.send([{ newest: true }]).rev, at, 'the same again isn’t a change');
  const next = b.send([{ newest: false }], at);
  assert.ok(next.rev > at);
  assert.equal(next.newest, false);
  assert.equal(b.records.read(ME, 'r', at).newest, false);
  assert.equal(withChanges({ columns: [], rows: new Map(), newest: false }, [{ newest: true }]).newest, true);
});
test('columns: added, renamed, deleted and brought back, and the first one stays', () => {
  const b = boot();
  b.send([
    row('a', 'Rice'),
    { column: { id: 'f-d', name: 'Done', kind: 'tick' } },
    { put: 'a', vals: { 'f-d': true } },
  ]);
  assert.deepEqual(b.rows(), [{ id: 'a', Name: 'Rice', Done: true }]);
  assert.equal(b.records.textOf(ME, 'r', 'table'), '| Name | Done |\n| --- | --- |\n| Rice | ✓ |');
  b.send([{ column: { id: 'f-d', name: 'Bought' } }]);
  assert.deepEqual(b.rows(), [{ id: 'a', Name: 'Rice', Bought: true }]);
  b.send([{ column: { id: 'f-d', gone: true } }]);
  assert.deepEqual(b.rows(), [{ id: 'a', Name: 'Rice' }]);
  b.send([{ column: { id: 'f-d', name: 'Bought', kind: 'tick' } }]);
  assert.deepEqual(b.rows(), [{ id: 'a', Name: 'Rice', Bought: true }]);
  const no = (c) => b.send([{ column: c }]).no[0].error;
  assert.match(no({ id: 'f-name', gone: true }), /first column/);
  assert.match(no({ id: 'f-x', name: 'bought' }), /already/);
  assert.match(no({ id: 'f-x', name: 'ID' }), /name/);
  assert.match(no({ id: 'constructor', name: 'x' }), /isn’t a change/);
});
test('changes from a cord are each made once, however often they arrive', () => {
  const b = boot(),
    log = [
      { n: '1', put: { id: 'rice', Name: 'Rice', Done: false } },
      { n: '2', put: { Name: 'Eggs' } },
      { n: '3', put: { id: 'rice', done: true } },
    ];
  b.cord(...log);
  b.cord(...log, { n: '4', put: { id: 'tea', Name: 'Tea' } });
  assert.deepEqual(
    b.rows().map((r) => [r.Name, r.Done]),
    [
      ['Rice', true],
      ['Eggs', false],
      ['Tea', false],
    ],
  );
  const done = b.records.read(ME, 'r').columns.find((c) => c.name === 'Done');
  assert.equal(done.kind, 'tick', 'a name that’s new made a column');
  b.send([{ put: 'rice', vals: { [done.id]: false } }, { drop: 'tea' }]);
  b.cord(...log, { n: '4', put: { id: 'tea', Name: 'Tea' } });
  assert.deepEqual(
    b.rows().map((r) => [r.Name, r.Done]),
    [
      ['Rice', false],
      ['Eggs', false],
    ],
    'an old log doesn’t undo what was done since',
  );
  b.cord({ n: '5', drop: 'rice' });
  assert.deepEqual(
    b.rows().map((r) => r.Name),
    ['Eggs'],
  );
});
test('text that isn’t a list of changes says so', () => {
  assert.match(logOf('Buy rice').problem, /isn’t a list/);
  assert.match(logOf('{"log":[{"put":{"Name":"x"}}]}').problem, /no “n”/);
  assert.match(logOf('{"log":[{"n":"1"}]}').problem, /no row/);
  assert.match(logOf('{"log":[{"n":"1","put":{"id":"No!"}}]}').problem, /no row/);
  assert.deepEqual(logOf('{"log":[{"n":"1","drop":"a","x":1}]}').log, [{ n: '1', drop: 'a' }]);
});
test('a card has room for so much, and all of it fits a cord', () => {
  const b = boot();
  assert.match(b.send([row('a', 'x'.repeat(MAX_VALUE + 1))]).no[0].error, /one line/);
  for (let i = 0; i < 5; i++)
    assert.equal(b.send(Array.from({ length: 200 }, (_, j) => row(`r-${i}-${j}`, `Row ${j}`))).no.length, 0);
  assert.equal(b.rows().length, MAX_ROWS);
  assert.match(b.send([row('more', 'x')]).no[0].error, /1,000 rows/);
  const c = boot();
  let said;
  for (let i = 0; !said && i < 200; i++)
    said = c.send([
      row(`a-${i}`, 'x'.repeat(MAX_VALUE)),
      { column: { id: 'f-q', name: 'A longer name for a column', kind: 'text' } },
    ]).no[0];
  assert.match(said.error, /full/);
  assert.ok(c.records.textOf(ME, 'r', 'rows').length <= MAX_ALL && c.rows().length > 80);
  assert.deepEqual(c.send([{ put: 'a-0', vals: { 'f-name': 'short' } }]).no, [], 'a full card can get emptier');
});
test('a closed card’s rows can come back in a new one, for a month', () => {
  const b = boot();
  b.send([row('a', 'Rice'), row('b', 'Eggs')]);
  assert.equal(b.records.take(ME, 'new', 'r').status, 409, 'not while it’s on a board');
  b.board([pane('new', 'records')]);
  assert.deepEqual(b.records.closed(ME).closed, [], 'it can come back itself, from the closed cards');
  assert.equal(b.records.take(ME, 'new', 'r').status, 409, 'so its rows aren’t taken from it');
  assert.equal(b.rows('r').length, 2);
  b.desk.closed.forget(ME, 'desk', ['r']);
  const [one, ...others] = b.records.closed(ME).closed;
  assert.deepEqual([one.card, one.rows, one.first, one.kind, others.length], ['r', 2, 'Rice, Eggs', '', 0]);
  assert.deepEqual(b.records.closed('friend@example.com').closed, []);
  assert.equal(b.records.take('friend@example.com', 'new', 'r').status, 404);
  assert.equal(b.records.take(ME, 'new', 'r').rows.length, 2);
  assert.deepEqual(
    b.rows('new').map((r) => r.Name),
    ['Rice', 'Eggs'],
  );
  assert.deepEqual(b.rows('r'), []);
  b.clock.at += 40 * DAY;
  b.records.stamps(ME);
  b.board([]);
  b.clock.at += DAY;
  b.records.stamps(ME);
  b.clock.at += 29 * DAY;
  b.records.stamps(ME);
  assert.equal(b.rows('new').length, 2, 'a month from when it was closed, not from its last change');
  b.clock.at += 2 * DAY;
  b.records.stamps(ME);
  assert.equal(b.rows('new').length, 2, 'longer while it’s among the board’s closed cards');
  b.desk.closed.forget(ME, 'desk', ['new']);
  b.clock.at += DAY;
  b.records.stamps(ME);
  assert.equal(b.rows('new').length, 0);
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_record_rows').get().n, 0);
});
test('a sensitive table that’s gone tells no words, and its rows come back only after the check, marked as they were', async () => {
  for (const [kind, alive] of [
    ['private', false],
    ['locked', true],
  ]) {
    const b = boot(),
      asked = [],
      sure = (fn) => b.desk.locks.during((board) => void asked.push(board), fn);
    b.send([row('a', 'Hush')]);
    b.desk.locks.set(ME, ['r'], kind);
    b.desk.locks.setLive(ME, ['r'], alive);
    await sure(() => b.board([pane('new', 'records')]));
    b.desk.closed.forget(ME, 'desk', ['r']);
    const [one] = b.records.closed(ME).closed;
    assert.deepEqual([one.rows, one.first, one.kind], [1, '', kind]);
    assert.equal(b.records.take(ME, 'new', 'r').status, 423);
    assert.deepEqual([b.rows('r').length, b.rows('new').length], [1, 0]);
    asked.length = 0;
    assert.equal((await sure(() => b.records.take(ME, 'new', 'r'))).status, 200);
    assert.deepEqual(asked, ['desk']);
    assert.equal(b.rows('new').length, 1);
    assert.equal(b.desk.locks.kinds(ME).get('new'), kind);
    assert.equal(b.desk.locks.marked(ME).has('new'), alive);
  }
});
test('a table that a private card filled tells no words once it’s gone, and the card that takes its rows is as closed as it was', async () => {
  const b = boot(),
    ports = { in: [], out: [{ name: 'out', type: 'text', label: 'Out' }] },
    from = pane('p', 'made', { made: 'a1234567890ab', ports }),
    put = (panes, cables) =>
      b.desk.put(ME, 'desk', {
        name: 'Desk',
        version: b.desk.list(ME)[0].version,
        layout: { v: 14, panes, cables },
      });
  assert.equal(put([from, pane('r', 'records')], [{ from: 'p', out: 'out', to: 'r', in: 'changes' }]).status, 200);
  assert.equal(b.desk.list(ME)[0].layout.cables.length, 1);
  b.desk.locks.set(ME, ['p'], 'private');
  assert.ok(b.desk.spread.now(ME).cards.has('r'));
  b.cord({ n: '1', put: { Name: 'Hush' } });
  assert.equal(b.rows('r').length, 1);
  await b.desk.locks.during(
    () => {},
    () => put([from, pane('new', 'records'), pane('after', 'records')], []),
  );
  b.desk.closed.forget(ME, 'desk', ['r']);
  const [one] = b.records.closed(ME).closed;
  assert.deepEqual([one.rows, one.first, one.kind], [1, '', 'fed']);
  assert.ok(!b.desk.spread.now(ME).cards.has('new'));
  assert.equal(b.records.take(ME, 'new', 'r').status, 200);
  assert.ok(b.desk.spread.now(ME).cards.has('new'));
  assert.ok(!b.desk.spread.now(ME).cards.has('after'), 'and no other card');
});
test('what was deleted is forgotten after a month, and a page that never heard of it starts over', () => {
  const b = boot(),
    at = b.send([
      row('a', 'Rice'),
      row('b', 'Eggs'),
      { column: { id: 'f-q', name: 'Secret', kind: 'text' } },
      { put: 'b', vals: { 'f-q': 'hush' } },
    ]).rev;
  b.send([{ drop: 'a' }, { column: { id: 'f-q', gone: true } }]);
  b.clock.at += 31 * DAY;
  b.records.stamps(ME);
  assert.doesNotMatch(JSON.stringify(b.db.prepare('SELECT * FROM desk_record_rows').all()), /Rice|hush/);
  const r = b.records.read(ME, 'r', at);
  assert.equal(r.whole, true);
  assert.deepEqual(
    r.rows.map((x) => x.id),
    ['b'],
  );
});
test('a page shows its changes before the server has them', () => {
  const had = {
    columns: [{ id: 'f-name', name: 'Name', kind: 'text' }],
    rows: new Map([['a', { id: 'a', n: 1, vals: { 'f-name': 'Rice' } }]]),
  };
  const now = withChanges(had, [
    row('b', 'Eggs'),
    { drop: 'a' },
    { column: { id: 'f-d', name: 'Done', kind: 'tick' } },
  ]);
  assert.equal(asJson(now.columns, [...now.rows.values()]), '[{"id":"b","Name":"Eggs","Done":false}]');
  assert.equal(had.rows.size, 1);
  assert.equal(asTable(now.columns, [{ id: 'x', vals: { 'f-name': 'a|b' } }]).split('\n')[2], '| a\\|b |  |');
});
test('a cord may lead back into a Records card, and nowhere else', () => {
  const ports = {
      in: [{ name: 'rows', type: 'text', label: 'Rows' }],
      out: [{ name: 'out', type: 'text', label: 'Out' }],
    },
    made = (id) => pane(id, 'made', { made: 'abcdef', ports });
  const cord = (from, out, to, inn) => ({ from, out, to, in: inn }),
    layout = {
      panes: [pane('r', 'records'), made('list'), made('other'), pane('ai', 'ai')],
      cables: [cord('r', 'rows', 'list', 'rows')],
    };
  assert.equal(refusal(layout, cord('list', 'out', 'r', 'changes')), '');
  assert.match(refusal(layout, cord('r', 'table', 'r', 'changes')), /loop/);
  layout.cables.push(cord('list', 'out', 'r', 'changes'), cord('list', 'out', 'other', 'rows'));
  assert.match(refusal(layout, cord('other', 'out', 'list', 'rows')), /loop/);
  assert.equal(passing(layout).length, 2);
  assert.equal(texts(layout, (p) => p.id)('r', 'changes')[0].text, 'list');
  // Two Semantic cards round a Records card don't wait for each other, and a Records card sets nothing off.
  const round = {
    panes: [pane('r', 'records'), pane('ai', 'ai'), pane('b', 'ai')],
    cables: [
      cord('r', 'table', 'ai', 'text'),
      cord('r', 'table', 'b', 'text'),
      cord('ai', 'text', 'r', 'changes'),
      cord('b', 'text', 'r', 'changes'),
    ],
  };
  assert.deepEqual(ready(round, new Set(['ai', 'b']), new Set()), ['ai', 'b']);
  assert.deepEqual(nextInLine(round, 'ai'), []);
  assert.equal(
    migrate({ v: 14, panes: [pane('r', 'records', { title: 'Shopping', rows: [1] })] }).panes[0].title,
    'Shopping',
  );
  assert.equal(
    migrate({ v: 14, panes: [pane('r', 'records', { rows: [1] })] }).panes[0].rows,
    undefined,
    'the rows aren’t in the board',
  );
});
test('over the web: only your own, and changes only from the desk', async (t) => {
  const a = await bootAuth(t, { records: true }),
    here = { origin: a.base };
  assert.equal((await a.call('/desk/api/records/r')).status, 401);
  await a.call('/login?rd=/');
  const r = await (
    await a.call('/desk/api/records/r', {
      method: 'POST',
      headers: here,
      body: { since: 0, changes: [row('a', 'Rice')] },
    })
  ).json();
  assert.deepEqual([r.rev, r.rows.length], [1, 1]);
  assert.equal((await a.call('/desk/api/records/r', { method: 'POST', body: { changes: [] } })).status, 403);
  assert.equal(
    (await a.call('/desk/api/records/r', { method: 'POST', headers: here, body: { changes: {} } })).status,
    400,
  );
  assert.deepEqual((await (await a.call('/desk/api/changes')).json()).records, { r: 1 });
  assert.deepEqual((await (await a.call('/desk/api/records/r?since=1')).json()).rows, []);
  assert.equal((await (await a.call('/desk/api/records')).json()).closed[0].rows, 1);
});
test('an id that isn’t text is refused, or read as text, and never breaks the request', () => {
  const b = boot();
  for (const c of [
    null,
    {},
    { put: ['a'], vals: {}, fresh: true },
    { drop: 5 },
    { column: { id: ['f-x'], name: 'x' } },
  ])
    assert.match(b.send([c]).no[0].error, /isn’t a change/);
  assert.match(b.cord({ n: '1', put: { id: ['rice'], Name: 'Rice' } }).error, /no row/);
  assert.deepEqual(b.cord({ n: '2', put: { id: 7, Name: 'Rice' } }).no, []);
  assert.deepEqual(b.rows(), [{ id: '7', Name: 'Rice' }], 'a card may number its rows');
  b.cord({ n: '3', drop: 7 });
  assert.deepEqual(b.rows(), []);
});
test('what a change takes of a request is counted in bytes', () => {
  assert.equal(bytesOf('河') - bytesOf('a'), 2);
});
test('a table on a closed board keeps its rows however long it’s closed', () => {
  const b = boot();
  b.send([row('a', 'Rice'), row('b', 'Eggs')]);
  b.desk.put(ME, 'b-2', { name: 'Other', position: 2, layout: { v: 14, panes: [] } });
  assert.equal(b.desk.close(ME, 'desk').status, 200);
  for (let i = 0; i < 3; i++) {
    b.clock.at += 35 * DAY;
    b.records.tidyAll();
    b.records.stamps(ME);
  }
  assert.deepEqual(b.records.closed(ME).closed, [], 'its rows aren’t offered to another table');
  assert.equal(b.records.take(ME, 'r2', 'r').status !== 200, true);
  assert.equal(b.desk.openAgain(ME, 'desk').status, 200);
  b.records.stamps(ME);
  assert.deepEqual(
    b.rows().map((r) => r.Name),
    ['Rice', 'Eggs'],
  );
  b.desk.close(ME, 'desk');
  assert.equal(b.desk.forget(ME, 'desk'), null);
  for (let i = 0; i < 2; i++) {
    b.clock.at += 35 * DAY;
    b.records.tidyAll();
  }
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_record_rows').get().n, 0, 'deleted for good, they go');
});
