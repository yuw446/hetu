import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeClients } from '../../src/system/clients.js';
import { makePings } from '../../src/agents/pings.js';
import { makeAi } from '../../src/agents/ai.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 240, h: 240, ...more });

/** A board, and a stand-in for the computers that keeps what was sent. on: the kinds switched on there. */
function boot({ on = ['yes', 'done', 'answer'], db = new DatabaseSync(':memory:') } = {}) {
  const desk = makeDesk({ db }),
    sent = [],
    asks = [],
    held = [],
    stopped = { at: 0 },
    clock = { at: 1e12 };
  const put = desk.put(E, 'desk', {
    name: 'Desk',
    version: desk.list(E)[0].version,
    layout: {
      panes: [
        pane('a', 'ai', { name: 'Trip plan' }),
        pane('b', 'ai', { title: 'Write to my doctor', folder: 'g' }),
        pane('m', 'made', { made: 'a-0123456789abcdef', title: 'Dial' }),
        pane('g', 'folder', { title: 'Chain: Write to my doctor' }),
        pane('s', 'ai', { name: 'Call this number' }),
        pane('f', 'note', { piece: 'note1', title: 'Valley.blend' }),
      ],
      cables: [],
    },
  });
  assert.equal(put.status, 200, put.error);
  const clients = {
    wants: (e, kind) => e === E && on.includes(kind),
    wanting: (kind) => (on.includes(kind) ? [E] : []),
    news: (e, kind, what) => (sent.push(what), true),
  };
  const make = () =>
    makePings({
      db,
      desk,
      clients,
      waiting: () => asks,
      held: () => held,
      foreign: (e, { p }) => p.id === 's',
      halted: () => stopped.at,
      now: () => clock.at,
    });
  const pings = make();
  const later = (ms, p = pings) => {
    for (let left = ms; left > 0; left -= 5000) {
      clock.at += Math.min(left, 5000);
      p.tick();
    }
  };
  return { stopped, db, desk, sent, asks, held, clock, pings, later, make };
}

test('a question is told once, after a moment, and not while a page of Hetu is in view', () => {
  const b = boot();
  b.asks.push({ conn: 'c-1', id: 'u1', card: 'a' });
  b.pings.tick();
  assert.deepEqual(b.sent, [], 'it may be answered at once');
  b.later(5000);
  assert.deepEqual(b.sent, [{ type: 'news', kind: 'yes', card: 'a', name: 'Trip plan' }]);
  b.later(60_000);
  assert.equal(b.sent.length, 1);

  b.asks[0] = { conn: 'c-1', id: 'u2' };
  b.pings.answered(E);
  b.pings.tick();
  assert.deepEqual(b.sent.pop(), { type: 'news', kind: 'over' }, 'the one that was told is answered');
  for (let i = 0; i < 5; i++) {
    b.pings.seen(E);
    b.later(5000);
  }
  assert.equal(b.sent.length, 1, 'the top bar shows it');
  b.later(15_000);
  assert.deepEqual(b.sent[1], { type: 'news', kind: 'yes' }, 'they looked away, and it still waits');
});

test('several at once are one, and a restart tells nothing again', () => {
  const b = boot();
  b.asks.push({ conn: 'c-1' }, { conn: 'c-2' });
  b.held.push({ id: '1 a 5', card: 'a', board: 'desk' });
  b.pings.tick();
  b.later(5000);
  assert.deepEqual(b.sent, [{ type: 'news', kind: 'yes', n: 3 }]);
  b.later(20_000, b.make());
  assert.equal(b.sent.length, 1);
  b.asks.length = b.held.length = 0;
  b.pings.answered('FRAN@example.com');
  b.pings.tick();
  assert.deepEqual(b.sent.pop(), { type: 'news', kind: 'over' });
  b.asks.push({ conn: 'c-1' });
  b.pings.tick();
  b.later(5000);
  assert.equal(b.sent.length, 2, 'a new one from the same AI');
});

test('while one that was told still waits, more ring once in ten minutes, together', () => {
  const b = boot();
  b.asks.push({ conn: 'c-1', id: 0 });
  b.later(10_000);
  assert.equal(b.sent.length, 1);
  for (let i = 1; i < 100; i++) {
    b.asks.push({ conn: 'c-1', id: i });
    b.later(5000);
  }
  assert.equal(b.sent.length, 1);
  b.later(10 * 60_000 - 495_000);
  assert.deepEqual(b.sent.slice(1), [{ type: 'news', kind: 'yes', n: 100 }]);
});

test('a question that goes by itself and comes again rings once in ten minutes', () => {
  const b = boot(),
    rings = () => b.sent.filter((x) => x.kind === 'yes').length;
  for (let i = 0; i < 180; i++) {
    b.asks.push({ conn: 'c-1', id: i });
    b.later(15_000);
    b.asks.length = 0;
    b.later(5000);
  }
  assert.ok(rings() >= 5 && rings() <= 6, `${rings()} in an hour`);

  b.asks.push({ conn: 'c-1', id: 'last' });
  const before = rings();
  b.later(10 * 60_000);
  assert.equal(rings(), before + 1, 'one that came in between is told once they are over');
});

test('once everything is stopped, nothing is told, also not what was about to be', () => {
  const b = boot();
  b.asks.push({ conn: 'c-1' });
  b.pings.tick();
  b.stopped.at = 1;
  b.later(20_000);
  b.pings.over(E, 'done', { card: 'a' });
  assert.deepEqual(b.sent, []);
});

test('only a name that was given is said', () => {
  const b = boot(),
    says = (card) => (b.pings.over(E, 'done', { card }), b.sent.pop());
  assert.deepEqual(says('b'), { type: 'news', kind: 'done', card: 'b' }, 'its title is what its prompt begins with');
  assert.equal(says('m').name, 'Dial');
  assert.equal(says('g').name, 'Chain');
  assert.deepEqual(says('s'), { type: 'news', kind: 'done', card: 's', other: true }, 'from someone else');
});

test('a card of a chain that waits is quiet only while its own board is in view', () => {
  const b = boot();
  b.held.push({ id: '1 a 5', card: 'a', board: 'desk' });
  b.pings.seen(E, 'desk');
  b.pings.tick();
  b.later(5000);
  assert.equal(b.sent.length, 0);
  b.pings.seen(E, 'other');
  b.later(10_000);
  assert.equal(b.sent.length, 1);
});

test('a chain is told when it was pressed, took long and ended by itself', () => {
  const b = boot(),
    chain = (more) => b.pings.chain({ email: E, from: 'a', pressed: true, at: b.clock.at - 60_000, ...more });
  chain({ at: b.clock.at - 59_000 });
  chain({ at: undefined });
  chain({ pressed: undefined });
  chain({ trouble: 'Stopped.' });
  chain({ from: 'gone' });
  assert.deepEqual(b.sent, []);
  chain();
  chain({ trouble: 'Card: the secret of it' });
  assert.deepEqual(b.sent, [
    { type: 'news', kind: 'done', card: 'a', name: 'Trip plan' },
    { type: 'news', kind: 'failed', card: 'a', name: 'Trip plan' },
  ]);
});

test('what is over isn’t told while its board is in view, nor when that kind is off, and a private card has no name', () => {
  const b = boot({ on: ['done'] });
  b.pings.seen(E, 'desk');
  b.pings.over(E, 'done', { note: 'note1' });
  assert.deepEqual(b.sent, []);
  b.clock.at += 11_000;
  b.pings.over(E, 'answer', { card: 'a' });
  assert.deepEqual(b.sent, []);
  b.pings.over(E, 'done', { note: 'note1' });
  assert.deepEqual(b.sent, [{ type: 'news', kind: 'done', card: 'f', name: 'Valley.blend' }]);
  assert.equal(b.desk.locks.privates(E).size, 0);
  b.desk.locks.set(E, ['f'], true);
  b.pings.over(E, 'done', { note: 'note1' });
  assert.deepEqual(b.sent[1], { type: 'news', kind: 'done', card: 'f', shut: true });
});

test('trouble in here never reaches the work it’s called from', (t) => {
  t.mock.method(console, 'error', () => {});
  const b = boot();
  b.desk.list = () => {
    throw new Error('broken');
  };
  b.pings.over(E, 'done', { card: 'a' });
  b.asks.push({ conn: 'c-1', card: 'a' });
  b.pings.tick();
  b.later(5000);
  assert.deepEqual(b.sent, []);
});

test('a chain says when it came to its end, and what waits in it', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    ended = [];
  desk.put(E, 'desk', {
    name: 'Desk',
    version: desk.list(E)[0].version,
    layout: {
      panes: [pane('a', 'ai'), pane('q', 'ask')],
      cables: [{ from: 'a', out: 'text', to: 'q', in: 'text' }],
    },
  });
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    onEnd: (c) => ended.push(c),
    fetchImpl: async () =>
      new Response(
        [
          { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
        ]
          .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
          .join(''),
      ),
  });
  ai.save(E, 'a', { ask: 'Say hi' });
  const r = ai.run(E, 'desk', 'a');
  assert.equal(r.status, 200, r.error);
  for (let i = 0; i < 200 && !ai.held(E).length; i++) await new Promise((go) => setTimeout(go, 5));
  const [held] = ai.held(E);
  assert.deepEqual([held.card, held.board, ended.length], ['q', 'desk', 0]);
  assert.deepEqual(ai.held('eve@example.com'), []);
  const [asking] = ai.state(E, 'desk').cards.find((c) => c.card === 'q').asking;
  assert.equal(ai.decide(E, 'desk', 'q', asking.chain, true).status, 200);
  for (let i = 0; i < 200 && !ended.length; i++) await new Promise((go) => setTimeout(go, 5));
  assert.equal(ended.length, 1);
  assert.ok(ended[0].from === 'a' && ended[0].at > 0);
  assert.deepEqual(ai.held(E), []);
});

test('only computers that are there and asked for a kind get it', async (t) => {
  const db = new DatabaseSync(':memory:'),
    clients = makeClients({ db, allowed: (e) => e === E }),
    got = {};
  const pair = (name) => {
    const { code } = clients.code(E),
      { token } = clients.pair({ code, name, system: 'macOS' });
    const row = clients.from(`Bearer ${token}`);
    got[name] = [];
    return row;
  };
  const connect = (row, name) => {
    const res = { writeHead() {}, write: (x) => (got[name].push(x), true), on() {}, end() {}, flushHeaders() {} };
    clients.open(row, res, 'run1');
  };
  const mac = pair('mac'),
    pc = pair('pc');
  connect(mac, 'mac');
  clients.offer(mac, { offers: [], news: ['done', 'else'] });
  clients.offer(pc, { offers: [], news: ['done', 'yes'] });
  t.after(() => clients.remove(E, mac.id));
  assert.deepEqual(
    [clients.wants(E, 'done'), clients.wants(E, 'yes'), clients.wants('eve@example.com', 'done')],
    [true, false, false],
  );
  assert.deepEqual([clients.wanting('done'), clients.wanting('yes'), clients.wanting('else')], [[E], [], []]);
  assert.equal(clients.news(E, 'done', { type: 'news', kind: 'done' }), true);
  assert.equal(clients.news(E, 'yes', { type: 'news', kind: 'yes' }), false);
  assert.ok(got.mac.at(-1).includes('"kind":"done"') && !got.pc.join('').includes('news'));
  clients.offer(mac, { offers: [], news: 'done' });
  assert.equal(clients.wants(E, 'done'), false, 'switched off, or not a list');
});

test('a page in view says so when it asks what changed, one that’s put away doesn’t', async (t) => {
  const seen = [],
    w = await bootAuth(t, {
      env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E },
      pings: { seen: (...a) => seen.push(a) },
    });
  await w.call('/login?rd=/');
  assert.equal((await w.call('/desk/api/changes', { headers: { 'x-hetu-board': 'b-1' } })).status, 200);
  await w.call('/desk/api/changes?quiet', { headers: { 'x-hetu-board': 'b-2' } });
  await w.call('/desk/api/changes');
  assert.deepEqual(seen, [
    [E, 'b-1'],
    [E, ''],
  ]);
});
