// A heavy card that a computer draws for another screen: who may ask for it, what travels, and what ends it (src/cards/drawn.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeDrawn } from '../../src/cards/drawn.js';
import { describe, fieldsAre, fieldsOf, makeWire, near } from '../../desk/custom/drawn-wire.js';

const E = 'fran@example.com',
  PRINT = Array(32).fill('AB').join(':'),
  LINE = {
    print: PRINT,
    name: 'abcd',
    word: 'w'.repeat(24),
    at: [['192.168.1.20', 50000]],
    video: { h264: 102, profile: '42e01f', again: 103, mid: 1, cc: 3, time: 2 },
  },
  { video: _, ...BACK } = LINE;
const until = async (f) => {
  for (const end = Date.now() + 3000; ;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** A Hetu with one card and a paired computer that offers to draw. */
function hetu({
  abilities = ['model', 'card'],
  offers = [{ engine: 'card', id: 'card', name: 'Chrome', on: true }],
  ...more
} = {}) {
  const clients = makeClients({ db: new DatabaseSync(':memory:') }),
    { token, id } = clients.pair({ code: clients.code(E).code, name: 'Not', abilities }),
    row = clients.from(`Bearer ${token}`),
    down = [],
    trail = [],
    is = {
      private: new Set(),
      kinds: new Map(),
      lives: new Set(),
      shut: new Set(),
      art: { version: 3, ports: { in: [], out: [] }, by: 'claude' },
      foreign: false,
    },
    pane = { id: 'c1', app: 'made', made: 'aaaaaa' },
    layout = { panes: [pane], cables: [] };
  clients.open(
    row,
    {
      writableLength: 0,
      writeHead() {},
      on() {},
      end() {},
      write: (s) => s.startsWith('data: ') && down.push(JSON.parse(s.slice(6))),
    },
    'a',
  );
  clients.offer(row, { offers });
  const drawn = makeDrawn({
    clients,
    desk: {
      look: () => [{ id: 'b1', layout }],
      locks: { kinds: () => is.kinds, privates: () => is.private, lives: () => is.lives },
    },
    made: {
      get: () => is.art,
      foreign: () => is.foreign,
      isShut: (e, card) => is.shut.has(card),
      page: async () => '<p>card</p>',
    },
    trail: { tell: (x) => trail.push(x) },
    hold: 20,
    ...more,
  });
  const jobs = () => down.filter((d) => d.type === 'job'),
    say = (n, what) => clients.say(row, { says: [{ job: jobs().at(-1).job, n, ...what }] }),
    open = (more = {}, session = 's1') =>
      drawn.act(E, session, {
        do: 'open',
        card: 'c1',
        to: id,
        line: LINE,
        size: { w: 400, h: 300, scale: 2 },
        ...more,
      });
  return { drawn, clients, id, row, down, jobs, say, open, is, trail, pane, layout };
}
async function begun(h) {
  const r = await h.open();
  assert.equal(r.status, 200, r.error);
  h.say(0, { took: true });
  h.say(1, { ready: true });
  h.say(2, { event: { kind: 'line', text: JSON.stringify(BACK) } });
  return r.id;
}

test('a computer draws a card, and both sides get only the named fields', async (t) => {
  const h = hetu();
  t.after(() => h.drawn.close());
  assert.deepEqual(h.drawn.places(E), [{ id: h.id, name: 'Not' }]);
  const r = await h.open({ line: { ...LINE, sdp: 'v=0', at: [['192.168.1.20', 50000, 'more']] } });
  const { request, engine } = h.jobs()[0];
  assert.equal(engine, 'card');
  assert.deepEqual(request.line, LINE);
  assert.match(request.seat, /^[0-9a-f]{64}$/);
  assert.deepEqual(request.size, { w: 400, h: 300, scale: 2 });
  h.say(0, { asks: true });
  assert.equal((await h.drawn.act(E, 's1', { do: 'stands', id: r.id, n: 0 })).state, 'asks');
  assert.equal(h.drawn.pageFor({ ...h.row, id: 'other' }, request.page), null);
  assert.equal(h.drawn.pageFor(h.row, 'f'.repeat(64)), null);
  assert.equal(h.drawn.pageFor(h.row, request.page), '<p>card</p>');
  assert.equal(h.drawn.pageFor(h.row, request.page), null, 'once');
  h.say(1, { ready: true });
  h.say(2, { event: { kind: 'line', text: JSON.stringify({ ...BACK, sdp: 'v=0' }) } });
  const on = await h.drawn.act(E, 's1', { do: 'stands', id: r.id, n: 1 });
  assert.equal(on.state, 'on');
  assert.deepEqual(on.line, BACK);
  await h.drawn.act(E, 's1', { do: 'stands', id: r.id, n: on.n });
  assert.ok(h.down.some((d) => d.type === 'do' && d.do.type === 'stands'));
  await h.drawn.act(E, 's1', { do: 'end', id: r.id });
  assert.equal(h.down.at(-1).type, 'stop');
  assert.doesNotMatch(JSON.stringify(h.trail), /192\.168|AB:AB/);
});

test('only the sign-in that asked can go on with it, and a wrong answer ends it', async (t) => {
  const h = hetu();
  t.after(() => h.drawn.close());
  const id = await begun(h);
  assert.equal((await h.drawn.act(E, 's2', { do: 'stands', id })).status, 404);
  assert.equal((await h.drawn.act('friend@example.com', 's1', { do: 'end', id })).status, 404);
  h.drawn.ends(E, 's2');
  assert.equal((await h.drawn.act(E, 's1', { do: 'stands', id })).state, 'on');
  h.drawn.ends(E, 's1');
  assert.equal(h.down.at(-1).type, 'stop');
  await h.open();
  h.say(0, { ready: true });
  h.say(1, { event: { kind: 'line', text: JSON.stringify({ ...BACK, at: [['8.8.8.8', 50000]] }) } });
  await until(() => h.down.at(-1).type === 'stop');
});

test('cards that stay on the screen, looked at again each time it stands', async (t) => {
  const h = hetu();
  t.after(() => h.drawn.close());
  const cases = {
    private: [() => h.is.private.add('c1'), () => h.is.private.clear()],
    locked: [() => h.is.kinds.set('c1', 'locked'), () => h.is.kinds.clear()],
    live: [() => h.is.lives.add('c1'), () => h.is.lives.clear()],
    'fed by a private one': [() => h.is.shut.add('c1'), () => h.is.shut.clear()],
    'a stranger’s': [() => (h.is.foreign = true), () => (h.is.foreign = false)],
    held: [() => (h.is.art.held = true), () => (h.is.art.held = false)],
    'fed by a list of things, through a note': [
      () => {
        h.layout.panes.push({ id: 'n1', app: 'note' }, { id: 'i1', app: 'items' });
        h.layout.cables.push(
          { from: 'i1', out: 'text', to: 'n1', in: 'text' },
          { from: 'n1', out: 'text', to: 'c1', in: 'a' },
        );
      },
      () => {
        h.layout.panes.splice(1);
        h.layout.cables.splice(0);
      },
    ],
    'fed by a page in a Browser card': [
      () => {
        h.layout.panes.push({ id: 'b1', app: 'browser' });
        h.layout.cables.push({ from: 'b1', out: 'text', to: 'c1', in: 'a' });
      },
      () => {
        h.layout.panes.splice(1);
        h.layout.cables.splice(0);
      },
    ],
    video: [
      () => (h.is.art.ports = { in: [{ name: 'a', type: 'video' }], out: [] }),
      () => (h.is.art.ports = { in: [], out: [] }),
    ],
    'new code': [() => h.is.art.version++, () => {}],
    gone: [() => (h.pane.id = 'c2'), () => (h.pane.id = 'c1')],
  };
  for (const [what, [spoil, mend]] of Object.entries(cases)) {
    h.is.art = { ...h.is.art };
    const id = await begun(h);
    spoil();
    const r = await h.drawn.act(E, 's1', { do: 'stands', id, n: 9 });
    assert.equal(r.state, 'over', what);
    assert.ok(r.why, what);
    assert.equal(h.down.at(-1).type, 'stop', what);
    if (what !== 'new code') assert.equal((await h.open()).status, 409, what);
    mend();
  }
});

test('it ends when the desk is quiet, and not everyone can ask', async (t) => {
  let at = 1000;
  const h = hetu({ now: () => at });
  t.after(() => h.drawn.close());
  await begun(h);
  at += 26_000;
  h.drawn.tidy();
  assert.equal(h.down.at(-1).type, 'stop');
  assert.equal((await h.open({ line: { ...LINE, at: [['93.184.216.34', 50000]] } })).status, 400);
  assert.equal((await h.open({ to: 'x' })).status, 409);
  for (let i = 0; i < 11; i++) assert.equal((await h.open()).status, 200);
  assert.equal((await h.open()).status, 429);
  const old = hetu({ abilities: ['model'] });
  t.after(() => old.drawn.close());
  assert.deepEqual(old.drawn.places(E), [], 'it was paired before it could');
});

test('the words between the two: only named fields, near addresses and whole messages', () => {
  assert.equal(
    fs.readFileSync(new URL('../../desk/custom/drawn-wire.js', import.meta.url), 'utf8'),
    fs.readFileSync(new URL('../../client-go/draw/wire.js', import.meta.url), 'utf8'),
    'the client has the same file',
  );
  for (const [a, yes] of Object.entries({
    '10.0.0.1': true,
    '172.31.0.1': true,
    '192.168.0.9': true,
    '172.32.0.1': false,
    '127.0.0.1': false,
    '169.254.169.254': false,
    '8.8.8.8': false,
    '192.168.1': false,
    '192.168.01.1': false,
    'printer.local': false,
    '0f0f0f0f-1111-2222-3333-444444444444.local': true,
  }))
    assert.equal(near(a), yes, a);
  assert.equal(fieldsAre({ ...LINE, word: 'wwww\r\na=x' }, true), null);
  assert.equal(fieldsAre({ ...LINE, at: [['192.168.1.2', 53]] }, true), null);
  assert.equal(fieldsAre({ ...LINE, video: { ...LINE.video, profile: '42e01f;x' } }, true), null);
  const text = describe(fieldsAre(LINE, true), LINE.video, true);
  const again = fieldsOf(text.replaceAll('42e034', '42e01f'), true);
  assert.deepEqual(again, LINE);

  const far = { readyState: 'open', send: (x) => near2.onmessage({ data: x }) },
    near2 = {},
    got = [];
  makeWire(near2, (m) => got.push(m));
  const wire = makeWire(far, () => {});
  wire.send({ a: 1 });
  wire.send({ long: 'x'.repeat(130_000) });
  assert.equal(got[0].a, 1);
  assert.equal(got[1].long.length, 130_000);
  assert.equal(wire.send({ long: 'x'.repeat(9_000_000) }), false);
  near2.onmessage({ data: '{"p":[1,1,3,"x"]}' });
  near2.onmessage({ data: 'not json' });
  assert.equal(got.length, 2);
});
