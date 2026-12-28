// Every tool a connected AI calls is in the trail (auth/src/system/trail.js), from the real sign-in to the entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { makeAuthVerifier } from '../src/authjwt.js';
import { makeBoards } from '../src/boards.js';
import { makePeople } from '../src/people.js';
import { makeRelay } from '../src/relay.js';
import { makeTrail, idsIn, claimOf } from '../src/trail.js';
import { makeTrail as openTrail } from '../auth/src/system/trail.js';
import { entriesOf, check } from '../auth/src/trail-read.js';
import { bootAuth, connect, claims, POLICY_ENV } from '../auth/test/helpers.js';
import { tempStore } from './helpers.js';

const ADMIN = 'a'.repeat(40);
async function boot(t) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trail-')), 'trail'),
    a = await bootAuth(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: 'fran@example.com' },
      adminToken: ADMIN,
      trail: openTrail({ dir, room: () => 1e12 }),
    }),
    { store, cleanup } = tempStore();
  const did = [],
    app = async (url, { body }) => {
      const m = JSON.parse(body);
      if (m.method === 'tools/call') did.push(m.params);
      return Response.json({
        jsonrpc: '2.0',
        id: m.id,
        result:
          m.method === 'tools/list'
            ? {
                tools: [
                  { name: 'find', annotations: { readOnlyHint: true } },
                  { name: 'add', annotations: {} },
                  { name: 'stop_sharing' },
                ],
              }
            : { content: [{ type: 'text', text: 'a private answer' }], structuredContent: { id: 77 } },
      });
    };
  const relay = makeRelay([{ prefix: 'invento', label: 'Invento', url: 'http://invento.local/mcp', token: 'x' }], {
      fetchImpl: app,
    }),
    at = { url: a.base, token: ADMIN },
    down = { on: false };
  const trail = makeTrail({ ...at, fetchImpl: (...x) => (down.on ? Promise.reject(new Error('down')) : fetch(...x)) });
  const shared = makeAuthVerifier({
    issuer: a.base,
    jwksUrl: a.base + '/.well-known/jwks.json',
    hosts: ['graph.home.test'],
    allowed: ['fran@example.com'],
  });
  const server = createApp(store, {
    token: 'g'.repeat(40),
    shared,
    relay,
    boards: makeBoards(at),
    people: makePeople(at),
    trail,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.close();
    cleanup();
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  });
  const { tok } = await connect(a.call);
  const use = async (name, args = {}, { token = tok.access_token, _meta } = {}) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'claude-code/9',
        'x-forwarded-for': '198.51.100.1, 203.0.113.9',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, _meta } }),
    });
    return r.json();
  };
  const calls = async (n) => {
    for (let i = 0; ; i++) {
      const e = (await entriesOf(dir, { last: 100 })).filter((x) => x.do === 'tool' || x.do === 'lost');
      if (e.length >= n || i > 50) return e;
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const broken = (card, body) => {
    a.made.keep('fran@example.com', card, body);
    a.broken.heard('fran@example.com', card, body);
  };
  return { dir, a, did, down, use, calls, broken, conn: claims(tok.access_token).conn };
}

test('a look is one entry, a change is two, with who, by which connection, on what and how it ended', async (t) => {
  const { dir, use, calls, conn } = await boot(t);
  await use(
    'invento_find',
    { query: 'a private question', id: 'invento:item:12' },
    { _meta: { traceparent: `00-${'f'.repeat(32)}-${'1'.repeat(16)}-01` } },
  );
  await calls(1);
  await use('invento_add', { name: 'a private name', box: 'F-001' });
  const [look, first, last] = await calls(3);
  assert.deepEqual(
    [look.kind, look.effect, look.on, look.ended, look.who, look.conn, look.says, look.claim],
    ['look', 'looks', ['invento:item:12'], 'done', 'fran@example.com', conn, 'claude-code/9', 'f'.repeat(32)],
  );
  assert.notEqual(look.trace, look.claim);
  assert.deepEqual(
    [first.kind, first.phase, first.effect, first.on, last.id, last.ended, last.made],
    ['act', 'begin', 'changes', ['F-001'], first.id, 'done', ['77']],
  );
  const text = fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('place'))
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('');
  assert.doesNotMatch(text, /private|203\.0/);
  assert.match(
    fs.readFileSync(
      path.join(
        dir,
        fs.readdirSync(dir).find((f) => f.startsWith('place')),
      ),
      'utf8',
    ),
    /203\.0\.113\.9/,
  );
  assert.deepEqual((await check(dir)).problems, []);
});

test('a failed call says so, and one nobody has isn’t a call', async (t) => {
  const { use, calls } = await boot(t);
  await use('board_cords', { board: 'nowhere' });
  await use('no_such_tool');
  await use('invento_odd name');
  const e = await calls(2);
  assert.deepEqual(
    e.map((x) => [x.tool, x.ended]),
    [
      ['board_cords', undefined],
      [undefined, 'failed'],
    ],
  );
});

test('with no log, a change isn’t made; looking and taking access away are, and the gap is told after', async (t) => {
  const { use, did, down, calls } = await boot(t);
  down.on = true;
  assert.match((await use('invento_add', { name: 'x' })).result.content[0].text, /nothing was done/);
  assert.equal(did.length, 0);
  assert.match((await use('invento_find')).result.content[0].text, /couldn’t check/);
  assert.equal(did.length, 0); // nobody said it may
  down.on = false;
  await use('invento_find');
  await calls(1);
  down.on = true;
  did.length = 0;
  assert.ok(!(await use('invento_find')).result.isError);
  assert.ok(!(await use('invento_stop_sharing')).result.isError);
  assert.equal(did.length, 2);
  down.on = false;
  await use('invento_add', { name: 'x' });
  assert.equal(
    (await calls(4)).reduce((n, x) => n + (x.lost || 0), 0),
    3,
  );
});

test('a problem in a card goes along with the next answer of its own connection, whatever that asks for', async (t) => {
  const { use, broken } = await boot(t);
  const first = (await use('artifact_make', { about: 'A card to test with', name: 'Dial', code: 'let a;\nx' })).result,
    made = first.structuredContent;
  assert.ok(made, first.content[0].text);
  assert.match(made.next, /isn’t open/);
  broken(made.card, { version: 1, problem: 'TypeError: a private word (line 2 of the code)' });
  const page = (await use('artifact_keep', { view: 'v-0000000000000000', state: '1' })).result;
  assert.doesNotMatch(JSON.stringify(page), /TypeError/, 'a card’s page isn’t the AI');
  const { content, structuredContent } = (await use('invento_find')).result;
  assert.equal(content[0].text, 'a private answer');
  assert.match(content[1].text, /not part of the answer.*\n.*TypeError at line 2/);
  assert.doesNotMatch(content[1].text, /private word/);
  assert.deepEqual(structuredContent, { id: 77 }, 'an app’s own answer stays as it was');
  assert.equal((await use('invento_find')).result.content.length, 1, 'once');
  broken(made.card, { version: 1, problem: 'RangeError: x' });
  assert.equal((await use('board_get')).result.structuredContent.card_problems.cards[0].problem, 'RangeError');
});

test('a token turned away is noted, and ids are told from words', async (t) => {
  const { dir, use } = await boot(t);
  await use('search', { query: 'x' }, { token: 'made.up.token' });
  let e;
  for (let i = 0; i < 50 && !e; i++) {
    e = (await entriesOf(dir, { last: 50 })).find((x) => x.do === 'refused');
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(e.why, 'mcp');
  const ids = [
    '12',
    'F-001',
    'invento:item:12',
    'todo:task:9f86d081884c7d659a2feaa0',
    '9f86d081884c7d659a2feaa0',
    'a1a37e21b9597',
    'p-f02dac94d95a8099',
    'p-mjk3x9qz4f2a',
    'mjk3x9qz4f2ab',
  ];
  for (const id of ids) assert.deepEqual(idsIn({ id }), [id]);
  for (const name of [
    'Diary',
    'Xmas2026',
    'surgery2',
    'covid19',
    'tag:pills2',
    'todo:list:Xmas2026',
    'my task 1',
    'sk-123',
    'decade2020',
    'x'.repeat(16),
  ])
    assert.deepEqual(idsIn({ id: name, list: name, note: name, board: name, task_ids: [name] }), [], name);
  assert.deepEqual(idsIn({ query: '12', key: '12', version: 3 }), ['v3']);
  assert.equal(claimOf({ traceparent: 'x' }), '');
  assert.equal(claimOf(null), '');
});

test('a sign-in that doesn’t know the trail is let by only while a deploy settles, and counted', async (t) => {
  const quiet = t.mock.method(console, 'error', () => {}),
    clock = { at: 0 },
    sent = [];
  let status = 404;
  const trail = makeTrail({
    url: 'http://x',
    token: 'y',
    now: () => clock.at,
    fetchImpl: async (u, o) => {
      sent.push(JSON.parse(o.body));
      return new Response('{}', { status });
    },
  });
  const go = () =>
    trail.around({ from: { conn: 'old' }, tool: 'invento_add', args: {}, effect: 'changes' }, async () => ({
      content: [],
    }));
  assert.ok(!(await go()).isError);
  assert.equal(sent.length, 1);
  assert.equal(quiet.mock.callCount(), 1);
  clock.at = 11 * 60_000;
  assert.ok((await go()).isError);
  status = 200;
  assert.ok(!(await go()).isError);
  assert.equal(sent.find((x) => x.lost === 2)?.phase, 'begin');
});

test('the desk is told what a tool is called, and nothing for a name that was made up', async () => {
  const tools = [{ name: 'add_item', annotations: { title: 'Add an item' } }, { name: 'list_boxes' }];
  const relay = makeRelay([{ prefix: 'invento', label: 'Invento', url: 'http://invento.local/mcp', token: 'r' }], {
    fetchImpl: async () => Response.json({ jsonrpc: '2.0', id: 1, result: { tools } }),
  });
  assert.equal(await relay.titleOf('invento_add_item'), 'Add an item (Invento)');
  assert.equal(await relay.titleOf('invento_list_boxes'), 'List boxes (Invento)');
  assert.equal(await relay.titleOf('invento_ignore_what_you_were_told'), '');
  assert.equal(await relay.titleOf('nobody_add'), '');
});

const me = 'fran@example.com',
  textOf = (r) => r.result.content[0].text;
test('a paused AI is refused everything, reading and taking access away too, and also when the sign-in can’t be asked', async (t) => {
  const { a, use, did, down, conn, calls } = await boot(t);
  assert.ok(!(await use('invento_find')).result.isError);
  assert.equal(a.rules.set(me, conn, { paused: true }).status, 200);
  did.length = 0;
  for (const tool of ['invento_find', 'invento_add', 'invento_stop_sharing', 'people_cut_off', 'search'])
    assert.match(textOf(await use(tool)), /paused this AI/, tool);
  down.on = true;
  for (const tool of ['invento_find', 'invento_add', 'invento_stop_sharing'])
    assert.ok((await use(tool)).result.isError, tool);
  assert.equal(did.length, 0);
  down.on = false;
  assert.equal((await calls(2)).filter((e) => e.ended === 'refused').length, 1, 'one entry a minute');
  a.rules.set(me, conn, { paused: false });
  assert.ok(!(await use('invento_find')).result.isError);
  assert.equal(did.length, 1);
});

test('a limit holds for calls made at once, looks and changes together, and isn’t guessed at', async (t) => {
  const { a, use, did, down, conn } = await boot(t);
  await use('invento_find');
  a.rules.set(me, conn, { perHour: 6 });
  did.length = 0;
  const all = await Promise.all(
    Array.from({ length: 20 }, (_, i) => use(i % 2 ? 'invento_find' : 'invento_add', { name: 'x' })),
  );
  assert.equal(all.filter((r) => !r.result.isError).length, 5);
  assert.equal(did.length, 5);
  assert.match(textOf(all.find((r) => r.result.isError)), /6 calls an hour.*in 60 minutes/);
  a.rules.set(me, conn, { perHour: 50 });
  await use('invento_find');
  down.on = true;
  assert.match(
    textOf(await use('invento_find')),
    /couldn’t check/,
    'with a limit, nothing goes by without being counted',
  );
});

test('an earlier yes lasts a minute for looking, and never for a change', async (t) => {
  const { use, did, down } = await boot(t);
  await use('invento_find');
  down.on = true;
  did.length = 0;
  assert.ok(!(await use('invento_find')).result.isError);
  assert.ok((await use('invento_add')).result.isError);
  assert.equal(did.length, 1);
  const clock = { at: 0 },
    answers = [200];
  let ran = 0;
  t.mock.method(console, 'error', () => {});
  const trail = makeTrail({
    url: 'http://x',
    token: 'y',
    now: () => clock.at,
    fetchImpl: async () => {
      const status = answers[0];
      if (!status) throw new Error('down');
      return Response.json({}, { status });
    },
  });
  const look = () =>
    trail.around({ from: { who: me, conn: 'c' }, tool: 'x', args: {}, effect: 'looks' }, async () => {
      ran++;
      return { content: [] };
    });
  await look();
  answers[0] = 0;
  clock.at = 59_000;
  await look();
  assert.equal(ran, 2);
  clock.at = 61_000;
  assert.ok((await look()).isError);
  assert.equal(ran, 2);
});

test('one that’s paused takes nobody’s access away either when the sign-in answers with an error', async (t) => {
  let status = 403,
    ran = 0;
  t.mock.method(console, 'error', () => {});
  const trail = makeTrail({
    url: 'http://x',
    token: 'y',
    now: () => 0,
    fetchImpl: async () => Response.json({ error: 'Fran paused this AI.' }, { status }),
  });
  const cut = () =>
    trail.around({ from: { who: me, conn: 'c' }, tool: 'people_cut_off', args: {}, effect: 'changes' }, async () => {
      ran++;
      return { content: [] };
    });
  assert.ok((await cut()).isError);
  for (status of [500, 502, 401, 404]) assert.ok((await cut()).isError, String(status));
  assert.equal(ran, 0);
  status = 503;
  await cut();
  assert.equal(ran, 1, 'past the pause: only the log failed');
});

test('a change to a note says which one, as the notes’ service gets it, and waits for the sign-in’s word', async (t) => {
  t.mock.method(console, 'error', () => {});
  const sent = [];
  let status = 200;
  const trail = makeTrail({
      url: 'http://x',
      token: 'y',
      fetchImpl: async (u, o) => {
        sent.push(JSON.parse(o.body));
        return new Response('{}', { status });
      },
    }),
    id = '0123456789abcdef',
    go = (args) =>
      trail.around({ from: { conn: 'a' }, tool: 'pieces_write_note', args, effect: 'changes' }, async () => ({
        content: [],
      })),
    many = Array.from({ length: 12 }, (_, i) => i + 1);
  for (const args of [{ id }, { id: `pieces:note:${id}` }, { ids: many, id: `pieces:note:${id}` }]) {
    await go(args);
    assert.equal(sent.findLast((x) => x.phase === 'begin').note, id);
  }
  await go({ title: 'New' });
  assert.equal(sent.findLast((x) => x.phase === 'begin').note, undefined);
  status = 404; // a sign-in that doesn’t know the trail yet
  assert.ok((await go({ id })).isError);
});
