// Something held open on a person's own computer, such as a browser: Hetu's side of the line (src/system/clients.js, "Live jobs" in
// ../client/CONTRACT.md). The client here does as each test says. The Go one's side is in client-go/live_test.go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeClients, MAX_SHOWN } from '../../src/system/clients.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  OFFER = { engine: 'browser', id: 'browser', name: 'Chrome', on: true },
  JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** A paired computer with its line open. down: what came down it. */
function computer({
  abilities = ['model', 'browser'],
  offers = [OFFER],
  c = makeClients({ db: new DatabaseSync(':memory:') }),
  email = E,
} = {}) {
  const { token, id } = c.pair({ code: c.code(email).code, name: 'Mac', abilities }),
    row = c.from(`Bearer ${token}`),
    down = [],
    closers = [];
  const res = {
    writableLength: 0,
    writeHead() {},
    on: (what, f) => {
      if (what === 'close') closers.push(f);
    },
    write: (s) => {
      if (s.startsWith('data: ')) down.push(JSON.parse(s.slice(6)));
    },
    end: () => {},
  };
  const open = (run = 'a') => c.open(row, res, run);
  open();
  c.offer(row, { offers });
  const say = (job, n, what) => c.say(row, { says: [{ job, n, ...what }] });
  const jobs = () => down.filter((d) => d.type === 'job');
  return { c, id, row, token, res, down, open, say, jobs, drop: () => closers.splice(0).forEach((f) => f()) };
}
async function opened(pc, more = {}) {
  const got = { pictures: [], events: [], ends: [] };
  const p = pc.c.live(
    E,
    `${pc.id}/browser`,
    { w: 800, h: 600 },
    {
      onPicture: (b) => got.pictures.push(b),
      onEvent: (e) => got.events.push(e),
      onEnd: (m) => got.ends.push(m),
      ...more,
    },
  );
  const { job } = pc.jobs().at(-1);
  pc.say(job, 0, { took: true });
  pc.say(job, 1, { ready: true });
  return { ...got, job, held: await p };
}

test('a browser opens, takes what is done to it, and shows its pictures and events', async () => {
  const pc = computer(),
    b = await opened(pc);
  assert.deepEqual(pc.jobs()[0], {
    type: 'job',
    job: b.job,
    engine: 'browser',
    id: 'browser',
    request: { w: 800, h: 600 },
  });
  assert.equal(b.held.do({ type: 'go', to: 'https://example.com' }), true);
  assert.equal(b.held.do({ type: 'input', input: { type: 'all' } }), true);
  const dos = pc.down.filter((d) => d.type === 'do');
  assert.deepEqual(
    dos.map((d) => [d.n, d.do.type, d.job]),
    [
      [0, 'go', b.job],
      [1, 'input', b.job],
    ],
  );
  assert.ok(dos.every((d) => Number.isInteger(d.at) && d.at >= 0));
  assert.equal(pc.c.picture(pc.row, b.job, JPEG).status, 200);
  assert.deepEqual(b.pictures, [JPEG]);
  pc.say(b.job, 2, { event: { kind: 'title', text: 'A\u0000page\u202e', more: { x: 1 } } });
  assert.deepEqual(
    b.events,
    [{ kind: 'title', text: 'A page', on: false, host: '', why: '' }],
    'only the parts it knows, as plain text',
  );
  b.held.close();
  assert.deepEqual(pc.down.at(-1), { type: 'stop', job: b.job });
  assert.deepEqual(b.ends, [], 'whoever closed it knows');
  assert.equal(b.held.do({ type: 'go', to: 'https://example.com' }), false);
  assert.equal(pc.c.picture(pc.row, b.job, JPEG).status, 404);
  assert.deepEqual(pc.say(b.job, 3, { event: { kind: 'at' } }).gone, [b.job]);
});

test('what isn’t a picture, or isn’t this computer’s, goes nowhere', async () => {
  const pc = computer(),
    other = computer({ c: pc.c, email: E }),
    b = await opened(pc);
  assert.equal(pc.c.picture(pc.row, b.job, Buffer.from('<svg>')).status, 400);
  assert.equal(pc.c.picture(pc.row, b.job, Buffer.concat([JPEG, Buffer.alloc(MAX_SHOWN)])).status, 400);
  assert.equal(pc.c.picture(other.row, b.job, JPEG).status, 404);
  assert.equal(pc.c.holds(other.row, b.job), false);
  assert.equal(pc.c.holds(pc.row, b.job), true);
  assert.deepEqual(other.say(b.job, 2, { error: 'no' }).gone, [b.job]);
  assert.deepEqual(b.ends, []);
  assert.deepEqual(b.pictures, []);
  pc.say(b.job, 2, { text: 'words' });
  assert.deepEqual(b.ends, [], 'text means nothing here');
});

test('only a computer that was paired for browsers can offer one', async () => {
  const pc = computer({ abilities: ['model'], offers: [OFFER, { engine: 'model', id: 'm', name: 'M' }] });
  assert.deepEqual(pc.c.list(E, 'browser'), []);
  assert.equal(pc.c.list(E).length, 1);
  await assert.rejects(pc.c.live(E, `${pc.id}/browser`, {}), /doesn’t share that/);
  const now = computer();
  assert.deepEqual(
    now.c.list(E, 'browser').map((o) => [o.id, o.name, o.on]),
    [[`${now.id}/browser`, 'Chrome on Mac', true]],
  );
  assert.deepEqual(now.c.computers(E)[0].models, [], 'it isn’t among the models');
  await assert.rejects(now.c.live('friend@example.com', `${now.id}/browser`, {}), /isn’t paired/);
  await assert.rejects(now.c.live(E, `${now.id}/browser`, {}, { engine: 'model' }), /not a live engine/);
  await assert.rejects(now.c.ask(E, `${now.id}/browser`, { messages: [] }), /doesn’t share that model/);
});

test('it ends with the line, at once, also when the line comes back', async () => {
  const pc = computer(),
    one = await opened(pc);
  pc.drop();
  assert.match(one.ends[0], /lost its connection/);
  assert.equal(one.held.do({ type: 'size' }), false);
  pc.open();
  const two = await opened(pc);
  pc.open();
  assert.match(two.ends[0], /for a moment/, 'the same run again');
  const three = await opened(pc);
  pc.c.remove(E, pc.id);
  assert.match(three.ends[0], /removed/);
  assert.equal(three.ends.length, 1);
});

test('one that can’t open says why, and one that doesn’t answer is given up', async () => {
  const pc = computer(),
    at = `${pc.id}/browser`,
    p = pc.c.live(E, at, {}),
    { job } = pc.jobs().at(-1);
  pc.say(job, 0, { error: 'Chrome isn’t installed there.', offline: true });
  await assert.rejects(p, (e) => e.message === 'Chrome isn’t installed there.');
  const q = pc.c.live(E, at, {});
  pc.say(pc.jobs().at(-1).job, 0, { done: true });
  await assert.rejects(q, /before it was open/);
  const slow = computer({ c: makeClients({ db: new DatabaseSync(':memory:'), took: 20 }) });
  await assert.rejects(slow.c.live(E, `${slow.id}/browser`, {}), /didn’t respond/);
  assert.equal(slow.down.at(-1).type, 'stop');
  pc.drop();
  await assert.rejects(pc.c.live(E, `${pc.id}/browser`, {}), /isn’t connected/);
  await assert.rejects(
    computer().c.live(E, 'any/browser', {}),
    /Choose which computer/,
    'what is typed goes to a computer someone chose',
  );
});

test('it waits longer while someone at that computer is asked', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pc = computer(),
    asks = [],
    begin = () => {
      const p = pc.c.live(E, `${pc.id}/browser`, {}, { onAsks: () => asks.push(1) }),
        { job } = pc.jobs().at(-1);
      pc.say(job, 0, { took: true });
      return { p, job };
    };
  const plain = begin();
  t.mock.timers.tick(30_000);
  await assert.rejects(plain.p, /took too long/);
  assert.equal(asks.length, 0);
  const a = begin();
  pc.say(a.job, 1, { asks: true });
  t.mock.timers.tick(29_000);
  pc.say(a.job, 2, { asks: true });
  t.mock.timers.tick(100_000);
  pc.say(a.job, 3, { ready: true });
  await a.p;
  assert.equal(asks.length, 1);
  const b = begin();
  pc.say(b.job, 1, { asks: true });
  t.mock.timers.tick(100_000);
  pc.say(b.job, 2, { asks: true });
  t.mock.timers.tick(50_000);
  await assert.rejects(b.p, /took too long/, 'asking twice gives no more time');
});

test('behind a slow line only a new size still goes down', async () => {
  const pc = computer(),
    b = await opened(pc);
  pc.res.writableLength = 1 << 20;
  assert.equal(b.held.do({ type: 'input' }), false);
  assert.equal(b.held.do({ type: 'size', w: 1, h: 1 }), true);
  assert.deepEqual(
    pc.down.filter((d) => d.type === 'do').map((d) => [d.n, d.do.type]),
    [[0, 'size']],
  );
});

test('over the web: a picture needs the token and a job that waits for it, and one comes at a time', async (t) => {
  const box = {},
    clients = Object.fromEntries(
      ['from', 'holds', 'picture', 'code', 'pair', 'open', 'offer', 'say', 'live', 'list', 'computers'].map((k) => [
        k,
        (...a) => box.c[k](...a),
      ]),
    );
  const site = await bootAuth(t, { clients, env: { SIGNIN_EMAILS: E, OWNER_EMAILS: E }, dev: E });
  box.c = makeClients({ db: site.db });
  const pc = computer({ c: box.c }),
    b = await opened(pc);
  const send = (body, job = b.job, token = pc.token, more = {}) =>
    fetch(`${site.base}/desk/client/live/${job}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' },
      body,
      ...more,
    }).then((r) => r.status);
  assert.equal(await send(JPEG), 200);
  assert.deepEqual(b.pictures, [JPEG]);
  assert.equal(await send(JPEG, b.job, 'hetu_pc_nobody'), 401);
  assert.equal(await send(JPEG, 'a'.repeat(24)), 404);
  assert.equal(await send(Buffer.from('GIF89a')), 400);
  let go;
  const slow = send(
    new ReadableStream({
      async start(c) {
        c.enqueue(new Uint8Array(JPEG));
        await new Promise((r) => {
          go = r;
        });
        c.close();
      },
    }),
    b.job,
    pc.token,
    { duplex: 'half' },
  );
  await until(async () => (await send(JPEG)) === 429);
  go();
  assert.equal(await slow, 200);
  assert.equal(await send(JPEG), 200, 'and then the next');
});
