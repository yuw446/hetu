import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeTrail, Unwritten } from '../../src/system/trail.js';
import { check, entriesOf } from '../../src/trail-read.js';
import { fromGraph } from '../../src/system/trail-calls.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeTour } from '../../src/boards/tour.js';
import { makeAi } from '../../src/agents/ai.js';
import { MINDS } from '../../desk/agents/minds.js';
import { bootAuth, connect, claims, OPEN_ENV } from '../helpers.js';
import { makeAuth, keyFromPem, newKeyPem, readPolicy } from '../../src/people/core.js';

const DAY = 24 * 3600_000,
  me = 'fran@example.com',
  page = 'page00000001';
function begin(t, more = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trail-')), 'trail'),
    clock = { at: Date.parse('2026-12-23T12:00:00Z') };
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  const make = () => makeTrail({ dir, now: () => clock.at, room: () => 1e12, ...more });
  const file = (f) => path.join(dir, f),
    all = (o) => entriesOf(dir, { last: 1000, ...o });
  return { dir, clock, make, trail: make(), file, all, quiet: () => t.mock.method(console, 'error', () => {}) };
}
const call = (more = {}) => ({
  trace: 'a'.repeat(32),
  id: crypto.randomBytes(8).toString('hex'),
  conn: `c-${'1'.repeat(16)}`,
  tool: 'search',
  effect: 'looks',
  ...more,
});

test('entries follow from each other, also after a restart, and any change to one is found', async (t) => {
  const { dir, make, trail, file } = begin(t);
  for (let i = 0; i < 3; i++) trail.act({ do: 'answer', question: i });
  make().act({ do: 'answer', question: 3 });
  assert.deepEqual(await check(dir), { entries: 5, problems: [] });
  const act = file('act-2026-12.jsonl'),
    was = fs.readFileSync(act, 'utf8'),
    lines = was.split('\n');
  fs.writeFileSync(act, was.replace('"question":1', '"question":9'));
  assert.match((await check(dir)).problems[0], /line 3: it was changed/);
  fs.writeFileSync(act, [...lines.slice(0, 2), ...lines.slice(3)].join('\n'));
  assert.match((await check(dir)).problems[0], /entry 3 is missing/);
  assert.equal(fs.statSync(act).mode & 0o077, 0);
});

test('a line cut off by a crash stays as it is, and the chain goes on after it', async (t) => {
  const { dir, make, trail, file, clock } = begin(t);
  trail.act({ do: 'one' });
  fs.appendFileSync(file('act-2026-12.jsonl'), '{"n":3,"do":"tw');
  assert.match((await check(dir)).problems[0], /last line can’t be read/);
  clock.at = Date.parse('2027-01-02T00:00:00Z'); // also when the next entry begins a new file
  make().act({ do: 'three' });
  assert.deepEqual((await check(dir)).problems, []);
});

test('a new file with only half a line in it, or nothing, is mended from the one before', async (t) => {
  for (const half of ['{"n":1,"do":"fi', '', '\n', `${'x'.repeat(200_000)}`]) {
    const { dir, clock, make, trail, file, all } = begin(t);
    trail.act({ do: 'one' });
    clock.at = Date.parse('2027-01-02T00:00:00Z');
    fs.writeFileSync(file('act-2027-01.jsonl'), half);
    const again = make();
    again.act({ do: 'two' });
    again.act({ do: 'three' });
    assert.deepEqual(await check(dir), { entries: 5, problems: [] });
    assert.deepEqual(
      (await all()).map((e) => [e.do, e.n]),
      [
        ['one', 2],
        ['two', 4],
        ['three', 5],
      ],
    );
    assert.match(fs.readFileSync(file('act-2027-01.jsonl'), 'utf8'), /"do":"file".*"mended":true/);
  }
  // Also when there's nothing before it, and when many lines in a row were cut off.
  const { dir, make, file, trail } = begin(t);
  fs.mkdirSync(dir);
  fs.writeFileSync(file('act-2026-12.jsonl'), '{"n"');
  trail.act({ do: 'one' });
  fs.appendFileSync(file('act-2026-12.jsonl'), `{"n":3,"x":"${'y'.repeat(3000)}\n`.repeat(80));
  make().act({ do: 'two' });
  assert.deepEqual(await check(dir), { entries: 3, problems: [] });
});

test('the file a chain goes on from isn’t deleted, however old', async (t) => {
  const { dir, clock, make, trail, file } = begin(t);
  trail.look({ do: 'tool' });
  fs.writeFileSync(file('look-2026-12-24.jsonl'), '{"n"');
  clock.at += 90 * DAY;
  const later = make();
  later.look({ do: 'tool' });
  assert.deepEqual((await check(dir)).problems, []);
  clock.at += DAY;
  later.look({ do: 'tool' });
  assert.ok(!fs.existsSync(file('look-2026-12-23.jsonl')));
  assert.deepEqual((await check(dir)).problems, []);
});

test('deleting a big file takes no more room than a small one', (t) => {
  const { clock, trail, make, file } = begin(t);
  trail.look({ do: 'tool' });
  trail.look({ do: 'tool' });
  const f = file('look-2026-12-23.jsonl'),
    fd = fs.openSync(f, 'r+'),
    words = fs.readFileSync(f);
  fs.writeSync(fd, words, 0, words.length, 300 * 1024 * 1024);
  fs.closeSync(fd);
  clock.at += DAY;
  trail.look({ do: 'tool' });
  const read = t.mock.method(fs, 'readFileSync'),
    alloc = t.mock.method(Buffer, 'alloc');
  clock.at += 60 * DAY;
  make().look({ do: 'tool' });
  assert.ok(!fs.existsSync(f));
  assert.equal(read.mock.callCount(), 0);
  assert.ok(alloc.mock.calls.reduce((n, c) => n + c.arguments[0], 0) < 1024 * 1024);
});

test('old files go whole, by kind, and what is left still adds up', async (t) => {
  const { dir, clock, trail, file } = begin(t);
  trail.look({ do: 'tool', place: { ip: '203.0.113.9' } });
  trail.act({ do: 'answer' });
  trail.act({ do: 'card-on' }, 'grant');
  clock.at += 29 * DAY;
  trail.look({ do: 'tool' });
  assert.ok(fs.existsSync(file('look-2026-12-23.jsonl')) && fs.existsSync(file('place-2026-12-23.jsonl')));
  clock.at += 2 * DAY;
  trail.look({ do: 'tool' });
  trail.act({ do: 'answer' });
  assert.ok(
    !fs.existsSync(file('look-2026-12-23.jsonl')) &&
      !fs.existsSync(file('place-2026-12-23.jsonl')) &&
      fs.existsSync(file('act-2026-12.jsonl')),
  );
  clock.at += 400 * DAY;
  trail.look({ do: 'tool' });
  assert.ok(!fs.existsSync(file('act-2026-12.jsonl')) && fs.existsSync(file('grant-2026-12.jsonl')));
  assert.deepEqual((await check(dir)).problems, []);
  fs.unlinkSync(
    fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('grant'))
      .map(file)[0],
  );
  assert.match((await check(dir)).problems.join(), /nothing says it was deleted/);
});

test('a flood of looking is cut short and said once, and leaves room for the rest and for Fran', async (t) => {
  const { trail, all } = begin(t, { limits: { look: { each: 5, all: 8 }, act: { each: 2, all: 3 } } });
  for (const conn of ['c-1', 'c-2']) for (let i = 0; i < 20; i++) trail.look({ do: 'tool', conn });
  assert.equal((await all()).filter((e) => e.do === 'tool').length, 8);
  assert.equal((await all()).filter((e) => e.do === 'left-out').length, 2);
  const id = trail.act({ do: 'tool', conn: 'c-1' });
  trail.act({ do: 'tool', conn: 'c-1' });
  assert.throws(() => trail.act({ do: 'tool', conn: 'c-1' }), Unwritten);
  assert.ok(trail.tell({ id, do: 'tool', conn: 'c-1', phase: 'end' }), 'the end of what was begun is let in');
  trail.act({ do: 'tool', conn: 'c-2' });
  assert.throws(() => trail.act({ do: 'tool', conn: 'c-3' }), Unwritten);
  assert.ok(trail.act({ do: 'answer' }), 'the desk has its own');
});

test('cards and keys that never stop don’t use up a person’s yes, or an AI’s calls', async (t) => {
  const { trail, all } = begin(t, { limits: { act: { each: 5, all: 12 }, grant: { each: 5, all: 12 } } }),
    stop = (e, n, kind) => {
      let went = 0;
      for (let i = 0; i < n; i++)
        try {
          trail.act(e(i), kind);
          went++;
        } catch (err) {
          assert.ok(err.unwritten);
        }
      return went;
    };
  assert.equal(
    stop((i) => ({ do: 'key', key: 'k1', card: `card-${i % 4}` }), 60),
    12,
  );
  assert.equal(
    stop(() => ({ do: 'use', card: 'card-9' }), 9),
    0,
    'cards share one budget',
  );
  for (let i = 0; i < 40; i++) {
    trail.tell({ do: 'answer', by: 'board', card: 'card-1' });
    trail.tell({ do: 'card-off', card: `card-${i}` }, 'grant');
  }
  assert.equal(
    stop(() => ({ do: 'tool', conn: 'c-1' }), 9),
    5,
  );
  assert.equal(
    stop(() => ({ do: 'answer', by: 'person', who: me, card: 'card-1' }), 5),
    5,
  );
  assert.equal(
    stop(() => ({ do: 'card-on', who: me, card: 'card-1' }), 5, 'grant'),
    5,
  );
  assert.equal(
    stop(() => ({ do: 'invite', who: 'friend@example.com' }), 50, 'grant'),
    5,
    'and one person’s aren’t another’s',
  );
  assert.ok((await all()).some((e) => e.do === 'left-out' && e.of === 'card card-1'));
});

test('a guest who fills theirs takes nothing from the owner, or from another guest’s share of a few', async (t) => {
  const { trail, all } = begin(t, {
    isOwner: (e) => e === me,
    limits: { act: { each: 50, all: 100 }, guest: 10, guests: 25 },
  });
  const fill = (who, keys = 3) => {
    let n = 0;
    for (let i = 0; i < 200; i++)
      try {
        trail.act({ do: 'key', who, key: `k${i % keys}`, service: 'openai' });
        n++;
      } catch (err) {
        assert.ok(err.unwritten);
      }
    return n;
  };
  assert.deepEqual([fill('a@example.com'), fill('b@example.com'), fill('c@example.com')], [10, 10, 5]);
  assert.ok(trail.act({ do: 'answer', by: 'person', who: me, said: 'yes' }));
  assert.equal(fill(me), 100);
  assert.ok(trail.act({ do: 'tool', conn: 'c-1', who: me }));
  assert.ok((await all()).filter((e) => e.do === 'key').every((e) => e.who));
});

test('with little room left, looking goes first; refusals are counted by the minute', async (t) => {
  let room = 500 * 1024 * 1024;
  const { trail, all, clock } = begin(t, { room: () => room });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(trail.look({ do: 'tool' }), '');
  assert.ok(trail.act({ do: 'tool' }));
  room = 1024;
  clock.at += 61_000;
  assert.throws(() => trail.act({ do: 'tool' }), Unwritten);
  room = 1e12;
  clock.at += 61_000;
  for (let i = 0; i < 500; i++) trail.refused(i % 5 ? 'token' : 'google', { ip: '203.0.113.9' });
  t.mock.timers.tick(60_000);
  const said = (await all()).filter((e) => e.do === 'refused');
  assert.deepEqual(
    said.map((e) => e.more ?? e.why),
    ['google', { token: 400, google: 99 }],
  );
});

test('an entry is one short line whatever is put in it, and addresses stay out of it', async (t) => {
  const { dir, trail, file, all } = begin(t);
  trail.act({
    do: 'connected',
    says: `Claude"}\n{"n":99,"do":"forged"} \u2028${'x'.repeat(500)}`,
    n: 7,
    h: 'x',
    at: 'x',
    deep: { a: { b: 1 } },
    place: { ip: '203.0.113.9', account: 'stranger@example.com' },
  });
  const [e] = await all(),
    text = fs.readFileSync(file('act-2026-12.jsonl'), 'utf8');
  assert.deepEqual([text.trim().split('\n').length, e.says.length, e.n, e.at], [2, 120, 2, '2026-12-23T12:00:00.000Z']);
  assert.doesNotMatch(text, /203\.0|stranger/);
  assert.match(fs.readFileSync(file('place-2026-12-23.jsonl'), 'utf8'), /203\.0.*stranger/);
  assert.deepEqual((await check(dir)).problems, []);
});

test('when it can’t be written, a change is refused, what makes things safer isn’t, and the gap is told', async (t) => {
  const { dir, trail, all, quiet } = begin(t);
  quiet();
  trail.act({ do: 'one' });
  fs.renameSync(dir, `${dir}-away`);
  fs.writeFileSync(dir, '');
  let went = 0;
  await assert.rejects(
    trail.around({ do: 'key-on' }, () => {
      went++;
      return { status: 200 };
    }),
    Unwritten,
  );
  assert.equal(went, 0);
  assert.equal(
    (
      await trail.around(
        { do: 'key-off' },
        () => {
          went++;
          return { status: 200 };
        },
        { safer: true },
      )
    ).status,
    200,
  );
  assert.equal(went, 1);
  fs.rmSync(dir);
  fs.renameSync(`${dir}-away`, dir);
  trail.act({ do: 'two' });
  assert.deepEqual(
    (await all()).map((e) => [e.do, e.entries]),
    [
      ['one', undefined],
      ['lost', 1],
      ['two', undefined],
    ],
  );
  assert.deepEqual((await check(dir)).problems, []);
});

test('what the graph reports is held to what an entry may say', async (t) => {
  const { trail, all } = begin(t),
    c = call({ effect: 'changes', tool: 'invento_add_item' });
  assert.equal(
    fromGraph(trail, {
      ...c,
      phase: 'begin',
      on: ['invento:item:12', 'two words', 5],
      size: 40,
      secret: 'words',
      says: 'claude-code/2',
      claim: 'nope',
    }).status,
    200,
  );
  fromGraph(trail, { ...c, phase: 'end', ended: 'done', state: 'Some Words', ms: 12, made: ['F-001'] });
  const [a, b] = await all();
  assert.deepEqual(
    [a.from, a.effect, a.on, a.size, a.secret, a.claim, a.says],
    ['graph', 'changes', ['invento:item:12'], 40, undefined, undefined, 'claude-code/2'],
  );
  assert.deepEqual([b.id, b.phase, b.ended, b.state, b.made], [a.id, 'end', 'done', undefined, ['F-001']]);
  for (const bad of [
    null,
    {},
    { ...c, phase: 'answer' },
    { ...c, phase: 'begin', conn: 'desk' },
    { ...c, phase: 'begin', tool: 'a b' },
  ])
    assert.equal(fromGraph(trail, bad).status, 400);
});

// ---------- a card used by an agent ----------
const port = (name, type = 'text') => ({ name, type, label: name });
function desk(t) {
  const x = begin(t),
    now = () => x.clock.at,
    db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    records = makeRecords({ db, desk: d }),
    made = makeMade({ db, desk: d, rowsIn: records.count });
  const uses = makeUses({ db, desk: d, made, records, trail: x.trail, now, limits: { hold: 60, answer: 150 } });
  d.list(me);
  const { card } = made.tool(me, 'artifact_make', {
      name: 'Ask',
      code: '<p></p>',
      inlets: [port('text')],
      outlets: [port('go', 'trigger')],
      board: 'desk',
    }),
    b = d.list(me)[0];
  b.layout.panes.push({ id: 'x', app: 'ai', x: 0, y: 0, w: 240, h: 240 });
  b.layout.cables.push({ from: card, out: 'go', to: 'x', in: 'run' });
  d.put(me, b.id, b);
  const on = () => {
    const s = uses.state(me, 'desk').tools[card];
    return uses.set(me, card, { on: true, name: s.name, about: s.about, seen: s.stamp });
  };
  return { ...x, uses, card, on, db };
}

test('a use is followed from the call to the yes to the end, with the times and without the words', async (t) => {
  const { dir, uses, card, on, clock, all } = desk(t),
    from = { trace: 'b'.repeat(32), id: 'c'.repeat(16), conn: `c-${'2'.repeat(16)}` };
  assert.equal(on().status, 200);
  clock.at++;
  const waiting = uses.next(me, { page, board: 'desk' }),
    r = uses.tool(me, 'card_use', { card, inputs: { text: 'a private thing' } }, from);
  clock.at += 1000;
  await waiting;
  const { use } = await r;
  clock.at += 4000;
  assert.equal(uses.press(me, { id: use, n: 1, yes: true }).status, 200);
  await uses.next(me, { page, board: 'desk' });
  clock.at += 500;
  await uses.next(me, { page, board: 'desk', done: { id: use, ok: true, settled: true, result: {} } });
  clock.at++;
  uses.set(me, card, { on: false });
  const e = await all(),
    [grant, start, answer, end, off] = e;
  assert.deepEqual(
    e.map((x) => [x.kind, x.do]),
    [
      ['grant', 'card-on'],
      ['act', 'use'],
      ['act', 'answer'],
      ['act', 'use'],
      ['grant', 'card-off'],
    ],
  );
  assert.deepEqual(
    [start.trace, start.parent, start.conn, start.version, start.about],
    [from.trace, from.id, from.conn, grant.version, ['ai']],
  );
  assert.deepEqual(
    [answer.said, answer.by, answer.parent, answer.answered - answer.asked, answer.answered - answer.shown],
    ['yes', 'person', start.id, 5000, 4000],
  );
  assert.deepEqual([end.id, end.ended, end.gate, off.version], [start.id, 'done', 'person', grant.version]);
  assert.equal((await all({ trace: from.trace })).length, 3);
  for (const f of fs.readdirSync(dir)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /private thing/);
});

test('a no and an unanswered question are kept; a yes that can’t be written doesn’t count', async (t) => {
  const { dir, uses, card, on, clock, all, quiet } = desk(t);
  on();
  const ask = async () => {
    const w = uses.next(me, { page, board: 'desk' }),
      r = uses.tool(me, 'card_use', { card, inputs: { text: 'x' } });
    await w;
    return (await r).use;
  };
  let id = await ask();
  quiet();
  fs.renameSync(dir, `${dir}-away`);
  fs.writeFileSync(dir, '');
  assert.equal(uses.press(me, { id, n: 1, yes: true }).status, 503);
  fs.rmSync(dir);
  fs.renameSync(`${dir}-away`, dir);
  assert.equal(uses.press(me, { id, n: 1, yes: false }).status, 200);
  assert.equal((await uses.tool(me, 'card_use', { card, inputs: { text: 'x' } })).state, 'refused');
  clock.at += 11 * 60_000;
  id = await ask();
  clock.at += 3 * 60_000;
  await uses.tool(me, 'card_use', { use: id });
  const e = await all();
  assert.deepEqual(
    e.filter((x) => x.do === 'answer').map((x) => x.said),
    ['no', 'none'],
  );
  assert.deepEqual(
    e.filter((x) => x.do === 'use' && x.ended).map((x) => x.why ?? x.ended),
    ['no', 'earlier-no', 'unasked'],
  );
});

test('a key’s use names the key and the card, never the key itself, and doesn’t happen unseen', async (t) => {
  const { dir, trail, all, quiet } = begin(t),
    db = new DatabaseSync(':memory:'),
    sent = [];
  const keys = makeKeys({
    db,
    secret: crypto.randomBytes(32),
    trail,
    send: async (r) => {
      sent.push(r);
      return { status: 200, type: 'application/json', body: Buffer.from('{}') };
    },
  });
  const { id } = await keys.add(me, { service: 'openai', key: 'sk-very-secret-1234567890' });
  assert.equal(keys.keyFor(me, 'openai', { card: 'card-7' }), 'sk-very-secret-1234567890');
  keys.allow(me, id, 'card-8', { title: 'Mine', stamp: 'stamp-0001' });
  await keys.send(me, id, {
    card: 'card-8',
    stamp: 'stamp-0001',
    method: 'POST',
    path: '/v1/private?x=words',
    body: 'words',
  });
  assert.deepEqual(
    (await all()).map((e) => [e.who, e.key, e.card, e.method, e.ended]),
    [
      [me, id, 'card-7', undefined, undefined],
      [me, id, 'card-8', 'POST', undefined],
      [undefined, undefined, undefined, undefined, 'done'],
    ],
  );
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'act-2026-12.jsonl'), 'utf8'), /secret|private|words/);
  quiet();
  const n = sent.length;
  fs.renameSync(dir, `${dir}-away`);
  fs.writeFileSync(dir, '');
  assert.throws(() => keys.keyFor(me, 'openai', { card: 'card-7' }), Unwritten);
  await assert.rejects(keys.send(me, id, { card: 'card-8', stamp: 'stamp-0001', path: '/v1/x' }), Unwritten);
  assert.equal(sent.length, n);
});

test('an agent’s question to guide the view is kept with its answer', async (t) => {
  const x = begin(t),
    db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    tour = makeTour({ desk: d, trail: x.trail, now: () => x.clock.at, limits: { hold: 30, answer: 60 } });
  d.list(me);
  tour.heard(me);
  const { tour: id } = await tour.tool(
    me,
    { about: 'My secret plan' },
    { trace: 'd'.repeat(32), id: 'e'.repeat(16), conn: 'old' },
  );
  tour.heard(me);
  x.clock.at += 2000;
  assert.equal(tour.press(me, { what: 'allow', tour: id, page }).status, 200);
  const [e] = await x.all();
  assert.deepEqual([e.about, e.said, e.trace, e.answered - e.asked], [['tour'], 'yes', 'd'.repeat(32), 2000]);
});

test('signing in and connecting: each connection has a name of its own, kept through a refresh, and refusals are kept apart', async (t) => {
  const x = begin(t),
    { call: go } = await bootAuth(t, { trail: x.trail, adminToken: 'a'.repeat(40) });
  const one = await connect(go),
    two = await connect(go),
    conn = claims(one.tok.access_token).conn;
  assert.match(conn, /^c-[0-9a-f]{16}$/);
  assert.notEqual(conn, claims(two.tok.access_token).conn);
  const again = await (
    await go('/oauth/token', {
      method: 'POST',
      form: { grant_type: 'refresh_token', refresh_token: one.tok.refresh_token, client_id: one.reg.client_id },
    })
  ).json();
  assert.equal(claims(again.access_token).conn, conn);
  await go('/oauth/token', {
    method: 'POST',
    form: { grant_type: 'refresh_token', refresh_token: 'made-up', client_id: one.reg.client_id },
    headers: { 'x-forwarded-for': '203.0.113.7' },
  });
  await go('/admin/people', { headers: { authorization: 'Bearer guess' } });
  await go('/disconnect', { method: 'POST', form: { app: 'hetu' }, headers: { origin: 'http://evil.example' } });
  const e = await x.all();
  assert.deepEqual(
    e.filter((y) => y.do === 'connected').map((y) => [y.app, y.says]),
    [
      ['hetu', 'Claude'],
      ['hetu', 'Claude'],
    ],
  );
  assert.equal(e.filter((y) => y.do === 'connected')[0].conn, conn);
  assert.ok(e.some((y) => y.do === 'signed-in' && y.who === me));
  assert.equal(e.filter((y) => y.do === 'refused')[0].why, 'token');
  assert.doesNotMatch(JSON.stringify(e), /203\.0|made-up|guess/);
  // Nobody reads it from outside, whoever they are.
  for (const p of ['/admin/trail', '/desk/api/trail', '/trail', '/data/trail'])
    assert.ok([401, 404].includes((await go(p)).status), p);
});

test('a list of models that can’t be had is asked for once a minute, and adding a key says which it became', async (t) => {
  const x = begin(t),
    db = new DatabaseSync(':memory:'),
    d = makeDesk({ db }),
    keys = makeKeys({
      db,
      secret: crypto.randomBytes(32),
      trail: x.trail,
      send: async () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') }),
    });
  const added = await x.trail.around(
    { do: 'key-added', who: me },
    () => keys.add(me, { service: 'openai', key: 'sk-very-secret-1234567890' }),
    { kind: 'grant' },
  );
  assert.deepEqual((await x.all()).at(-1).made, [added.id]);
  let asked = 0;
  x.quiet();
  const ai = makeAi({
    db,
    desk: d,
    trail: x.trail,
    keyFor: keys.keyFor,
    now: () => x.clock.at,
    fetchImpl: async () => {
      asked++;
      throw new Error('down');
    },
  });
  const id = Object.keys(MINDS).find((k) => MINDS[k].service === 'openai');
  for (let i = 0; i < 30; i++) assert.equal((await ai.models(me, id)).status, 502);
  assert.equal(asked, 1);
  assert.equal((await x.all()).filter((e) => e.do === 'key').length, 1);
  x.clock.at += 61_000;
  await ai.models(me, id);
  assert.equal(asked, 2);
});

test('a guest who filled their share can’t keep their own cut-off out of the log', async (t) => {
  const x = begin(t, { isOwner: (e) => e === me, limits: { guest: 4 } }),
    db = new DatabaseSync(':memory:'),
    guest = 'friend@example.com';
  const keys = makeKeys({
    db,
    secret: crypto.randomBytes(32),
    trail: x.trail,
    send: async () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') }),
  });
  await keys.add(guest, { service: 'openai', key: 'sk-very-secret-1234567890' });
  const auth = makeAuth({
    db,
    trail: x.trail,
    onBlocked: keys.forget,
    secret: 's'.repeat(64),
    key: keyFromPem(newKeyPem()),
    baseUrl: 'http://127.0.0.1:1',
    google: { clientId: '' },
    policy: readPolicy({ ...OPEN_ENV, OWNER_EMAILS: me }),
  });
  let refused = 0;
  for (let i = 0; i < 20; i++)
    await x.trail
      .around({ do: 'key-added', who: guest }, () => ({ status: 400 }), { kind: 'grant' })
      .catch(() => refused++);
  assert.equal(refused, 16);
  assert.equal(auth.admin.cutOff({ email: guest, everywhere: true }).status, 200);
  assert.deepEqual(
    (await x.all())
      .filter((e) => e.whom === guest)
      .map((e) => e.do)
      .sort(),
    ['cut-off', 'key-removed'],
  );
});
