// What an agent may ask Fran to allow once (src/agents/access.js), through the tools and the desk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A_HOUR, MOST } from '../../src/agents/access.js';
import { migrate } from '../../desk/boards/layout.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  CHANGES = [{ put: 'r1', fresh: true, vals: {} }],
  CODE = '<p>x</p>',
  pane = (id, app, i = 0, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });

async function world(t, more = {}) {
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    records: true,
    ...more,
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  w.conn = w.auth.connections(FRAN)[0].conn;
  w.tool = async (tool, args, conn = w.conn) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.press = async (body, origin = w.base) => {
    const r = await w.call('/desk/api/ais/access', { method: 'POST', body, headers: { origin } });
    return { status: r.status, ...(await r.json()) };
  };
  w.waits = () => w.live.state(FRAN).access;
  w.idOf = (r) => /access_ask with refusal "([\w-]{12})"/.exec(r.message)?.[1];
  /** Make the call, be refused, ask, and answer. */
  w.ask = async (tool, args, yes) => {
    const no = await w.tool(tool, args),
      id = w.idOf(no);
    assert.equal(no.status, 400);
    assert.ok(id, no.message);
    const q = await w.tool('access_ask', { refusal: id, why: 'For the “show”' });
    assert.equal(q.waiting, true, q.message);
    if (yes !== undefined) assert.equal((await w.press({ id: q.asked, yes })).status, 200);
    return q;
  };
  w.board = (panes, cables = [], id = 'room') => {
    const had = w.desk.list(FRAN).find((b) => b.id === id),
      r = w.desk.put(FRAN, id, {
        name: 'Room',
        position: 3,
        ...(had ? { version: had.version } : {}),
        layout: migrate({ panes, deck: panes.map((p) => p.id), cables }),
      });
    assert.equal(r.status, 200, r.error);
  };
  w.on = (id = 'room') => w.desk.list(FRAN).find((b) => b.id === id).layout;
  /** An artifact an agent wrote, as a pane. */
  w.made = async (id, i, more = {}) => {
    const r = await w.tool('artifact_make', {
      about: 'A card to test with',
      name: 'Chart',
      not_these: [],
      why_new: 'It’s for this test.',
      code: CODE,
      inlets: [{ name: 'in', type: 'text', label: 'In' }],
      outlets: [{ name: 'out', type: 'text', label: 'Out' }],
      ...more,
    });
    assert.ok(r.artifact, r.message);
    const p = w.desk
      .list(FRAN)
      .flatMap((b) => b.layout.panes)
      .find((x) => x.made === r.artifact);
    return { ...p, id, x: i * 700, y: 0 };
  };
  return w;
}

test('an empty Desk event: refused, asked, allowed, and placed once', async (t) => {
  const w = await world(t);
  w.board([pane('p-1', 'slider')]);
  const call = ['board_add_card', { board: 'room', kind: 'happen' }];
  const q = await w.ask(...call);
  assert.deepEqual(w.waits(), [
    {
      id: q.asked,
      conn: w.conn,
      asks: 'Put an empty Desk event card on “Room”?',
      does: 'It sets off nothing until you plug it in.',
      why: 'For the ’show’',
    },
  ]);
  assert.ok(w.live.state(FRAN).connections[0].waiting);
  assert.equal((await w.tool(...call)).status, 400, 'asking does nothing');
  assert.equal((await w.press({ id: q.asked, yes: true }, 'https://erb.home.test')).status, 403);
  assert.equal((await w.tool('access_ask', { asked: q.asked })).is, 'waiting');
  assert.equal((await w.press({ id: q.asked, yes: true })).status, 200);
  assert.equal((await w.press({ id: q.asked, yes: true })).status, 404);
  assert.equal((await w.tool('access_ask', { asked: q.asked })).is, 'allowed');
  assert.equal((await w.tool(...call, 'c-ffffffffffffffff')).status, 400, 'it was for that connection');
  const r = await w.tool(call[0], { ...call[1], settings: { x: 1 } });
  assert.ok(r.card, r.message);
  assert.match(r.next, /settings were left out/);
  assert.equal(w.on().panes.find((p) => p.id === r.card).wait, true);
  assert.equal((await w.tool(...call)).status, 400, 'once');
  assert.equal((await w.tool('access_ask', { asked: q.asked })).is, 'used');
  for (const kind of ['key', 'ais', 'feedback']) {
    const no = await w.tool('board_add_card', { board: 'room', kind });
    assert.deepEqual([no.status, w.idOf(no)], [400, undefined], kind);
  }
});

test('only true is a yes, a no lasts an hour, and what’s asked comes from the refusal', async (t) => {
  const w = await world(t);
  w.board([pane('p-1', 'slider'), pane('p-2', 'slider', 1)]);
  const call = ['board_remove_card', { board: 'room', card: 'p-1' }],
    q = await w.ask(...call);
  assert.equal(w.waits()[0].asks, 'Take “Slider” off “Room”?');
  const other = w.idOf(await w.tool('board_remove_card', { board: 'room', card: 'p-2' }));
  assert.match((await w.tool('access_ask', { refusal: other, why: 'x' })).message, /question of yours already/);
  assert.equal((await w.press({ id: q.asked, yes: 'true' })).status, 200);
  assert.equal((await w.tool(...call)).status, 400);
  const again = w.idOf(await w.tool(...call));
  assert.match((await w.tool('access_ask', { refusal: again, why: 'x' })).message, /said no/);
  for (const a of [{}, { refusal: 'x', why: 'x' }, { refusal: other }, { refusal: other, why: 'x'.repeat(201) }])
    assert.equal((await w.tool('access_ask', a)).status, 400, JSON.stringify(a));
  assert.equal((await w.tool('access_ask', { refusal: other, why: 'x' }, 'c-ffffffffffffffff')).status, 400);
});

test('taking a card off: it can be brought back, and a change to it ends the yes', async (t) => {
  const w = await world(t),
    two = [pane('p-1', 'slider'), pane('p-2', 'wave', 1)],
    call = ['board_remove_card', { board: 'room', card: 'p-1' }];
  w.board(two);
  const q = await w.ask(...call, true);
  w.board(two, [cord('p-1', 'level', 'p-2', 'speed')]);
  assert.equal((await w.tool(...call)).status, 400, 'it has a cord now');
  assert.equal((await w.tool('access_ask', { asked: q.asked })).is, 'allowed');
  const q2 = await w.ask(...call);
  assert.match(w.waits()[0].asks, /with its 1 cord\?$/);
  w.board(two);
  assert.deepEqual(w.waits(), [], 'and so does a question');
  assert.equal((await w.tool('access_ask', { asked: q2.asked })).is, 'gone');
  assert.equal((await w.tool(...call)).removed, 'p-1', 'as it was when they said yes');
  assert.deepEqual(
    w.on().panes.map((p) => p.id),
    ['p-2'],
  );
});

test('a cord into a control, alone and only where nothing comes of it', async (t) => {
  const w = await world(t);
  w.board([pane('p-1', 'slider'), pane('p-2', 'osc', 1), pane('p-3', 'slider', 2)]);
  const plug = (...cords) => ['board_cords', { board: 'room', plug: cords }],
    into = cord('p-1', 'level', 'p-2', 'at-bend');
  const two = await w.tool(...plug(into, cord('p-3', 'level', 'p-2', 'pitch')));
  assert.equal(w.idOf(two), undefined);
  await w.ask(...plug(into));
  assert.equal(w.waits()[0].asks, 'Plug “Slider” into the control “Bend” of “Oscillator”?');
  await w.press({ id: w.waits()[0].id, yes: true });
  assert.equal((await w.tool(...plug(cord('p-3', 'level', 'p-2', 'at-bend')))).status, 400, 'for that cord');
  const r = await w.tool(...plug(into));
  assert.equal(r.status, 200, r.message);
  assert.deepEqual(w.on().cables, [into]);
  assert.equal(w.idOf(await w.tool(...plug(cord('p-1', 'level', 'p-2', 'at-nothing')))), undefined);
});

test('a card with their rows into code: only where it stays here, and new code ends the yes', async (t) => {
  const w = await world(t),
    rows = pane('p-r', 'records', 0, { title: 'Rice' }),
    chart = await w.made('p-c', 1),
    asker = await w.made('p-o', 2, {
      code: '<p>y</p>',
      hosts: ['api.example.com'],
      reasons: { 'api.example.com': 'Gets the figures' },
    }),
    next = await w.made('p-n', 3, { code: '<p>z</p>' }),
    into = cord('p-r', 'table', 'p-c', 'in'),
    call = ['board_cords', { board: 'room', plug: [into] }];
  w.board([rows, chart, next]);
  assert.equal((await w.tool(...call)).status, 200, 'an empty one goes in as before');
  w.board([rows, chart, next]);
  const put = await w.call('/desk/api/records/p-r', {
    method: 'POST',
    body: { changes: CHANGES },
    headers: { origin: w.base },
  });
  assert.equal(put.status, 200);
  // Wherever it could leave the desk, cost something or be read by an agent, there's nothing to ask.
  const onward = {
    'a card that asks a site': [asker, cord('p-c', 'out', 'p-o', 'in')],
    'an AI': [pane('p-a', 'ai', 2, { wait: true }), cord('p-c', 'out', 'p-a', 'text')],
    'an AI after a question': [pane('p-a', 'ask', 2, { wait: true }), cord('p-c', 'out', 'p-a', 'text')],
    'a sender': [pane('p-a', 'send', 2, { wait: true }), cord('p-c', 'out', 'p-a', 'text')],
    'a note': [pane('p-a', 'note', 2, { piece: 'abcd1234' }), cord('p-c', 'out', 'p-a', 'text')],
  };
  for (const [what, [p, c]] of Object.entries(onward)) {
    w.board([rows, chart, next, p], [c]);
    assert.ok(w.on().cables.length, what);
    const no = await w.tool(...call);
    assert.deepEqual([no.status, w.idOf(no)], [400, undefined], what);
  }
  w.board([rows, chart, next, pane('p-t', 'ai', 4, { wait: true })], [cord('p-c', 'agent', 'p-t', 'tools')]);
  if (w.on().cables.length) assert.equal(w.idOf(await w.tool(...call)), undefined, 'a tool of an AI');

  w.board([rows, chart, next], [cord('p-c', 'out', 'p-n', 'in')]);
  await w.ask(...call);
  const [q] = w.waits();
  assert.equal(q.asks, 'Plug “Rice” (Records, 1 row) into “Chart”, a custom card an AI wrote?');
  assert.match(q.does, /read what’s in there, and so can 1 card after it\. None/);
  await w.press({ id: q.id, yes: true });
  const other = await w.tool('board_cords', { board: 'room', plug: [cord('p-r', 'table', 'p-n', 'in')] });
  assert.equal(other.status, 400, 'for that card');
  const up = await w.tool('artifact_update', { artifact: chart.made, from_version: 1, code: '<p>new</p>' });
  assert.equal(up.version, 2, JSON.stringify(up));
  assert.equal((await w.tool(...call)).status, 400, 'its code changed');
  await w.ask(...call, true);
  const r = await w.tool(...call);
  assert.equal(r.status, 200, r.message);
  assert.ok(w.on().cables.some((c) => c.from === 'p-r' && c.to === 'p-c'));
  assert.ok(w.desk.rowCards(FRAN).has('p-c'), 'and agents don’t read there from now on');
});

test('sensitive cards and shut boards can’t be asked for, and a pause ends all of it', async (t) => {
  const w = await world(t);
  w.board([pane('p-1', 'slider'), pane('p-2', 'slider', 1)]);
  const call = ['board_remove_card', { board: 'room', card: 'p-1' }];
  await w.ask(...call, true);
  const q = await w.ask('board_remove_card', { board: 'room', card: 'p-2' });
  const paused = await w.call(`/desk/api/ais/${w.conn}`, {
    method: 'PUT',
    body: { paused: true },
    headers: { origin: w.base },
  });
  assert.equal(paused.status, 200);
  assert.deepEqual(w.waits(), []);
  await w.call(`/desk/api/ais/${w.conn}`, { method: 'PUT', body: { paused: false }, headers: { origin: w.base } });
  assert.equal((await w.tool('access_ask', { asked: q.asked })).is, 'gone');
  assert.equal((await w.tool(...call)).status, 400, 'the yes is gone too');
  w.desk.locks.agent = () => ({ status: 403, error: 'It’s sensitive.' });
  const no = await w.tool(...call);
  assert.deepEqual([no.status, w.idOf(no)], [400, undefined]);
});

test('how many can be asked', async (t) => {
  const w = await world(t),
    ids = Array.from({ length: A_HOUR + 1 }, (_, i) => `p-${i}`);
  w.board(ids.map((id, i) => pane(id, 'slider', i)));
  assert.ok(MOST > 1);
  for (const card of ids.slice(0, A_HOUR)) await w.ask('board_remove_card', { board: 'room', card }, false);
  const id = w.idOf(await w.tool('board_remove_card', { board: 'room', card: ids.at(-1) }));
  assert.equal((await w.tool('access_ask', { refusal: id, why: 'x' })).status, 429);
});

const filled = async (w) =>
  assert.equal(
    (
      await w.call('/desk/api/records/p-r', {
        method: 'POST',
        body: { changes: CHANGES },
        headers: { origin: w.base },
      })
    ).status,
    200,
  );
const plug = (...cords) => ['board_cords', { board: 'room', plug: cords }];

test('what came by a yes isn’t plugged on to where it could leave, also later', async (t) => {
  const w = await world(t),
    chart = await w.made('p-c', 1, {
      outlets: ['text', 'video', 'trigger'].map((type) => ({ name: type, type, label: type })),
    }),
    others = [
      pane('p-a', 'ai', 2, { wait: true }),
      pane('p-s', 'send', 3, { wait: true }),
      pane('p-n', 'note', 4, { piece: 'abcd1234' }),
      pane('p-g', 'filter', 5),
      pane('p-o', 'spot', 6),
    ],
    into = cord('p-r', 'table', 'p-c', 'in');
  w.board([pane('p-r', 'records', 0, { title: 'Rice' }), chart, ...others]);
  await filled(w);
  await w.ask(...plug(into), true);
  assert.equal((await w.tool(...plug(into))).status, 200);
  const closed = async (when) => {
    for (const c of [
      cord('p-c', 'text', 'p-a', 'text'),
      cord('p-c', 'text', 'p-s', 'text'),
      cord('p-c', 'text', 'p-n', 'text'),
    ]) {
      const no = await w.tool(...plug(c));
      assert.deepEqual([no.status, w.idOf(no)], [400, undefined], `${when}: ${c.to}`);
      assert.match(no.message, /only Fran can plug it in/);
    }
  };
  await closed('with its cord');
  const [near, onward] = [cord('p-c', 'video', 'p-g', 'video'), cord('p-g', 'video', 'p-o', 'video')];
  const shut = /only Fran can plug it in/;
  assert.match((await w.tool(...plug(near, onward))).message, shut, 'by two cords at once');
  const ok = await w.tool(...plug(near));
  assert.equal(ok.status, 200, ok.message);
  assert.match((await w.tool(...plug(onward))).message, shut, 'by a card between');
  assert.equal((await w.tool('board_cords', { board: 'room', unplug: [into, near] })).status, 200);
  await closed('after it');
  assert.match((await w.tool(...plug(onward))).message, shut, 'and from the card after it');
  const go = await w.tool(...plug(cord('p-c', 'trigger', 'p-a', 'run')));
  assert.equal(go.status, 200, `a trigger carries nothing: ${go.message}`);
});

test('an app whose rows came by no yes grows as before', async (t) => {
  const w = await world(t);
  w.board([pane('p-r', 'records'), await w.made('p-c', 1), pane('p-a', 'ai', 2, { wait: true })]);
  assert.equal((await w.tool(...plug(cord('p-r', 'table', 'p-c', 'in')))).status, 200);
  await filled(w);
  const r = await w.tool(...plug(cord('p-c', 'out', 'p-a', 'text')));
  assert.equal(r.status, 200, r.message);
});

test('a control that rows could go through: the question says so', async (t) => {
  const w = await world(t),
    from = await w.made('p-c', 1, { outlets: [{ name: 'n', type: 'number', label: 'N' }] }),
    to = await w.made('p-d', 2, { name: 'Dial', code: '<p>d</p>' });
  w.board(
    [pane('p-r', 'records'), from, to, pane('p-a', 'ai', 3, { wait: true })],
    [cord('p-r', 'table', 'p-c', 'in')],
  );
  await filled(w);
  const c = cord('p-c', 'n', 'p-d', 'at-x');
  await w.ask(...plug(c));
  assert.match(w.waits()[0].does, /can hold your rows, items or files/);
  await w.press({ id: w.waits()[0].id, yes: true });
  assert.equal((await w.tool(...plug(c))).status, 200);
  assert.match((await w.tool(...plug(cord('p-d', 'out', 'p-a', 'text')))).message, /only Fran can plug it in/);
});

test('a full board: the agent asks for room, and a yes makes it at once', async (t) => {
  const w = await world(t),
    many = (n) => Array.from({ length: n }, (_, i) => pane(`p-${i}`, 'slider', i));
  w.board(many(40));
  const call = ['board_add_card', { board: 'room', kind: 'slider' }];
  const no = await w.ask(...call, false);
  assert.equal((await w.tool('access_ask', { asked: no.asked })).is, 'not allowed');
  assert.equal(w.on().panes.length, 40);
  const again = await w.tool(...call);
  assert.match(again.message, /“?Room”? is full: it holds 40 cards, and only Fran makes room/);
  assert.match((await w.tool('access_ask', { refusal: w.idOf(again), why: 'More' })).message, /said no/);
});

test('a yes to room lets the same call through, and at the top nothing is asked', async (t) => {
  const w = await world(t),
    many = (n) => Array.from({ length: n }, (_, i) => pane(`p-${i}`, 'slider', i));
  w.board(many(40));
  const call = ['board_add_card', { board: 'room', kind: 'slider' }];
  const q = await w.ask(...call);
  const [row] = w.waits();
  assert.equal(row.asks, 'Let “Room” hold 80 cards?');
  assert.equal(row.yes, 'Hold 80 cards');
  assert.equal((await w.press({ id: q.asked, yes: true })).said, 'It holds 80 cards now. Tell your AI to try again.');
  assert.equal(w.on().most, 80);
  const heard = await w.tool('access_ask', { asked: q.asked });
  assert.equal(heard.is, 'allowed');
  assert.match(heard.next, /room now/);
  assert.ok((await w.tool(...call)).card);
  assert.ok((await w.tool(...call)).card, 'it isn’t for one card');
  assert.equal(w.on().panes.length, 42);
  w.board(many(160));
  const top = await w.tool(...call);
  assert.match(top.message, /160 cards at most/);
  assert.equal(w.idOf(top), undefined);
});

test('room they made themselves meanwhile ends the question', async (t) => {
  const w = await world(t);
  w.board(Array.from({ length: 40 }, (_, i) => pane(`p-${i}`, 'slider', i)));
  const q = await w.ask('board_add_card', { board: 'room', kind: 'slider' });
  assert.equal(w.desk.grow(FRAN, 'room', 80).status, 200);
  assert.deepEqual(w.waits() ?? [], []);
  assert.equal((await w.press({ id: q.asked, yes: true })).status, 404);
});
