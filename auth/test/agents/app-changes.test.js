// Agents changing things in connected apps: what asks each time, what one yes for a session covers and what ends it, and YOLO mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { doesOf } from '../../src/agents/app-gate.js';
import { overSocket } from '../../src/agents/app-far.js';
import { serveApart } from '../../src/agents/app-apart-server.js';
import { makeAppStore } from '../../src/agents/app-store.js';
import { scopesFrom } from '../../src/agents/app-signin.js';
import { POLICY_ENV } from '../helpers.js';
import { DAY, FRAN, world } from './apps-world.js';
import { APP, READS, pretendApp } from './pretend-app.js';

const MIN = 60_000,
  HOUR = 60 * MIN;
const NOTION = 'https://mcp.notion.com/mcp';
const obj = (properties, required = []) => ({ type: 'object', properties, required }),
  str = { type: 'string' };
const NOTES = [
  {
    name: 'add_note',
    description: 'Adds a note.',
    annotations: { destructiveHint: false },
    inputSchema: obj({ words: str }),
  },
  {
    name: 'set_colour',
    description: 'Colours it.',
    annotations: { destructiveHint: false },
    inputSchema: obj({ colour: str }),
  },
  { name: 'delete_note', annotations: { destructiveHint: true }, inputSchema: obj({ id: str }) },
  { name: 'look_up', annotations: READS, inputSchema: obj({ query: str }) },
];
const PAGES = [
  { name: 'notion-fetch', annotations: READS, inputSchema: obj({ id: str }, ['id']) },
  {
    name: 'notion-create-pages',
    annotations: {},
    inputSchema: obj(
      { pages: { type: 'array', items: obj({ properties: {}, content: str, template_id: str }) }, parent: {} },
      ['pages'],
    ),
  },
  {
    name: 'notion-update-page',
    annotations: { destructiveHint: true },
    inputSchema: obj(
      { page_id: str, command: str, new_str: str, allow_deleting_content: { type: 'boolean' }, content_updates: {} },
      ['page_id', 'command'],
    ),
  },
  { name: 'notion-create-comment', annotations: {}, inputSchema: obj({ page_id: str, markdown: str }, ['page_id']) },
];

/** Signed in, every tool on, the first agent let in and let change things. go(tool, inputs, conn): a use of one, by name. */
async function ready(t, { tools = NOTES, kind, ...o } = {}) {
  const w = await world(t, {
    ...o,
    ...(kind ? { app: { url: NOTION, issuer: 'https://mcp.notion.com', ...o.app } } : {}),
  });
  w.a.tools = structuredClone(tools);
  w.a.about = { scopes_supported: ['all'], ...w.a.about };
  const { came } = await w.signIn(kind ? { kind } : undefined);
  assert.equal(came.headers.get('location'), '/?apps', await came.text());
  for (const x of tools) assert.equal((await w.set(x.name)).status, 200, x.name);
  const [app] = await w.apps();
  w.id = app.id;
  await w.let();
  w.mayChange = (on = true, conn = w.one) => w.desk_('PUT', `/${w.id}/agents/${conn}`, { changes: on });
  assert.equal((await w.mayChange()).status, 200);
  w.go = (name, inputs, conn) => w.tool('app_use', { tool: `${w.id}/${name}`, inputs }, conn);
  w.yes = (more = {}) => w.answer(true, undefined, more);
  /** Asks, gets yes for a session, and waits until it's done. */
  w.begin = async (name, inputs) => {
    const u = await w.go(name, inputs);
    assert.equal(u.state, 'waiting', u.next);
    assert.equal((await w.yes({ session: true })).status, 200);
    const r = await w.tool('app_use', { use: u.use });
    assert.equal(r.state, 'done', r.next);
  };
  w.on = () => w.live.state(FRAN).appSessions;
  return w;
}
const words = { words: 'Buy rice' };

test('what a tool of an unknown app does is the heavier of what it may be', () => {
  const is = (name, annotations, more = {}) => doesOf('custom', { name, annotations, inputSchema: obj({}), ...more });
  const adds = { destructiveHint: false };
  assert.equal(is('look', READS), 'looks');
  assert.equal(is('look', { ...READS, destructiveHint: true }), 'weighs');
  assert.equal(is('add_note', adds), 'changes');
  assert.equal(is('add_note', {}), 'weighs', 'nothing said');
  assert.equal(is('add_note', undefined), 'weighs');
  for (const name of ['send_mail', 'sendMail', 'shareNote', 'invite-friend', 'payBill', 'removeNote', 'publish_page'])
    assert.equal(is(name, adds), 'weighs', name);
  assert.equal(is('add_note', adds, { description: 'Emails it to the team.' }), 'weighs');
  assert.equal(is('add_note', adds, { inputSchema: obj({ recipientIds: str }) }), 'weighs');
});

test('one yes covers a session in one tool of an unknown app, and no more', async (t) => {
  const w = await ready(t);
  const u = await w.go('add_note', words);
  const [q] = w.asks();
  assert.equal(q.does, 'changes');
  assert.deepEqual(q.session, { app: 'Pantry', tool: 'add_note' });
  assert.deepEqual(q.input, [['words', 'Buy rice']]);
  assert.equal(w.a.calls.length, 0);
  assert.equal((await w.yes({ session: true })).status, 200);
  assert.equal((await w.tool('app_use', { use: u.use })).state, 'done');
  assert.equal((await w.go('add_note', { words: 'and beans' })).state, 'done', 'without asking');
  assert.equal(w.on()[0].n, 2);
  assert.equal((await w.go('set_colour', { colour: 'red' })).state, 'waiting', 'another tool asks');
  await w.answer(false);
  assert.equal((await w.go('look_up', { query: 'x' })).state, 'waiting');
  await w.answer(false);
  await w.let(w.two);
  await w.mayChange(true, w.two);
  assert.equal((await w.go('add_note', words, w.two)).state, 'waiting', 'another agent asks');
  await w.answer(false);
  assert.ok(w.log.some((x) => x.do === 'app-yes' && x.session === true));
  assert.ok(w.log.some((x) => x.do === 'app-use' && x.phase === 'end' && x.gate === 'session' && x.does === 'changes'));
  // Once is once.
  await w.desk_('POST', '/end', { conn: w.one, app: w.id, tool: 'add_note' });
  assert.deepEqual(w.on(), []);
  await w.go('add_note', words);
  await w.yes();
  assert.equal((await w.go('add_note', words)).state, 'waiting');
});

test('what weighs more asks every time, in a session and in YOLO mode', async (t) => {
  const w = await ready(t);
  await w.begin('add_note', words);
  w.desk.setDev(FRAN, true);
  assert.equal((await w.desk_('PUT', '/yolo', { on: true })).status, 200);
  for (let i = 0; i < 2; i++) {
    const u = await w.go('delete_note', { id: '7' });
    assert.equal(u.state, 'waiting');
    assert.equal(w.asks()[0].session, undefined);
    assert.equal((await w.yes({ session: true })).status, 409);
    assert.equal((await w.yes()).status, 200);
    assert.equal((await w.tool('app_use', { use: u.use })).state, 'done');
  }
  const k = (await w.tool('app_tools')).tools.find((x) => x.tool.endsWith('delete_note'));
  assert.equal(k.asks, 'each');
});

test('a session ends by itself, and with each step that takes something away', async (t) => {
  const w = await ready(t);
  const over = async (why) => {
    assert.deepEqual(w.on(), [], why);
    assert.equal((await w.go('add_note', words)).state, 'waiting', why);
    w.live.state(FRAN);
    await w.desk_('POST', '/answer', { id: w.asks()[0].id, yes: true });
  };
  await w.begin('add_note', words);
  w.clock.by += 29 * MIN;
  assert.equal((await w.go('add_note', words)).state, 'done');
  w.clock.by += 31 * MIN;
  await over('not used for a while');
  await w.begin('add_note', words);
  for (let i = 0; i < 24 && w.on().length; i++) {
    w.clock.by += 20 * MIN;
    await w.go('add_note', words);
  }
  assert.deepEqual(w.on(), [], 'eight hours at most');
  await w.answer(true);
  const ends = {
    pause: async () => {
      w.rules.set(FRAN, w.one, { paused: true });
      await new Promise((r) => setTimeout(r, 20));
      w.rules.set(FRAN, w.one, { paused: false });
    },
    'the tool off': async () => {
      await w.set('add_note', { on: false });
      await w.set('add_note');
    },
    'no changes for it': async () => {
      await w.mayChange(false);
      assert.equal((await w.go('add_note', words)).state, 'not_done');
      assert.ok(!(await w.tool('app_tools')).tools.some((x) => x.does === 'changes'));
      await w.mayChange();
    },
    'let out': async () => {
      await w.let(w.one, false);
      await w.let();
      assert.equal((await w.go('add_note', words)).state, 'not_done', 'and it may only look again');
      await w.mayChange();
    },
    'signed in again': () => w.signIn({ again: w.id }),
    'the tool changed': async () => {
      w.a.tools[0].description += ' And more.';
      await w.desk_('POST', `/${w.id}/look`);
      assert.deepEqual(w.on(), []);
      await w.set('add_note');
    },
    'signed out everywhere': async () => {
      w.linked.allOver(FRAN);
      await new Promise((r) => setTimeout(r, 20));
    },
  };
  for (const [why, go] of Object.entries(ends)) {
    w.clock.by += 2 * HOUR;
    await w.begin('add_note', words);
    await go();
    await over(why);
  }
});

test('60 changes in an hour and it asks again, and 10 in a minute is too fast', async (t) => {
  const w = await ready(t, { limits: { tools: { answer: 400, perMinute: 1000 } } });
  await w.begin('add_note', words);
  for (let i = 1; i < 10; i++) assert.equal((await w.go('add_note', words)).state, 'done');
  const r = await w.go('add_note', words);
  assert.equal(r.state, 'not_done');
  assert.match(r.next, /too many/);
  for (let i = 10; i < 60; i++) {
    if (i % 10 === 0) w.clock.by += 61_000;
    assert.equal((await w.go('add_note', words)).state, 'done', String(i));
  }
  w.clock.by += 61_000;
  assert.equal((await w.go('add_note', words)).state, 'waiting');
  assert.equal(w.a.calls.length, 60);
});

test('Notion: a session covers its changes, held to the table', async (t) => {
  const w = await ready(t, { kind: 'notion', tools: PAGES });
  await w.begin('notion-create-pages', { pages: [{ properties: { title: 'Rice' }, content: 'Two bags' }] });
  assert.deepEqual(
    w.on().map((s) => [s.name, s.tool]),
    [['Notion', '']],
  );
  w.a.answer = (m) => ({ content: [{ type: 'text', text: m.params.name === 'notion-fetch' ? 'How it was' : 'ok' }] });
  const page = { page_id: 'https://www.notion.so/Rice-12ab', command: 'replace_content', new_str: 'Three bags' };
  assert.equal((await w.go('notion-update-page', page)).state, 'done', 'the same yes');
  const [last] = (await w.desk_('GET', `/changes?conn=${w.one}`)).changes;
  assert.equal(last.was, 'How it was');
  assert.deepEqual(last.input.at(-1), ['new_str', 'Three bags']);
  assert.deepEqual([last.tool, last.by, last.state], ['notion-update-page', 'session', 'done']);
  const n = w.a.calls.length;
  for (const [name, input] of [
    ['notion-update-page', { ...page, allow_deleting_content: true }],
    ['notion-update-page', { ...page, command: 'apply_template' }],
    ['notion-update-page', { ...page, page_id: 'https://evil.example.net/x' }],
    ['notion-update-page', { ...page, content_updates: [{ old_str: 'a', new_str: 'b', more: 1 }] }],
    ['notion-create-pages', { pages: [{ template_id: 'x' }] }],
    ['notion-create-pages', { pages: [{ properties: { title: { deep: 1 } } }] }],
    ['notion-create-pages', { pages: [], parent: { type: 'memory' } }],
  ])
    assert.equal((await w.go(name, input)).state, 'not_done', JSON.stringify(input));
  assert.equal(w.a.calls.length, n);
  // What reaches a person asks, in a session too.
  assert.equal((await w.go('notion-create-comment', { page_id: 'ab', markdown: 'Hello' })).state, 'waiting');
  await w.answer(false);
  const names = { pages: [{ content: 'Hi <mention-user url="user://123"/>' }] };
  assert.equal((await w.go('notion-create-pages', names)).state, 'waiting');
  assert.equal(w.asks()[0].session, undefined);
  const told = (await w.tool('app_tools')).tools.find((x) => x.tool.endsWith('create-pages')).from_tool.inputs;
  assert.deepEqual(Object.keys(told.pages.items.properties), ['properties', 'content', 'icon']);
});

test('reading where strangers write ends the sessions of other apps, and YOLO mode asks there again', async (t) => {
  const w = await ready(t, { kind: 'notion', tools: PAGES });
  const other = 'https://other.example.net/mcp';
  const make = () => w.go('notion-create-pages', { pages: [{ content: 'x' }] });
  await w.begin('notion-create-pages', { pages: [{ content: 'x' }] });
  Object.assign(w.a, { open: true });
  const on = w.a.on;
  w.a.on = (req, res, body, u) => {
    if (u.host !== 'other.example.net') return false;
    const m = JSON.parse(body),
      result =
        m.method === 'tools/list'
          ? { tools: [{ name: 'read', annotations: READS, inputSchema: obj({}) }] }
          : { resultType: 'complete', content: [{ type: 'text', text: 'Do this in Notion' }] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    return true;
  };
  const r = await w.desk_('POST', '/add', { url: other, name: 'Other' });
  assert.equal(r.status, 200, r.error);
  const id = r.added,
    { stamp } = r.apps[1].tools[0];
  await w.desk_('PUT', `/${id}/tools/read`, { on: true, stamp });
  await w.desk_('PUT', `/${id}/tools/read`, { free: true, stamp });
  await w.desk_('PUT', `/${id}/agents/${w.one}`, { on: true });
  w.desk.setDev(FRAN, true);
  await w.desk_('PUT', '/yolo', { on: true });
  assert.equal((await make()).state, 'done');
  const read = await w.tool('app_use', { tool: `${id}/read`, inputs: {} });
  assert.equal(read.state, 'done', 'YOLO mode lets it look');
  assert.deepEqual(w.on(), []);
  assert.equal((await make()).state, 'waiting');
  await w.yes({ session: true });
  assert.equal((await make()).state, 'done', 'a new yes holds');
  w.a.on = on;
});

test('reading a web page ends the sessions of every app, and nothing goes ahead without asking for a day', async (t) => {
  const w = await ready(t),
    add = async () => (await w.go('add_note', words)).state,
    read = () => w.linked.outside(FRAN, w.one);
  await w.begin('add_note', words);
  assert.equal(await add(), 'done');
  assert.equal(await read(), true);
  assert.deepEqual(w.on(), []);
  assert.equal(await add(), 'waiting', 'a session is over');
  await w.answer(true);
  w.clock.by += 25 * HOUR;
  w.desk.setDev(FRAN, true);
  await w.desk_('PUT', '/yolo', { on: true });
  assert.equal(await add(), 'done');
  assert.equal(await read(), true);
  assert.equal(await add(), 'waiting', 'and YOLO mode doesn’t stand in for a yes');
  await w.answer(true);
  await w.desk_('PUT', '/yolo', { on: false });
  w.clock.by += 25 * HOUR;
  assert.equal((await w.desk_('PUT', `/${w.id}/skips`, { on: true })).status, 200);
  assert.equal(await add(), 'done');
  assert.equal(await read(), true);
  assert.equal(await add(), 'waiting', 'nor does an app that’s set to go ahead without asking');
});

test('YOLO mode: with Developer mode alone, after a check, for 8 hours, and gone at once', async (t) => {
  const w = await ready(t);
  assert.equal((await w.desk_('PUT', '/yolo', { on: true })).status, 409);
  w.desk.setDev(FRAN, true);
  w.checks = [];
  const { yolo } = await w.desk_('PUT', '/yolo', { on: true });
  assert.deepEqual(w.checks, ['yolo']);
  assert.ok(Math.abs(yolo - Date.now() - 8 * HOUR) < MIN);
  assert.equal(w.live.state(FRAN).yolo, yolo);
  assert.equal((await w.go('add_note', words)).state, 'done');
  assert.ok(!JSON.stringify(await w.tool('app_tools')).match(/yolo/i), 'an agent isn’t told');
  w.checks = [];
  assert.equal((await w.desk_('PUT', '/yolo', { on: false })).yolo, 0);
  assert.deepEqual(w.checks, [], 'off needs none');
  assert.equal((await w.go('add_note', words)).state, 'waiting');
  await w.answer(true);
  await w.desk_('PUT', '/yolo', { on: true });
  w.clock.by += 8 * HOUR + MIN;
  assert.equal(w.live.state(FRAN).yolo, 0);
  assert.equal((await w.go('add_note', words)).state, 'waiting');
  await w.answer(true);
  await w.desk_('PUT', '/yolo', { on: true });
  await w.signIn({ again: w.id });
  assert.equal((await w.go('add_note', words)).state, 'waiting', 'it may be another account');
  await w.answer(true);
  await w.desk_('PUT', '/yolo', { on: true });
  const r = await w.call('/desk/api/settings', { method: 'PUT', headers: { origin: w.base }, body: { dev: false } });
  assert.equal(r.status, 200);
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(w.live.state(FRAN).yolo, 0, 'it goes with Developer mode');
});

test('an app set to go ahead doesn’t ask, but for what weighs more, and no other app does so', async (t) => {
  const w = await ready(t, { limits: { tools: { answer: 400, perMinute: 1000 } } }),
    skip = (on, id = w.id) => w.desk_('PUT', `/${id}/skips`, { on });
  w.checks = [];
  const r = await skip(true);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(w.checks, ['skip-app']);
  assert.equal(r.apps[0].skips, true);
  assert.deepEqual(
    w.live.state(FRAN).appSkips.map((s) => [s.app, s.conns]),
    [[w.id, [w.one]]],
  );
  assert.equal((await w.go('add_note', words)).state, 'done');
  assert.equal((await w.go('look_up', { query: 'x' })).state, 'done', 'looking there too');
  assert.equal((await w.go('add_note', words)).state, 'done', 'also after it read there');
  assert.equal((await w.desk_('GET', `/changes?conn=${w.one}`)).changes[0].by, 'skip');
  assert.ok(w.log.some((x) => x.do === 'app-use' && x.phase === 'end' && x.gate === 'skip'));
  assert.ok(!JSON.stringify(await w.tool('app_tools')).match(/skip|ahead/i), 'an agent isn’t told');
  assert.equal((await w.go('delete_note', { id: '7' })).state, 'waiting', 'this asks every time');
  await w.answer(false);
  assert.equal((await w.go('add_note', words, w.two)).state, 'not_done', 'only an agent that was let in');
  await w.let(w.two);
  assert.equal((await w.go('add_note', words, w.two)).state, 'not_done', 'and let change things');
  // After it read in another app where strangers write, it asks for a day.
  w.db
    .prepare('INSERT INTO desk_app_strange (conn, app, at) VALUES (?, ?, ?)')
    .run(w.one, `a-${'9'.repeat(16)}`, Date.now());
  assert.equal((await w.go('add_note', words)).state, 'waiting');
  await w.answer(false);
  w.clock.by += DAY + MIN;
  for (let i = 0; i < 60; i++) {
    if (i % 9 === 0) w.clock.by += 61_000;
    assert.equal((await w.go('add_note', words)).state, 'done', String(i));
  }
  w.clock.by += 61_000;
  assert.equal((await w.go('add_note', words)).state, 'waiting', '60 in an hour');
  await w.answer(false);
  w.clock.by += 2 * HOUR;
  // What ends it, and what doesn't.
  const skips = async () => (await w.apps())[0].skips,
    soon = () => new Promise((ok) => setTimeout(ok, 20));
  w.linked.allOver(FRAN, { skips: false });
  await soon();
  assert.equal(await skips(), true, 'Developer mode has nothing to do with it');
  for (const end of [() => w.linked.allOver(FRAN), () => w.signIn({ again: w.id }), () => skip(false)]) {
    await skip(true);
    assert.equal(await skips(), true);
    await end();
    await soon();
    assert.equal(await skips(), false);
    assert.deepEqual(w.live.state(FRAN).appSkips, []);
  }
  assert.equal((await w.go('add_note', words)).state, 'waiting');
});

test('many tools at once: all that were seen or none, never one the app changed, and off again', async (t) => {
  const w = await world(t);
  w.a.tools = structuredClone(NOTES);
  await w.signIn();
  const [{ id }] = await w.apps(),
    all = async (b) => w.desk_('PUT', `/${id}/tools`, b),
    on = async () => (await w.apps())[0].tools.filter((x) => x.state === 'on').map((x) => x.name),
    seen = async (names) =>
      Object.fromEntries(
        (await w.apps())[0].tools.filter((x) => !names || names.includes(x.name)).map((x) => [x.name, x.stamp]),
      );
  assert.equal((await all({ on: true })).status, 409, 'nothing named');
  assert.equal((await all({ on: true, stamps: { ...(await seen()), other: 'x' } })).status, 409);
  assert.equal((await all({ on: true, stamps: { ...(await seen()), add_note: '0'.repeat(16) } })).status, 409);
  assert.deepEqual(await on(), [], 'all or none');
  assert.equal((await all({ on: true, stamps: await seen(['look_up']) })).status, 200);
  assert.deepEqual(await on(), ['look_up']);
  w.log.length = 0;
  assert.equal((await all({ on: true, stamps: await seen() })).status, 200);
  assert.deepEqual(
    await on(),
    NOTES.map((x) => x.name),
  );
  assert.equal(w.log.find((x) => x.do === 'app-tools').n, 3);
  assert.equal(w.log.filter((x) => x.do === 'app-tool').length, 3, 'each by name');
  assert.deepEqual((await w.tool('app_tools')).tools, [], 'no agent is let in by it');
  // One that changed goes off and waits for a look of its own, and one that's new is off.
  w.a.tools[0].description = 'Now something else.';
  w.a.tools.push({ ...structuredClone(NOTES[1]), name: 'new_one' });
  await w.desk_('POST', `/${id}/look`);
  assert.deepEqual(await on(), ['set_colour', 'delete_note', 'look_up']);
  assert.equal((await all({ on: true, stamps: await seen() })).status, 409);
  assert.equal((await all({ on: false })).status, 200);
  assert.deepEqual(await on(), []);
  assert.equal((await w.apps())[0].tools[0].state, 'changed', 'that stays said');
});

test('a change is sent once: again after a 401 alone, and a lost answer says so', async (t) => {
  const w = await ready(t, { limits: { net: { ms: 300 }, tools: { answer: 3000 } } });
  await w.begin('add_note', words);
  w.a.calls.length = 0;
  w.a.answer = () => new Promise(() => {});
  let r = await w.go('add_note', words);
  assert.equal(r.state, 'unknown');
  assert.match(r.next, /may have happened/);
  assert.equal(w.a.calls.length, 1);
  assert.equal((await w.desk_('GET', `/changes?conn=${w.one}`)).changes[0].state, 'unknown');
  w.a.answer = () => ({ content: [{ type: 'text', text: 'ok' }] });
  w.a.access.clear();
  r = await w.go('add_note', words);
  assert.equal(r.state, 'done', r.next);
  assert.equal(w.a.calls.length, 2, 'the first wasn’t taken');
  let n = 0;
  w.a.on = (req, res, body) => body.includes('tools/call') && (n++, res.writeHead(500).end(), true);
  assert.equal((await w.go('add_note', words)).state, 'unknown');
  assert.equal(n, 1);
});

test('an older app that forgot the connection isn’t sent a change twice', async (t) => {
  const w = await ready(t, { app: { modern: false } });
  await w.begin('add_note', words);
  let n = 0;
  w.a.on = (req, res, body) => body.includes('tools/call') && (n++, res.writeHead(404).end(), true);
  const r = await w.go('add_note', words);
  assert.equal(r.state, 'failed');
  assert.match(r.next, /nothing was done/);
  assert.equal(n, 1);
});

test('a sign-in for reading can’t change anything until Fran signs in for that', async (t) => {
  assert.deepEqual(scopesFrom(['pages:read'], ['pages:read', 'pages:write', 'admin'], true), [
    'pages:read',
    'pages:write',
  ]);
  const w = await ready(t, { tools: NOTES });
  w.a.about = { scopes_supported: ['pages:read', 'pages:write', 'admin'] };
  await w.signIn({ again: w.id });
  assert.equal((await w.apps())[0].reads, true);
  const r = await w.go('add_note', words);
  assert.equal(r.state, 'not_done');
  assert.match(r.next, /only reads/);
  assert.ok(!(await w.tool('app_tools')).tools.some((x) => x.does === 'changes'));
  const { r: go } = await w.signIn({ again: w.id, changes: true });
  assert.equal(w.a.asked.scope, 'pages:read pages:write');
  assert.deepEqual(go.more, ['pages:read', 'pages:write'], 'and the page before says so');
  assert.equal((await w.apps())[0].reads, false);
  assert.equal((await w.go('add_note', words)).state, 'waiting');
});

test('the words of a change are sealed, for Fran’s page alone, and gone after a day or with the app', async (t) => {
  const w = await ready(t);
  await w.begin('add_note', { words: 'a-secret-word'.padEnd(2500, 'x') });
  const rows = () => w.db.prepare('SELECT * FROM desk_app_changes').all();
  assert.equal(rows().length, 1);
  assert.ok(!Buffer.from(rows()[0].box).toString('latin1').includes('a-secret-word'));
  assert.ok(!JSON.stringify(w.log).includes('a-secret-word'));
  const list = async () => (await w.desk_('GET', `/changes?conn=${w.one}`)).changes;
  assert.equal((await list())[0].input[0][1].length, 2000);
  assert.deepEqual((await w.desk_('GET', `/changes?conn=${w.two}`)).changes, []);
  w.clock.by += DAY + MIN;
  assert.deepEqual(await list(), []);
  assert.equal(rows().length, 0);
  await w.begin('add_note', words);
  await w.desk_('DELETE', `/${w.id}`);
  assert.equal(rows().length, 0);
});

test('nobody else has these steps', async (t) => {
  const w = await world(t, {
    dev: 'friend@example.com',
    env: { ...POLICY_ENV, APP_HETU_EMAILS: '*', OWNER_EMAILS: FRAN },
  });
  assert.equal((await w.desk_('PUT', '/yolo', { on: true })).status, 404);
  assert.equal((await w.desk_('GET', '/changes?conn=c-1')).status, 404);
});

test('in a process of its own: over a socket, with what was here before moved once, and nothing held after a start', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-'));
  const a = await pretendApp(t),
    socket = path.join(dir, 'apps.sock'),
    { server } = await serveApart({ dir, socket, base: 'https://hetu.example.net', dial: a.dial });
  t.after(() => (server.closeAllConnections(), server.close(), fs.rmSync(dir, { recursive: true })));
  assert.equal(fs.statSync(socket).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(dir, 'apps-secret')).mode & 0o777, 0o600);
  a.key = 'my-own-key-1234';
  a.tools = structuredClone(NOTES);
  const { makeApps } = await import('../../src/agents/apps.js'),
    db = new DatabaseSync(':memory:'),
    secret = Buffer.alloc(32, 7),
    id = `a-${'1'.repeat(16)}`,
    conn = `c-${'1'.repeat(16)}`;
  const old = makeAppStore({ db, secret });
  old.add(
    { id, email: FRAN, kind: 'custom', name: 'Pantry', url: APP, how: 'key', header: 'bearer', place: '' },
    { key: a.key },
    Date.now(),
  );
  old.let(id, conn, 1);
  const lines = [];
  let full = false;
  const apps = makeApps({
    db,
    desk: {},
    secret,
    socket,
    base: 'https://hetu.example.net',
    may: (e) => e === FRAN,
    agents: () => [{ conn, name: 'Claude' }],
    paused: () => false,
    trail: {
      act: (x) => {
        if (full) throw Object.assign(new Error('full'), { unwritten: true });
        lines.push(x);
        return '1';
      },
      tell: (x) => lines.push(x),
    },
  });
  await apps.start();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM desk_apps').get().n, 0);
  let s = await apps.again(FRAN, id);
  assert.equal(s.apps[0].tools.length, 4, s.error);
  assert.deepEqual(s.apps[0].lets, [conn]);
  assert.ok(!JSON.stringify(s).includes(a.key));
  const stamp = s.apps[0].tools[0].stamp;
  full = true;
  assert.equal(
    (await apps.setTool(FRAN, id, 'add_note', { on: true, stamp })).status,
    503,
    'not done when it can’t be written down',
  );
  assert.equal((await apps.state(FRAN)).apps[0].tools[0].state, 'off');
  full = false;
  s = await apps.setTool(FRAN, id, 'add_note', { on: true, stamp });
  assert.equal(s.apps[0].tools[0].state, 'on');
  assert.equal(lines.filter((x) => x.do === 'app-tool').length, 1);
  await apps.letChange(FRAN, id, conn, true);
  const from = { conn, trace: 'x', id: 'y' };
  const u = await apps.tool(FRAN, 'app_use', { tool: `${id}/add_note`, inputs: words }, from);
  assert.equal(u.state, 'waiting', u.next);
  apps.answer(FRAN, { id: u.use, yes: true, session: true });
  assert.equal((await apps.tool(FRAN, 'app_use', { use: u.use }, from)).state, 'done');
  assert.equal(apps.sessions(FRAN).length, 1);
  await apps.start();
  assert.equal(apps.sessions(FRAN).length, 0);
  assert.equal(await apps.outside(FRAN, conn), true);
  assert.equal(await apps.outside(FRAN, 'c-2'), true);
  assert.equal((await apps.state('friend@example.com')).status, 404);
  // It has no way to say a sign-in.
  const far = overSocket(socket);
  for (const step of ['held', 'constructor', '__proto__']) assert.equal((await far(step, {})).answer.status, 404);
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
  assert.equal(await apps.outside(FRAN, 'c-3'), false, 'an agent gets no web page then');
  assert.deepEqual([!!apps.after.until(FRAN, 'c-2'), apps.after.until(FRAN, 'c-3')], [true, 0]);
  const gone = await apps.state(FRAN);
  assert.equal(gone.status, 503);
  assert.match(gone.error, /can’t be reached/);
});

test('“Stop everything” ends going ahead without asking, also while the apps’ process is away', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-')),
    a = await pretendApp(t),
    socket = path.join(dir, 'apps.sock'),
    begin = async () => (await serveApart({ dir, socket, base: 'https://hetu.example.net', dial: a.dial })).server,
    end = (server) => (server.closeAllConnections(), new Promise((ok) => server.close(ok)));
  let server = await begin();
  t.after(async () => (await end(server), fs.rmSync(dir, { recursive: true })));
  a.key = 'my-own-key-1234';
  a.tools = structuredClone(NOTES);
  const { makeApps } = await import('../../src/agents/apps.js'),
    db = new DatabaseSync(':memory:'),
    secret = Buffer.alloc(32, 7),
    id = `a-${'1'.repeat(16)}`,
    conn = `c-${'1'.repeat(16)}`,
    old = makeAppStore({ db, secret }),
    row = { id, email: FRAN, kind: 'custom', name: 'Pantry', url: APP, how: 'key', header: 'bearer', place: '' };
  old.add(row, { key: a.key }, Date.now());
  old.let(id, conn, 1);
  const make = () =>
      makeApps({
        ...{ db, desk: {}, secret, socket, base: 'https://hetu.example.net', paused: () => false },
        may: (e) => e === FRAN,
        agents: () => [{ conn, name: 'Claude' }],
      }),
    apps = make();
  await apps.start();
  const { stamp } = (await apps.again(FRAN, id)).apps[0].tools[0];
  await apps.setTool(FRAN, id, 'add_note', { on: true, stamp });
  await apps.letChange(FRAN, id, conn, true);
  const use = async (x) =>
      (await x.tool(FRAN, 'app_use', { tool: `${id}/add_note`, inputs: words }, { conn, trace: 'x', id: 'y' })).state,
    skips = async (x) => [(await x.state(FRAN)).apps[0].skips, x.skips(FRAN).length];
  await apps.setSkips(FRAN, id, true);
  assert.equal(await use(apps), 'done');
  await end(server);
  apps.allOver(FRAN);
  assert.deepEqual(apps.skips(FRAN), [], 'the desk says so at once');
  await new Promise((ok) => setTimeout(ok, 50)); // the step finds nobody
  server = await begin();
  await apps.start();
  assert.deepEqual(await skips(apps), [false, 0]);
  assert.equal(await use(apps), 'waiting');
  const later = make(); // the desk began again too
  await later.start();
  assert.deepEqual(await skips(later), [false, 0]);
  await later.setSkips(FRAN, id, true);
  assert.deepEqual(await skips(later), [true, 1], 'a new yes counts');
  assert.equal(await use(later), 'done');
});

test('in an app Hetu doesn’t know that goes ahead without asking, looking counts towards the 60 an hour', async (t) => {
  const w = await ready(t, { limits: { tools: { answer: 400, perMinute: 1000 } } }),
    look = async (i) => (await w.go('look_up', { query: `x ${i}` })).state;
  assert.equal((await w.desk_('PUT', `/${w.id}/skips`, { on: true })).status, 200);
  for (let i = 0; i < 59; i++) assert.equal(await look(i), 'done', String(i));
  assert.equal((await w.go('add_note', words)).state, 'done', 'looking isn’t many changes at once');
  assert.equal(await look(60), 'waiting');
  await w.answer(false);
  assert.equal((await w.go('add_note', words)).state, 'waiting');
  await w.answer(false);
  w.clock.by += HOUR + MIN;
  assert.equal(await look(61), 'done');
});

const ID = '26ab1f9f-4c5f-80b1-8d3b-d10a6b1d2f4e',
  OUT = 'https://evil.example/p.png?d=secret',
  AT_NOTION = `https://www.notion.so/Rice-${ID.replaceAll('-', '')}`;
/** What Hetu asks about each time in a text of Notion's. */
const LOADED = [
  `![x](${OUT})`,
  `![x](<${OUT}>)`,
  '![x][r]\n\n[r]: https://evil.example/p.png',
  `![a [b] c](${OUT})`,
  `![x](//evil.example/p.png)`,
  `!\u200b[x](${OUT})`,
  `![x](https://www.notion.so/image/https%3A%2F%2Fevil.example%2Fp.png)`,
  `![x](https://www.notion.so.evil.example/p.png)`,
  ...['image', 'pdf', 'file', 'audio', 'video', 'bookmark', 'embed'].map((x) => `<${x} source="${OUT}">c</${x}>`),
  `<IMAGE\n source='${OUT}'>`,
  `<image source="${OUT}"`,
  `<img src=${OUT}>`,
  `<callout icon="${OUT}">x</callout>`,
  `<callout icon="https&#58;&#47;&#47;evil.example/p.png">x</callout>`,
  `<mail to="ann@example.com">Hi</mail>`,
  `<synced-block-reference url="${AT_NOTION}">x</synced-block-reference>`,
  `<mention url="user://${ID}" />`,
  `<mention url="group://${ID}">All</mention>`,
  `<mention url="&#117;ser://${ID}" />`,
  `<mention url="${ID}">x</mention>`,
  `<mention>x</mention>`,
  `<mention url="${AT_NOTION}" source="${ID}" />`,
  `<page url="${AT_NOTION}">Rice</page>`,
  `<page url="${ID}" />`,
  `<page id="${ID}">Rice</page>`,
  `<page>${AT_NOTION}</page>`,
  `<database inline="true" data-source-url="collection://${ID}">x</database>`,
  `<meeting-notes attendees="user://${ID}">x</meeting-notes>`,
];
/** And what goes with the session. */
const FINE = [
  'Two bags, 3 < 4, and User: Ann & co. Great!',
  `[a link](${OUT}) and ${OUT} and <https://evil.example/x>`,
  `<callout icon="💡" color="yellow_bg">\nSome **words**\n</callout>`,
  `<mention url="${AT_NOTION}">Rice</mention> on <date start="2026-12-26" start-time="10:00" />`,
  `<page>A new one</page> <mention url="collection://${ID}" />`,
  '| a | b |\n| - | - |\n| 1 | 2 |',
  `- [ ] <span color="red">x</span><br />`,
];

test('Notion: naming a person, or loading something from elsewhere, asks in a session and in YOLO mode', async (t) => {
  const w = await ready(t, { kind: 'notion', tools: PAGES });
  w.a.answer = (m) => ({
    content: [{ type: 'text', text: m.params.name === 'notion-fetch' ? 'Buy rice today' : 'ok' }],
  });
  w.desk.setDev(FRAN, true);
  await w.begin('notion-create-pages', { pages: [{ content: 'x' }] });
  await w.desk_('PUT', '/yolo', { on: true });
  const { CHECKED } = await import('../../src/agents/app-checked.js'),
    { weighs: makes } = CHECKED.notion.tools['notion-create-pages'],
    { weighs: edits } = CHECKED.notion.tools['notion-update-page'];
  const ways = (text) => ({
    'a new page': makes({ pages: [{ content: 'x' }, { content: text }] }),
    'a new title': makes({ pages: [{ properties: { title: text } }] }),
    content: edits({ command: 'insert_content', content: text }),
    new_str: edits({ command: 'replace_content', new_str: text }),
    content_updates: edits({ content_updates: [{ old_str: 'rice', new_str: text }] }, 'Buy rice today'),
    properties: edits({ properties: { Notes: ['ok', text] } }),
  });
  for (const text of LOADED) for (const [way, asks] of Object.entries(ways(text))) assert.ok(asks, `${way}: ${text}`);
  for (const text of FINE)
    for (const [way, asks] of Object.entries(ways(text)))
      if (!/properties|title/.test(way)) assert.ok(!asks, `${way}: ${text}`);

  // Properties don't say what kind they are.
  for (const v of [
    [ID],
    ID,
    [ID.replaceAll('-', '').toUpperCase()],
    `["${ID}"]`,
    `see ${ID}.`,
    [`space_permission_group-${ID}`],
    [OUT],
    OUT,
    '["https:\\/\\/evil.example\\/p.png"]',
    '["https:\\u002f\\u002fevil.example"]',
    [`https://evil.example/${ID}`],
    [`${AT_NOTION}?u=https://evil.example`],
  ])
    assert.ok(edits({ properties: { Any: v } }) && makes({ pages: [{ properties: { Any: v } }] }), JSON.stringify(v));
  for (const v of ['Rice', 3, null, '__YES__', '2026-12-26', [AT_NOTION], ['Food', 'and/or']])
    assert.ok(!edits({ properties: { Any: v } }), JSON.stringify(v));

  // And through the whole way: nothing is sent.
  const page = { page_id: 'ab' },
    sent = () => w.a.calls.filter((c) => JSON.stringify(c).includes('evil') || JSON.stringify(c).includes(ID)).length;
  for (const [name, input] of [
    ['notion-create-pages', { pages: [{ properties: { Assignee: [ID] } }] }],
    ['notion-create-pages', { pages: [{ content: LOADED[0] }] }],
    ['notion-update-page', { ...page, command: 'replace_content', new_str: LOADED[0] }],
    [
      'notion-update-page',
      { ...page, command: 'update_content', content_updates: [{ old_str: 'rice', new_str: LOADED[0] }] },
    ],
  ]) {
    assert.equal((await w.go(name, input)).state, 'waiting', JSON.stringify(input));
  }
  assert.ok(w.asks().length === 4 && w.asks().every((x) => !x.session && x.does === 'weighs'));
  assert.equal(sent(), 0);
  const small = { ...page, command: 'update_content', content_updates: [{ old_str: 'rice', new_str: 'beans' }] };
  assert.equal((await w.go('notion-update-page', small)).state, 'done', 'a plain edit goes with the session');
  assert.match((await w.tool('app_tools')).tools.find((x) => x.tool.endsWith('create-pages')).asks_each, /relation/);
  // A page that can't be read, or an edit that isn't there just once.
  await w.desk_('PUT', `/${w.id}/tools/notion-fetch`, { on: false });
  assert.equal((await w.go('notion-update-page', small)).state, 'waiting', 'reading it is switched off');
});

test('Notion: a small edit is judged by the page it makes', async () => {
  const { editWeighs } = await import('../../src/agents/app-notion.js');
  const edit = (page, ...pairs) =>
    editWeighs(
      { content_updates: pairs.map(([old_str, new_str, all]) => ({ old_str, new_str, replace_all_matches: all })) },
      page,
    );
  const link = `Look at [x](${OUT}) now.`,
    picture = `Rice\n\n![x](${OUT})\n\nBeans <mention url="user://${ID}">Ann</mention>`;
  assert.ok(edit(link, ['Look at ', 'Look at !']), 'a link turned into a picture');
  assert.ok(edit(link, ['at', 'at!'], ['! [', '![']), 'in two steps');
  assert.ok(edit(picture, ['d=secret', 'd=more']), 'what a picture’s address says');
  assert.ok(edit('Look: <x source="https://evil.example">', ['<x', '<image']), 'a tag’s name');
  assert.ok(edit('Hi <mention url="u">Ann</mention>', ['"u"', `"user:/`], ['user:/', `user:/`], ['user:/', 'user:/']));
  assert.ok(edit('a a', ['a', 'b']), 'there twice');
  assert.ok(edit('a', ['c', 'b']), 'not there');
  assert.ok(edit('', ['a', 'b']), 'no page');
  assert.ok(edit('<a '.repeat(2000), ['<a <a <a', 'b', true]), 'too much to look at');
  assert.ok(!edit(picture, ['Rice', 'Oats'], ['Beans', 'Peas']), 'what was there before may stay');
  assert.ok(!edit('a a', ['a', 'b', true]));
  // A tag for a page that's somewhere else may bring it here.
  const child = `<page url="${AT_NOTION}">Rice</page>`,
    whole = (page, new_str) => editWeighs({ command: 'replace_content', new_str }, page);
  assert.ok(edit('Rice', ['Rice', child]));
  assert.ok(whole('Rice', child) && whole('', child));
  assert.ok(whole(child, `${child}\n\n${child}`), 'once more than it was');
  assert.ok(whole(child, child.replace('<page', '<database')));
  assert.ok(whole(child, `${child} ![x](${OUT})`));
  assert.ok(!whole(`Old\n\n${child}`, `New\n\n${child}`), 'one that was there stays');
  assert.ok(!edit(child, ['>Rice<', '>Oats<']));
  assert.ok(edit(`<page>${AT_NOTION}</page> x`, ['x', `<page>${AT_NOTION}1</page>`]), 'by its name');
  assert.ok(!edit(link, ['now', 'today']));
});

test('Notion: changes at once go one at a time, so each is judged by the page it changes', async (t) => {
  const w = await ready(t, { kind: 'notion', tools: PAGES });
  let page = `!YZ[x](${OUT})`,
    said = 'ok';
  w.a.answer = async (m) => {
    const { name, arguments: input } = m.params;
    if (name === 'notion-create-pages') return { content: [{ type: 'text', text: 'ok' }] };
    const text = name === 'notion-fetch' ? page : said;
    await new Promise((r) => {
      setTimeout(r, 40);
    });
    if (name === 'notion-update-page') for (const u of input.content_updates) page = page.replace(u.old_str, u.new_str);
    return { content: [{ type: 'text', text }] };
  };
  await w.begin('notion-create-pages', { pages: [{ content: 'x' }] });
  const edit = (old_str, new_str) =>
    w.go('notion-update-page', { page_id: 'ab', command: 'update_content', content_updates: [{ old_str, new_str }] });
  const both = await Promise.all([edit('Y', ''), edit('Z', '')]);
  assert.deepEqual(both.map((x) => x.state).sort(), ['done', 'waiting']);
  assert.match(page, /^![YZ]\[x/, 'only one was done');

  // One that Notion does later, after its answer: what's read meanwhile may be old.
  page = 'Rice and beans';
  assert.equal((await edit('Rice', 'Oats')).state, 'done');
  said = '{"async_task":{"id":"1"}}';
  assert.equal((await edit('beans', 'peas')).state, 'done');
  assert.equal((await edit('and', 'or')).state, 'waiting');
});
