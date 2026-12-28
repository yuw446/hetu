// A whole board that an agent sends, which waits for "Add this board" (src/boards/sent.js, mayBring in src/custom/made.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { A_HOUR, BIGGEST, DAYS, INLINE, MOST, SENT_TO, makeSent } from '../../src/boards/sent.js';
import { makeAi } from '../../src/agents/ai.js';
import { VERSION } from '../../src/boards/boardfile.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  HOUR = 3600_000,
  ADMIN = 'a'.repeat(40),
  C = (n) => `c-${String(n).repeat(16)}`;

/** The waiting by itself, with a file that is always right, or says no: "bad". */
function world() {
  const w = { t: 1_800_000_000_000, log: [], gone: new Set(), paused: new Set(), db: new DatabaseSync(':memory:') };
  w.sent = makeSent({
    db: w.db,
    base: 'https://hetu.example',
    check: async (_, text) => {
      await w.during?.();
      return text.includes('bad') ? { status: 400, error: 'It’s bad.' } : { status: 200, name: 'A “board”', cards: 2 };
    },
    there: (_, c) => !w.gone.has(c),
    paused: (_, c) => w.paused.has(c),
    nameOf: () => 'Claude',
    trail: { act: (e) => w.log.push(e), tell: (e) => w.log.push(e) },
    now: () => w.t,
  });
  w.send = (file = { a: 1 }, conn = C(1)) => w.sent.tool(FRAN, { file }, conn);
  w.is = async (id, conn = C(1)) => (await w.sent.tool(FRAN, { sent: id }, conn)).is;
  w.texts = () => w.db.prepare("SELECT count(*) n FROM desk_sent_boards WHERE text != ''").get().n;
  return w;
}

test('a board waits, its text never changes, and it goes once it’s added or turned down', async () => {
  const w = world(),
    a = await w.send({ a: 1 }),
    b = await w.send({ a: 2 });
  assert.deepEqual([a.status, a.waiting, a.sent === b.sent], [200, true, false]);
  assert.deepEqual(
    w.sent.list(FRAN).map((x) => [x.id, x.conn, x.name, x.cards]),
    [
      [a.sent, C(1), 'A board', 2],
      [b.sent, C(1), 'A board', 2],
    ],
    'and its name can’t end the quotation',
  );
  assert.deepEqual({ ...w.sent.look(FRAN, a.sent) }, { text: '{"a":1}', by: 'Claude' });
  assert.equal(w.sent.look('ana@example.com', a.sent), null);
  assert.equal((await w.sent.add(FRAN, a.sent, async () => ({ status: 400, error: 'no room' }))).error, 'no room');
  assert.equal(await w.is(a.sent), 'waiting', 'what couldn’t be added still waits');
  let twice;
  const added = await w.sent.add(FRAN, a.sent, async (s) => {
    twice = [await w.sent.add(FRAN, a.sent, () => assert.fail()), w.sent.refuse(FRAN, a.sent)].map((x) => x.status);
    assert.equal(s.text, '{"a":1}');
    return { status: 200, board: 'b-1' };
  });
  assert.deepEqual([added.status, twice], [200, [404, 404]]);
  assert.deepEqual((await w.sent.tool(FRAN, { sent: a.sent }, C(1))).board, { id: 'b-1', name: 'A board' });
  assert.equal(w.texts(), 1);
  assert.equal(w.sent.refuse('ana@example.com', b.sent).status, 404);
  assert.equal(w.sent.refuse(FRAN, b.sent).status, 200);
  assert.equal(await w.is(b.sent), 'not wanted');
  assert.equal(w.texts(), 0);
  assert.deepEqual(
    w.log.map((e) => e.do),
    ['board-sent', 'board-sent', 'sent-added', 'sent-refused'],
  );
  assert.equal(await w.is(a.sent, C(2)), undefined, 'another agent hears nothing of it');
  assert.match((await w.send()).message, /said no/);
  assert.equal((await w.send({}, C(2))).waiting, true, 'the no was for that agent');
  w.t += HOUR;
  assert.equal((await w.send()).waiting, true);
});

test('its text goes after a week, and when its agent is paused or gone', async () => {
  for (const end of [
    (w) => (w.t += DAYS * 24 * HOUR),
    (w) => w.gone.add(C(1)),
    (w) => (w.paused.add(C(1)), w.sent.stopFor(FRAN, C(1)), w.paused.clear()),
  ]) {
    const w = world(),
      { sent } = await w.send();
    assert.equal(w.texts(), 1);
    end(w);
    w.sent.tidyAll();
    assert.equal(w.texts(), 0, 'also when nobody looks');
    assert.deepEqual(w.sent.list(FRAN), []);
    assert.equal(w.sent.look(FRAN, sent), null);
  }
});

test('how many wait, and how many are read', async () => {
  const w = world();
  for (let i = 0; i < MOST; i++) assert.equal((await w.send({}, C(i))).waiting, true);
  assert.match((await w.send({}, C(5))).message, /wait for Fran already/);
  const v = world();
  for (let i = 0; i < A_HOUR; i++) assert.equal((await v.send({ bad: i }, C(i % 3))).message, 'It’s bad.');
  assert.equal((await v.send()).status, 429, 'refused ones count');
  v.t += HOUR;
  let other;
  v.during = async () => {
    v.during = null;
    other = await v.send({ a: 2 });
  };
  assert.equal((await v.send()).waiting, true);
  assert.equal(other.status, 429, 'one at a time');
  v.during = () => v.paused.add(C(1));
  assert.equal((await v.send()).status, 400, 'paused while it was read');
  for (const c of ['', 'token', 'legacy']) assert.equal((await v.send({}, c)).status, 400);
  for (const a of [{}, { file: {}, size: 1 }, { file: [] }, { file: 'x' }, { size: 0 }, { size: BIGGEST + 1 }])
    assert.equal((await world().sent.tool(FRAN, a, C(1))).status, 400, JSON.stringify(a));
  assert.match((await world().send({ a: 'x'.repeat(INLINE) })).message, /too long/);
});

test('an address takes one file, for half an hour, from an agent that’s still there', async () => {
  const w = world(),
    door = async (size = 7) => {
      const r = await w.sent.tool(FRAN, { size }, C(1));
      assert.match(r.address, /^https:\/\/hetu\.example\/desk\/api\/files\/uploads\/board\/[0-9a-f]{48}$/);
      return r.address.split('/').at(-1);
    },
    body = async () => Buffer.from('{"a":1}');
  let d = await door();
  assert.equal((await w.sent.put(d, body)).waiting, true);
  assert.equal((await w.sent.put(d, body)).status, 404, 'once');
  d = await door(8);
  assert.match((await w.sent.put(d, body)).message, /7 bytes came/);
  assert.equal((await w.sent.put(d, body)).status, 404);
  for (const end of [
    () => (w.t += HOUR / 2),
    () => w.sent.shut(FRAN),
    () => w.sent.stopFor(FRAN, C(1)),
    () => w.paused.add(C(1)),
  ]) {
    d = await door();
    end();
    assert.equal((await w.sent.put(d, () => assert.fail('nothing is read'))).status, 404);
  }
  w.paused.clear();
  d = await door();
  const late = await w.sent.put(d, async () => {
    w.paused.add(C(1));
    return body();
  });
  assert.equal(late.status, 400, 'paused while the bytes came');
  assert.ok(!JSON.stringify(w.log).includes(d));
  w.paused.clear();
  w.t += HOUR;
  const doors = [];
  for (let i = 0; i <= A_HOUR; i++) {
    d = await door();
    doors.push((await w.sent.put(d, async () => Buffer.from('short'))).status);
  }
  assert.deepEqual([doors.at(-2), doors.at(-1)], [400, 429], 'one that breaks off counts too');
});

// ---------- with the desk ----------
const CODE = '<p>x</p><script>hetu.on("in", (v) => hetu.send("out", v));</script>',
  at = (i) => ({ x: (i % 5) * 600, y: Math.floor(i / 5) * 700, w: 480, h: 360 }),
  file = (cards, cords = [], more = {}) => ({
    format: 'hetu-board',
    version: VERSION,
    by: 'Ana',
    about: 'A board.',
    code: cards.some((c) => c.kind === 'made')
      ? [
          {
            id: 'a1',
            name: 'Reader',
            inlets: [{ name: 'in', type: 'text', label: 'In' }],
            outlets: [{ name: 'out', type: 'text', label: 'Out' }],
            code: [CODE],
          },
        ]
      : [],
    boards: [
      {
        id: 'b1',
        name: 'Sent',
        origin: { tag: 'a'.repeat(32), version: 1 },
        cards: cards.map((c, i) => ({ id: `c${i + 1}`, tag: String(i + 1).padStart(32, '0'), ...at(i), ...c })),
        cords,
      },
    ],
    ...more,
  }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });

async function served(t, more = {}) {
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    boardFiled: true,
    ...more,
  });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const conn = w.auth.connections(FRAN)[0].conn,
    from = { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn };
  w.tool = async (tool, args) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.press = async (p, body, method = 'POST') => {
    const r = await w.call(`/desk/api/${p}`, { method, body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  w.conn = conn;
  return w;
}

test('through the server: it waits, Fran sees who sent it and adds it, and nothing on it runs', async (t) => {
  const w = await served(t, { chained: ({ db, desk }) => makeAi({ db, desk, keyFor: () => 'k' }) }),
    board = file(
      [
        { kind: 'slider' },
        { kind: 'wave' },
        { kind: 'timer', every: 5 },
        { kind: 'ai', prompt: ['Say hi.'] },
        { kind: 'made', code: 'a1' },
      ],
      [cord('c1', 'level', 'c2', 'speed'), cord('c3', 'trigger', 'c4', 'run'), cord('c4', 'text', 'c5', 'in')],
    ),
    r = await w.tool('board_send', { file: board });
  assert.equal(r.waiting, true, r.message);
  const [s] = w.live.state(FRAN).sent;
  assert.deepEqual(s, { id: r.sent, conn: w.conn, name: 'Sent', cards: 5 });
  assert.ok(w.live.state(FRAN).connections[0].waiting);
  assert.equal(w.desk.list(FRAN).length, 1, 'nothing is there yet');
  const seen = await w.press(`files/${s.id}`, undefined, 'GET');
  assert.equal(seen.sentBy, w.live.state(FRAN).connections[0].name || 'An AI');
  assert.equal(seen.doc.boards[0].name, 'Sent');
  assert.equal(
    (
      await w.call(`/desk/api/files/${s.id}/install`, {
        method: 'POST',
        body: {},
        headers: { origin: 'https://erb.home.test' },
      })
    ).status,
    403,
  );
  assert.deepEqual((await w.tool('board_send', { sent: r.sent })).is, 'waiting');
  const x = await w.press(`files/${s.id}/install`, { tz: 'UTC' });
  assert.equal(x.status, 200, x.error);
  const b = w.desk.list(FRAN).find((y) => y.id === x.board),
    of = (app) => b.layout.panes.find((p) => p.app === app);
  assert.equal(b.layout.cables.length, 3);
  assert.ok(of('timer').wait && of('ai').wait, 'its chain waits for Start');
  assert.equal(w.db.prepare('SELECT count(*) n FROM desk_origins').get().n, 0, 'where it says it’s from isn’t kept');
  assert.equal(w.desk.given(FRAN).board(b), true, 'and to agents it’s a stranger’s');
  const from = await w.press(`xray/around?board=${b.id}`, undefined, 'GET'),
    name = w.live.state(FRAN).connections[0].name || 'an AI';
  assert.equal(from.strange.length, 5);
  assert.deepEqual(from.sent, Object.fromEntries(from.strange.map((id) => [id, name])), 'they see which AI sent it');
  const code = of('made').made;
  assert.ok(w.made.get(FRAN, code).held, 'its code waits for Fran');
  // Nor does the same code from the agent’s own tools get round that.
  const again = await w.tool('artifact_make', { about: 'A card to test with', name: 'Mine', code: CODE });
  assert.ok(w.made.get(FRAN, again.artifact)?.held, JSON.stringify(again));
  assert.deepEqual(await w.tool('board_send', { sent: r.sent }), {
    status: 200,
    sent: r.sent,
    is: 'added',
    board: { id: x.board, name: 'Sent', link: `${w.base}/?board=${x.board}` },
  });
  assert.deepEqual(w.live.state(FRAN).sent, []);
  assert.equal((await w.press(`files/${s.id}/install`, {})).status >= 400, true, 'once');
  const second = await w.tool('board_send', { file: board });
  const no = await w.press('ais/sent', { id: second.sent });
  assert.deepEqual([no.status, no.sent], [200, []]);
  assert.match((await w.tool('board_send', { file: board })).message, /said no/);
});

test('through an address: no sign-in, and never more than it takes', async (t) => {
  const w = await served(t),
    text = JSON.stringify(file([{ kind: 'slider' }])),
    { address } = await w.tool('board_send', { size: text.length }),
    put = (url, body, method = 'PUT') => fetch(url, { method, body });
  assert.ok(address.startsWith(w.base + SENT_TO));
  assert.equal((await put(address, text, 'POST')).status, 405);
  assert.equal((await put(`${w.base}${SENT_TO}${'0'.repeat(48)}`, text)).status, 404);
  assert.equal((await put(`${w.base}${SENT_TO}x`, text)).status, 404);
  const r = await put(address, text);
  assert.deepEqual([r.status, (await r.json()).waiting], [200, true]);
  assert.equal((await put(address, text)).status, 404);
  const { address: big } = await w.tool('board_send', { size: 10 });
  assert.equal((await put(big, 'x'.repeat(BIGGEST + 1)).catch(() => ({ status: 413 }))).status, 413);
});

test('a file can’t get an agent what its tools refuse, and it hears which card or cord', async (t) => {
  let w,
    n = 0;
  const made = { kind: 'made', code: 'a1' },
    no = async (what, says, cards, cords) => {
      if (n++ % A_HOUR === 0) w = await served(t); // so many are read in an hour
      const r = await w.tool('board_send', { file: file(cards, cords) });
      assert.equal(r.status, 400, what);
      assert.match(r.message, says, what);
    };
  await no('a Key card', /c1 .*only Fran adds that card/, [{ kind: 'key', service: 'openai' }]);
  await no('lights', /only Fran adds that card/, [{ kind: 'lights' }]);
  await no('a Desk event', /only Fran adds that card/, [{ kind: 'happen' }]);
  await no('one that waits for feedback', /c1 .*watch is one of/, [{ kind: 'arrival', watch: 'ticket' }]);
  await no('one nobody would find', /too far out/, [{ kind: 'slider', x: 900_000 }]);
  await no('a loud Volume', /c1 .*only Fran turns it up/, [{ kind: 'volume', knobs: { level: 0.9 } }]);
  await no('one over another', /c1 .*lies over card c2/, [{ kind: 'slider' }, { kind: 'slider', x: 40 }]);
  await no('a patch', /without a patch/, [
    { kind: 'pd', patch: { main: 'a.pd', files: { 'a.pd': ['#N canvas 0 0 450 300 12;', ''] } } },
  ]);
  await no(
    'an empty File into code',
    /Only Fran can plug in a File card/,
    [{ kind: 'file', file: 'text' }, made],
    [cord('c1', 'text', 'c2', 'in')],
  );
  await no(
    'which cord it is',
    /from card c1 \(nope\) to card c2 \(in\)/,
    [{ kind: 'slider' }, made],
    [cord('c1', 'nope', 'c2', 'in')],
  );
  await no('an empty place for an app', /can’t put that app/, [{ kind: 'source', app: 'invento' }]);
  for (const app of ['item', 'items', 'tasks', 'thoughts'])
    await no(`an empty place for ${app}`, /is Fran’s to make/, [{ kind: 'source', app }]);
});

test('a detour over another board in the file is found as well', async (t) => {
  const w = await served(t, { records: true }),
    f = file(
      [
        { kind: 'chain', board: 'b2' },
        { kind: 'made', code: 'a1' },
      ],
      [cord('c1', 'text', 'c2', 'in')],
    );
  f.boards.push({
    id: 'b2',
    name: 'Inner',
    origin: { tag: 'b'.repeat(32), version: 1 },
    cards: [
      { id: 'c3', tag: 'c'.repeat(32), ...at(0), kind: 'hook' },
      { id: 'c4', tag: 'd'.repeat(32), ...at(1), kind: 'leave' },
    ],
    cords: [cord('c3', 'text', 'c4', 'text')],
  });
  const r = await w.tool('board_send', { file: f });
  assert.equal(r.status, 400, JSON.stringify(r));
  assert.match(r.message, /^That would bring rows .*to a custom card/);
});

test('its code waits for Fran, also when they trust the agent that sent it', async (t) => {
  const w = await served(t);
  await w.call('/login?check=trust&rd=/');
  const { artifact } = await w.tool('artifact_make', { about: 'A card to test with', name: 'X', code: '<p>1</p>' }),
    a = await (await w.call(`/desk/api/made/${artifact}`)).json();
  const trust = await w.press('made/trust', { artifact, stamp: a.stamp });
  assert.ok(trust.trust?.id, JSON.stringify(trust));
  const r = await w.tool('board_send', { file: file([{ kind: 'made', code: 'a1' }]) }),
    x = await w.press(`files/${r.sent}/install`, {});
  assert.equal(x.status, 200, x.error);
  const { made } = w.desk.list(FRAN).find((b) => b.id === x.board).layout.panes[0],
    seen = await (await w.call(`/desk/api/made/${made}`)).json();
  assert.deepEqual([w.made.get(FRAN, made).held, seen.trusts], [w.made.get(FRAN, made).held || 'held', undefined]);
  await w.tool('artifact_update', { artifact, from_version: 1, code: CODE });
  assert.ok(w.made.get(FRAN, artifact).held, 'nor when it writes the same code itself');
});
