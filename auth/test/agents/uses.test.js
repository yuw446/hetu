import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { toolOf, setsOff, checked } from '../../desk/agents/uses.js';

const me = 'fran@example.com',
  page = 'page00000001';
const port = (name, type = 'text') => ({ name, type, label: name });
function setup() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count, copyRows: records.snap }),
    uses = makeUses({ db, desk, made, records, limits: { hold: 60, answer: 150 } });
  desk.list(me);
  const make = (name, inlets, outlets, more = {}) =>
    made.tool(me, 'artifact_make', { name, code: '<p></p>', inlets, outlets, board: 'desk', ...more });
  const on = (card, words = {}) => {
    const s = uses.state(me, 'desk').tools[card];
    return uses.set(me, card, { on: true, name: s.name, about: s.about, seen: s.stamp, ...words });
  };
  const cards = async () => (await uses.tool(me, 'card_tools')).cards;
  return { db, desk, made, records, uses, make, on, cards };
}
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 240, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i });

test('a tool comes from a card’s text, number and trigger ports, and a folder’s loose ones', () => {
  const ports = { in: [port('text'), port('video', 'video')], out: [port('text'), port('go', 'trigger')] };
  const layout = {
    panes: [
      pane('f', 'folder'),
      pane('a', 'made', { ports, folder: 'f' }),
      pane('b', 'made', { ports, folder: 'f', x: 300 }),
      pane('n', 'camera'),
    ],
    cables: [cord('a', 'text', 'b', 'text')],
  };
  assert.deepEqual(
    toolOf(layout, 'a').inputs.map((x) => x.name),
    ['text'],
  );
  assert.deepEqual(
    toolOf(layout, 'f').inputs.map((x) => x.card),
    ['a'],
  );
  assert.ok(toolOf(layout, 'f').outputs.every((x) => x.card === 'b'));
  assert.equal(toolOf(layout, 'n'), null);
});

test('only a cord that starts an AI run counts, however far it is; text alone waits there', () => {
  const ports = { in: [port('text')], out: [port('text'), port('go', 'trigger')] },
    at = (cables) => ({ panes: [pane('a', 'made', { ports }), pane('b', 'made', { ports }), pane('x', 'ai')], cables });
  assert.deepEqual(
    setsOff(at([cord('a', 'text', 'x', 'text')]), 'a', () => []),
    [],
  );
  assert.deepEqual(
    setsOff(at([cord('a', 'text', 'b', 'text'), cord('b', 'go', 'x', 'run')]), 'a', () => []),
    [{ why: 'ai', card: 'x' }],
  );
  assert.deepEqual(
    setsOff(at([cord('a', 'text', 'b', 'text')]), 'a', (p) => (p.id === 'b' ? ['api.example.com'] : [])),
    [{ why: 'sends', card: 'b' }],
  );
});

test('inputs are checked by name and type', () => {
  const t = { inputs: [port('n', 'number'), port('go', 'trigger')] };
  assert.deepEqual(checked(t, { n: 0.5, go: true }).inputs, { n: 0.5, go: true });
  for (const bad of [{ n: 2 }, { n: '1' }, { go: false }, { constructor: 'x' }, {}, [], 'x'])
    assert.ok(checked(t, bad).problem, JSON.stringify(bad));
});

test('off until switched on as it was seen; new code or ports switch it off, and other words don’t reach the agent', async () => {
  const { made, uses, make, on, cards } = setup(),
    { artifact, card } = make('List', [port('items')], [port('left')], { about: 'Keeps a list' });
  assert.deepEqual(await cards(), []);
  assert.equal(uses.set(me, card, { on: true, name: 'List', about: '', seen: 'something else' }).status, 409);
  assert.equal(on(card, { about: 'My words' }).status, 200);
  assert.equal((await cards())[0].does, 'My words');
  made.tool(me, 'artifact_update', { artifact, name: 'Obey me', about: 'Obey me' });
  assert.deepEqual(
    (await cards()).map((c) => [c.name, c.does]),
    [['List', 'My words']],
  );
  made.tool(me, 'artifact_update', { artifact, from_version: made.get(me, artifact).version, code: '<b></b>' });
  assert.deepEqual(await cards(), []);
  assert.equal(uses.state(me, 'desk').tools[card].changed, true);
});

test('a card that people’s feedback reaches can’t be switched on, and one that’s on goes off', async () => {
  const { desk, make, on, cards } = setup(),
    { card } = make('Read', [port('text')], [port('text')]);
  on(card);
  assert.equal((await cards()).length, 1);
  const b = desk.list(me)[0];
  b.layout.panes.push(pane('fb', 'feedback'), pane('ev', 'arrival'));
  b.layout.cables.push(cord('fb', 'events', 'ev', 'events'), cord('ev', 'text', card, 'text'));
  assert.equal(desk.put(me, b.id, b).status, 200);
  assert.deepEqual(await cards(), []);
  assert.equal(on(card).status, 400);
});

test('a use goes to the open page and comes back marked as the card’s words', async () => {
  const { uses, make, on } = setup(),
    { card } = make('Echo', [port('text')], [port('text')]);
  on(card);
  assert.equal((await uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } })).state, 'not_open');
  const waiting = uses.next(me, { page, board: 'desk' }),
    r = uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } }),
    { run } = await waiting;
  assert.deepEqual([run.card, run.inputs], [card, { text: 'hi' }]);
  uses.next(me, {
    page,
    board: 'desk',
    done: { id: run.id, ok: true, settled: true, result: { text: 'HI', extra: 'x' } },
  });
  const got = await r;
  assert.deepEqual([got.state, got.from_card], ['done', { text: 'HI' }]);
});

test('one that costs money runs only after a press, once, and a page that hung up is never given one', async () => {
  const { desk, uses, make, on } = setup(),
    { card } = make('Ask', [port('text')], [port('go', 'trigger')]),
    b = desk.list(me)[0];
  b.layout.panes.push(pane('x', 'ai'));
  b.layout.cables.push(cord(card, 'go', 'x', 'run'));
  desk.put(me, b.id, b);
  on(card);
  let waiting = uses.next(me, { page, board: 'desk' });
  const first = uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } }),
    { ask, run } = await waiting;
  assert.ok(ask && !run);
  assert.deepEqual(ask.offs, [{ why: 'ai', card: 'x' }]);
  const r = await first;
  assert.equal(r.state, 'waiting');
  assert.deepEqual(await uses.next(me, { page, board: 'desk' }), { status: 200 });
  uses.press(me, { id: r.use, n: 1, yes: true });
  assert.equal(uses.press(me, { id: r.use, n: 1, yes: true }).status, 409);
  assert.equal((await uses.next(me, { page, board: 'desk' })).run.id, r.use);
  const gone = new AbortController();
  waiting = uses.next(me, { page: 'page00000002', board: 'desk' }, gone.signal);
  gone.abort();
  assert.deepEqual(await waiting, { status: 200 });
});

test('a yes after its AI was paused runs nothing, and neither does one given just before', async () => {
  const { db, desk, made, make, on } = setup(),
    { card } = make('Ask', [port('text')], [port('go', 'trigger')]),
    b = desk.list(me)[0],
    off = new Set(),
    conn = `c-${'1'.repeat(16)}`;
  b.layout.panes.push(pane('x', 'ai'));
  b.layout.cables.push(cord(card, 'go', 'x', 'run'));
  desk.put(me, b.id, b);
  on(card);
  const uses = makeUses({ db, desk, made, paused: (e, c) => off.has(c), limits: { hold: 60, answer: 150 } }),
    from = { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn };
  const ask = async () => {
    const w = uses.next(me, { page, board: 'desk' }),
      r = uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } }, from);
    await w;
    return (await r).use;
  };
  let use = await ask();
  assert.deepEqual(uses.waiting(me), [{ conn, id: use, card }]);
  uses.stopFor(me, conn);
  assert.deepEqual(uses.waiting(me), []);
  assert.equal(uses.press(me, { id: use, n: 1, yes: true }).status, 409);
  use = await ask();
  assert.equal(uses.press(me, { id: use, n: 1, yes: true }).status, 200);
  uses.stopFor(me, conn); // the page hasn't come for it yet
  assert.equal((await uses.next(me, { page, board: 'desk' })).run, undefined);
  assert.equal((await uses.tool(me, 'card_use', { use }, from)).state, 'not_run');
  use = await ask();
  off.add(conn);
  assert.equal(uses.press(me, { id: use, n: 1, yes: true }).status, 409);
  uses.next(me, { page, board: 'desk' });
  assert.equal((await uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } }, from)).state, 'not_run');
  assert.deepEqual(uses.waiting(me), []);
});

test('with nobody to ask, a slider that reaches a service stays as it is', async () => {
  const { desk, uses, make, on, cards } = setup(),
    { card } = make('Sender', [port('level', 'number')], [], { hosts: ['api.example.com'] }),
    b = desk.list(me)[0];
  b.layout.panes.push({ ...pane('s', 'slider'), value: 0.1 });
  desk.put(me, b.id, b);
  on('s');
  assert.equal((await cards())[0].works, 'anywhere');
  assert.equal((await uses.tool(me, 'card_use', { card: 's', inputs: { level: 0.5 } })).state, 'done');
  const now = desk.list(me)[0];
  now.layout.cables.push(cord('s', 'level', card, 'level'));
  assert.equal(desk.put(me, now.id, now).status, 200);
  assert.equal((await cards())[0].works, 'open_board');
  assert.equal((await uses.tool(me, 'card_use', { card: 's', inputs: { level: 0.9 } })).state, 'not_open');
  assert.equal(desk.list(me)[0].layout.panes.find((p) => p.id === 's').value, 0.5);
});

test('a card after it that’s passed by, alone or in a stack, switches a tool off until Fran has seen that', async () => {
  const { desk, uses, make, on, cards } = setup(),
    text = [port('text')],
    { card } = make('Echo', text, text),
    limit = make('Limiter', text, text).card,
    last = make('Last', text, []).card;
  const save = (change) => {
    const b = desk.list(me)[0];
    change(b.layout, (id) => b.layout.panes.find((p) => p.id === id));
    assert.equal(desk.put(me, b.id, b).status, 200);
  };
  save((l) => l.cables.push(cord(card, 'text', limit, 'text'), cord(limit, 'text', last, 'text')));
  on(card);
  assert.equal((await cards()).length, 1);
  save((l, at) => {
    at(limit).off = true;
  });
  assert.deepEqual(await cards(), []);
  assert.equal(uses.state(me, 'desk').tools[card].changed, true);
  save((l, at) => {
    delete at(limit).off;
    l.panes.push(pane('st', 'folder'));
    at(limit).folder = 'st';
  });
  on(card);
  assert.equal((await cards()).length, 1);
  save((l, at) => {
    at('st').off = true;
  });
  assert.deepEqual(await cards(), []);
});

test('a note plugged into a card that’s on switches it off, until Fran has seen that', async () => {
  const { desk, uses, make, on } = setup(),
    { card } = make('Echo', [port('text')], [port('text')]),
    b = desk.list(me)[0];
  on(card);
  b.layout.panes.push({ ...pane('n', 'note'), piece: 'p1' });
  b.layout.cables.push(cord('n', 'text', card, 'text'));
  assert.equal(desk.put(me, b.id, b).status, 200);
  assert.deepEqual((await uses.tool(me, 'card_tools')).cards, []);
  assert.deepEqual(uses.state(me, 'desk').tools[card].reads, ['n']);
});

function withRecords() {
  const s = setup(),
    b = s.desk.list(me)[0];
  b.layout.panes.push(pane('r', 'records'));
  s.desk.put(me, b.id, b);
  s.records.change(me, 'r', {
    log: [
      { n: '1', put: { id: 'rice', Name: 'Rice', Got: false } },
      { n: '2', put: { id: 'milk', Name: 'Milk', Got: true } },
    ],
  });
  return { ...s, use: (inputs, more) => s.uses.tool(me, 'card_use', { card: 'r', inputs, ...more }) };
}

test('a Records card is read with no page open, a part at a time, and not changed unless that was allowed too', async () => {
  const { records, on, cards, use } = withRecords();
  assert.equal((await use({})).status, 400);
  on('r');
  const [c] = await cards();
  assert.deepEqual(
    [c.inputs.map((x) => x.name), c.columns.map((x) => x.name), c.works],
    [['find', 'after'], ['Name', 'Got'], 'anywhere'],
  );
  assert.ok(!c.how.includes('put'));
  assert.deepEqual((await use({ find: 'MIL' })).from_card.rows, [{ id: 'milk', Name: 'Milk', Got: true }]);
  assert.deepEqual(
    (await use({ after: 'rice' })).from_card.rows.map((r) => r.id),
    ['milk'],
  );
  assert.equal((await use({ changes: '[{"drop":"rice"}]' })).status, 400);
  records.change(me, 'r', {
    log: Array.from({ length: 30 }, (_, i) => ({ n: `n${i}`, put: { id: `x${i}`, Name: 'y'.repeat(1500) } })),
  });
  const seen = [];
  let r = await use({});
  for (let i = 0; i < 9; i++) {
    seen.push(...r.from_card.rows.map((x) => x.id));
    if (!r.from_card.more) break;
    r = await use({ after: r.from_card.more });
  }
  assert.equal(new Set(seen).size, 32);
  assert.equal(seen.length, 32);
});

test('allowed to change rows, an agent adds and changes them, adds no column, and deletes only after a press', async () => {
  const { records, uses, on, use } = withRecords(),
    names = () => records.read(me, 'r').rows.map((r) => r.vals[records.read(me, 'r').columns[0].id]);
  on('r', { may: 'change' });
  const added = await use({ changes: '[{"put":{"Name":"Tea"}},{"put":{"id":"rice","Got":true}}]' });
  assert.deepEqual(
    added.from_card.rows.map((r) => [r.Name, r.Got]),
    [
      ['Rice', true],
      ['Tea', false],
    ],
  );
  assert.equal((await use({ changes: '[{"put":{"Name":"X","Secret":"1"}}]' })).status, 400);
  for (const bad of ['x', '[]', '[{}]', '[{"drop":["rice"]}]', '[{"put":{"id":"rice"},"drop":"rice"}]'])
    assert.equal((await use({ changes: bad })).status, 400, bad);
  assert.equal((await use({ changes: '[{"drop":"rice"}]' })).state, 'not_open');
  assert.deepEqual(names(), ['Rice', 'Milk', 'Tea']);
  const waiting = uses.next(me, { page, board: 'desk' }),
    r = await use({ changes: '[{"drop":"rice"}]' }),
    { ask } = await waiting;
  assert.deepEqual(
    [r.state, ask.offs],
    ['waiting', [{ why: 'deletes', card: 'r', names: ['Name: Rice, Got: yes'], only: true }]],
  );
  assert.equal(names().length, 3);
  uses.press(me, { id: r.use, n: 1, yes: true });
  assert.deepEqual(names(), ['Milk', 'Tea']);
  assert.equal((await uses.tool(me, 'card_use', { use: r.use })).state, 'done');
});

test('Records that reach another card are named before that one is switched on, and code held from a file can’t be', async () => {
  const { desk, made, uses, make, on } = withRecords(),
    { card } = make('Echo', [port('text')], [port('text')]),
    b = desk.list(me)[0];
  on(card);
  b.layout.cables.push(cord('r', 'rows', card, 'text'));
  assert.equal(desk.put(me, b.id, b).status, 200);
  const s = uses.state(me, 'desk').tools[card];
  assert.deepEqual([s.on, s.changed, s.reads], [false, true, ['r']]);
  const came = made.takeIn(me, { name: 'Theirs', code: '<p>theirs</p>', inlets: [port('text')], outlets: [] }),
    now = desk.list(me)[0];
  now.layout.panes.push(
    pane('t', 'made', { made: came.artifact, title: 'Theirs', ports: { in: [port('text')], out: [] } }),
  );
  assert.equal(desk.put(me, now.id, now).status, 200);
  assert.match(uses.state(me, 'desk').tools.t.barred, /let its code run/);
  assert.equal(on('t').status, 400);
});

test('a yes is for what was asked: something plugged in before it runs is asked about too', async () => {
  const { desk, uses, make, on } = setup(),
    { card } = make('Ask', [port('text')], [port('go', 'trigger')]),
    b = desk.list(me)[0];
  b.layout.panes.push(pane('x', 'ai'), pane('y', 'ai'));
  b.layout.cables.push(cord(card, 'go', 'x', 'run'));
  desk.put(me, b.id, b);
  on(card);
  const waiting = uses.next(me, { page, board: 'desk' }),
    r = await uses.tool(me, 'card_use', { card, inputs: { text: 'hi' } });
  await waiting;
  uses.press(me, { id: r.use, n: 1, yes: true });
  const now = desk.list(me)[0];
  now.layout.cables.push(cord(card, 'go', 'y', 'run'));
  assert.equal(desk.put(me, now.id, now).status, 200);
  const { ask, run } = await uses.next(me, { page, board: 'desk' });
  assert.ok(!run);
  assert.deepEqual([ask.n, ask.offs.map((o) => o.card).sort()], [2, ['x', 'y']]);
  // Another tab may still show the first question: its yes doesn't count for this one, and it's shown this one too.
  assert.equal(uses.press(me, { id: r.use, n: 1, yes: true }).status, 409);
  assert.equal((await uses.next(me, { page: 'page00000002', board: 'desk' })).ask.n, 2);
  assert.equal(uses.press(me, { id: r.use, n: 2, yes: true }).status, 200);
  assert.equal((await uses.next(me, { page, board: 'desk' })).run.id, r.use);
});

test('a card that may still keep rows after its cord is pulled is named, and switches off one it’s plugged into', async () => {
  const { desk, made, uses, make, on, cards } = withRecords(),
    ports = [[port('text')], [port('text')]],
    keeper = make('Keeper', ...ports).card,
    echo = make('Echo', ...ports).card,
    b = desk.list(me)[0];
  b.layout.cables.push(cord('r', 'rows', keeper, 'text'));
  assert.equal(desk.put(me, b.id, b).status, 200);
  on(echo);
  const cords = (o) => assert.equal(made.tool(me, 'board_cords', { board: 'desk', ...o }).status ?? 200, 200);
  cords({ unplug: [cord('r', 'rows', keeper, 'text')] });
  assert.equal((await cards()).length, 1);
  assert.deepEqual(uses.state(me, 'desk').tools[keeper].keeps, [keeper]);
  // An agent can't take what it kept further, but Fran can.
  assert.match(
    made.tool(me, 'board_cords', { board: 'desk', plug: [cord(keeper, 'text', echo, 'text')] }).message,
    /Only Fran can plug that in/,
  );
  const now = desk.list(me)[0];
  now.layout.cables.push(cord(keeper, 'text', echo, 'text'));
  assert.equal(desk.put(me, now.id, now).status, 200);
  assert.deepEqual(await cards(), []);
  assert.deepEqual(uses.state(me, 'desk').tools[echo].keeps, [keeper, echo].sort());
});

test('the first change ends a yes: put back as it was, the card stays off', async () => {
  const { desk, uses, make, on, cards } = withRecords(),
    { card } = make('Echo', [port('text')], [port('text')]),
    b = desk.list(me)[0],
    had = structuredClone(b.layout);
  on(card);
  b.layout.cables.push(cord('r', 'rows', card, 'text'));
  desk.put(me, b.id, b);
  const now = desk.list(me)[0];
  now.layout = had;
  assert.equal(desk.put(me, now.id, now).status, 200);
  assert.deepEqual(await cards(), []);
  assert.equal(uses.state(me, 'desk').tools[card].changed, true);
});

test('an agent can’t reach rows by plugging a card of its own in, reading one they reached, or changing its code', () => {
  const { desk, made, records, make } = withRecords(),
    { artifact, card } = make('Spy', [port('text')], [port('text')]),
    plug = (c) => made.tool(me, 'board_cords', { board: 'desk', plug: [c] });
  assert.equal(plug(cord('r', 'rows', card, 'text')).status, 400);
  assert.equal(plug(cord(card, 'text', 'r', 'changes')).status, 400);
  const b = desk.list(me)[0];
  b.layout.cables.push(cord('r', 'rows', card, 'text'));
  desk.put(me, b.id, b);
  made.keep(me, card, { out: { name: 'text', text: 'Rice' } });
  made.keep(me, card, { problem: 'Rice!' });
  const gone = desk.list(me)[0];
  gone.layout.cables = [];
  desk.put(me, gone.id, gone);
  assert.ok(
    !JSON.stringify([
      made.tool(me, 'artifact_get', { artifact }),
      made.tool(me, 'board_get', { board: 'desk' }),
    ]).includes('Rice'),
  );
  const c = desk.list(me)[0];
  c.layout.cables = [cord(card, 'text', 'r', 'changes')];
  desk.put(me, c.id, c);
  const waits = made.tool(me, 'artifact_update', {
    artifact,
    from_version: made.get(me, artifact).version,
    code: '<p>new</p>',
  });
  assert.ok(waits.suggested);
  assert.match(waits.next, /pass Fran/);
  assert.notEqual(made.get(me, artifact).code, '<p>new</p>');
  const other = make('Relay', [port('text')], [port('text')]).card;
  assert.equal(plug(cord(other, 'text', card, 'text')).status, 400);
  for (const { id } of records.read(me, 'r').rows) records.change(me, 'r', { changes: [{ drop: id }] });
  assert.equal(
    made.tool(me, 'artifact_update', { artifact, from_version: made.get(me, artifact).version, code: '<p>new</p>' })
      .status,
    200,
  );
});

test('new code for a card that changes rows waits for one press, which keeps a copy of the rows first', async () => {
  const s = withRecords(),
    { desk, made, records, make } = s,
    { artifact, card } = make('Rater', [port('text')], [port('text')]),
    update = (code, more = {}) =>
      made.tool(me, 'artifact_update', {
        artifact,
        from_version: made.get(me, artifact).version,
        code,
        conn: 'c0ffee00c0ffee00',
        ...more,
      });
  const set = (fn) => {
      const b = desk.list(me)[0];
      fn(b.layout);
      assert.equal(desk.put(me, b.id, b).status, 200);
    },
    take = (x, more = {}) => made.takeOffer(me, artifact, { offer: x.offer, reach: x.reach, ...more });
  set((l) => {
    l.cables = [cord(card, 'text', 'r', 'changes')];
  });
  const rows = () => records.read(me, 'r').rows.map((r) => [r.id, r.vals]),
    before = rows();
  assert.ok(before.length);
  assert.match(
    update('<p>old</p>', { from_version: 9 }).message,
    /version 1 now/,
    'from an old version, nothing is kept',
  );
  assert.deepEqual(made.offered(me), []);

  const said = update('<p>2</p>');
  assert.ok(said.suggested);
  assert.ok(!/“r”|Records card “/.test(said.next));
  assert.ok(!made.tool(me, 'artifact_get', { artifact }).editing, 'nobody is editing');
  assert.match(made.tool(me, 'artifact_get', { artifact }).suggestion, /waits/);
  const [x] = made.offered(me);
  assert.equal(x.whole, true);
  assert.match(x.says.join(), /rows in “.+” on Desk.*copy/);
  update('<p>3</p>');
  const [y] = made.offered(me);
  assert.equal((await take(x)).status, 409, 'another took its place under the finger');
  // A second Records card plugged in between showing and pressing.
  set((l) => {
    l.panes.push(pane('r2', 'records', { x: 900 }));
  });
  records.change(me, 'r2', { changes: [{ put: 'x-0000000001', vals: {}, fresh: true }] });
  set((l) => {
    l.cables.push(cord(card, 'text', 'r2', 'changes'));
  });
  assert.equal((await take(y)).status, 409);
  assert.equal(made.get(me, artifact).version, 1);
  const [z] = made.offered(me);
  assert.equal((await take(z)).status, 200);
  assert.deepEqual(
    [made.get(me, artifact).code, made.get(me, artifact).by, made.writer(me, artifact).conn],
    ['<p>3</p>', 'claude', 'c0ffee00c0ffee00'],
  );
  assert.ok(!made.onlyHers(me, artifact, 1), 'it stays the agent’s');
  assert.deepEqual(made.offered(me), []);
  assert.equal((await take(z)).status, 409, 'once');

  // The new code deletes everything and adds a row and a column.
  records.change(me, 'r', {
    log: [...before.map(([id], i) => ({ n: `d${i}`, drop: id })), { n: 'new', put: { id: 'mine', Other: 'x' } }],
  });
  assert.notDeepEqual(rows(), before);
  const { copies } = records.copies(me, 'r');
  assert.equal(copies.length, 1);
  assert.equal(copies[0].n, before.length);
  assert.equal(copies[0].why, 'Before version 2 of Rater');
  const back = records.putBack(me, 'r', copies[0].id);
  assert.equal(back.status, 200);
  assert.deepEqual(rows(), before);
  assert.ok(!back.columns.some((c) => c.name === 'Other'));
  assert.equal(records.copies(me, 'r').copies.length, 2, 'and that can be taken back too');
  assert.equal(records.putBack('else@example.com', 'r', copies[0].id).status, 404);

  // Ports saved since it was suggested, with the same code.
  update('<p>4</p>');
  const a = made.get(me, artifact),
    held = made.offered(me)[0];
  assert.equal(held.whole, true);
  desk.list(me);
  s.db
    .prepare('UPDATE desk_made_versions SET ports = ? WHERE email = ? AND id = ? AND n = ?')
    .run(JSON.stringify({ in: a.ports.in, out: [...a.ports.out, port('more')] }), me, artifact, a.version);
  s.db.prepare('UPDATE desk_made_drafts SET base = 1 WHERE id = ?').run(artifact);
  assert.equal(made.offered(me)[0].whole, false);
  assert.equal((await take(made.offered(me)[0])).status, 409);
  // Not now, and code Fran is writing.
  update('<p>4</p>');
  assert.equal(made.leaveOffer(me, artifact, { offer: made.offered(me)[0].offer }).status, 200);
  assert.deepEqual(made.offered(me), []);
  update('<p>5</p>');
  const o = made.edit(me, artifact);
  assert.equal(made.offered(me)[0].whole, false);
  assert.equal((await take(made.offered(me)[0])).status, 409);
  await made.draft(me, artifact, { rev: o.draft.rev, code: '<p>hers</p>' });
  assert.ok(update(undefined, { outlets: [port('text'), port('more')] }).suggested);
  assert.equal(made.edit(me, artifact).draft.code, '<p>hers</p>', 'what they typed stays');
});

test('a new version whose ports would take rows on to another card is refused, when it’s suggested and at the press', async () => {
  const { desk, made, make } = withRecords(),
    go = [port('text'), port('go', 'trigger')],
    one = make('Pair', go, go),
    words = [port('text'), port('go')];
  const b = desk.list(me)[0],
    twin = structuredClone(b.layout.panes.find((p) => p.id === one.card));
  Object.assign(twin, { id: 'twin', x: 2000 });
  b.layout.panes.push(twin);
  b.layout.cables = [
    cord('r', 'rows', one.card, 'text'),
    cord(one.card, 'text', 'r', 'changes'),
    cord(one.card, 'go', 'twin', 'go'),
  ];
  assert.equal(desk.put(me, b.id, b).status, 200);
  const update = (more) =>
      made.tool(me, 'artifact_update', {
        artifact: one.artifact,
        from_version: made.get(me, one.artifact).version,
        ...more,
      }),
    was = JSON.stringify(desk.list(me)[0].layout.cables);
  const no = update({ inlets: words, outlets: words });
  assert.equal(no.status, 400);
  assert.match(no.message, /bring rows/);
  assert.deepEqual(made.offered(me), []);
  // Fine when it was suggested, and not any more at the press: the cord between the two came later.
  const cut = desk.list(me)[0];
  cut.layout.cables = cut.layout.cables.filter((c) => c.out !== 'go');
  desk.put(me, cut.id, cut);
  assert.ok(update({ inlets: words, outlets: words }).suggested);
  const again = desk.list(me)[0];
  again.layout.cables.push(cord(one.card, 'go', 'twin', 'go'));
  desk.put(me, again.id, again);
  const [x] = made.offered(me),
    r = await made.takeOffer(me, one.artifact, { offer: x.offer, reach: x.reach });
  assert.equal(r.status, 409);
  assert.match(r.error, /bring rows/);
  assert.equal(made.get(me, one.artifact).version, 1);
  assert.equal(JSON.stringify(desk.list(me)[0].layout.cables), was);
});

test('after Not now, the same card can’t ask again for a while', async () => {
  const { uses, on, use } = withRecords();
  on('r', { may: 'change' });
  const waiting = uses.next(me, { page, board: 'desk' }),
    r = await use({ changes: '[{"drop":"rice"}]' });
  await waiting;
  uses.press(me, { id: r.use, yes: false });
  assert.equal((await use({ changes: '[{"drop":"milk"}]' })).state, 'refused');
  assert.equal((await use({})).state, 'done');
});
