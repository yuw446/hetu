import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeReal } from '../../src/cards/lights.js';
import { makeStrip } from '../../src/cards/strip.js';
import { makeClients, ClientTrouble } from '../../src/system/clients.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeHomeLight } from '../../desk/cards/home-light.js';
import { safeLight } from '../../desk/cords/signals.js';

const E = 'fran@example.com',
  soon = () => new Promise((r) => setTimeout(r, 5)),
  LIGHT = {
    points: [
      { at: 0, level: 0.2 },
      { at: 1, level: 0.9 },
    ],
    fade: 0.5,
    hold: 3,
    age: 0.1,
  };

/** A pretend computer at home with a strip of 80 blocks. */
function home({ cards = ['new'] } = {}) {
  const h = { on: true, cards, jobs: [], fail: null, hold: false, at: 1e6, trail: [] };
  h.clients = {
    list: (email, engine) =>
      engine === 'strip' ? h.cards.map((c) => ({ id: `pc1/${c}`, on: h.on && !h.shut, blocks: 80 })) : [],
    computers: () => [{ id: 'pc1', name: 'Studio Mac', on: h.on }],
    live: async (email, id, request, on) => {
      const j = { id, request, on, did: [], closed: false };
      h.jobs.push(j);
      if (h.hold) {
        on.onAsks();
        await new Promise((go) => {
          j.yes = go;
        });
      }
      if (h.fail) throw h.fail;
      return {
        do: (what) => {
          j.did.push(what);
          return true;
        },
        close: () => {
          j.closed = true;
        },
      };
    },
  };
  h.real = makeReal({ db: new DatabaseSync(':memory:'), clients: h.clients });
  h.strip = makeStrip({
    clients: h.clients,
    home: h.real,
    now: () => h.at,
    trail: { tell: (e) => h.trail.push(e.do) },
    feeds: () => [{ app: 'made', name: 'Simulator', agent: true }],
    cardOf: (email, id) => (id.startsWith('c-') ? { name: 'Real light', board: 'Bar' } : null),
  });
  h.say = (b, id = 'c-1', by = 'mac') => h.strip.act(E, id, { by, ...b });
  return h;
}

test('a press asks at home, and after a yes the light goes there, made safe and in order', async (t) => {
  const h = home();
  t.after(h.strip.close);
  assert.deepEqual(h.say({ do: 'look' }), {
    status: 200,
    can: true,
    on: 'Studio Mac',
    note: '',
    blocks: 80,
    state: 'off',
  });
  h.say({ do: 'light', n: 1, light: LIGHT });
  assert.equal(h.jobs.length, 0, 'light starts nothing');
  assert.equal(h.say({ do: 'start' }, 'x-gone').status, 404);
  assert.equal(h.strip.act(E, 'c-1', { do: 'start' }).status, 400);
  h.hold = true;
  h.say({ do: 'start' });
  assert.deepEqual(
    [h.say({ do: 'look' }).state, h.say({ do: 'look' }).from],
    ['asking', [{ app: 'made', name: 'Simulator', agent: true }]],
  );
  h.say({ do: 'light', n: 1, light: LIGHT });
  const j = h.jobs[0];
  assert.deepEqual(
    [j.id, j.request, j.on.engine],
    ['pc1/new', { card: 'c-1', name: 'Real light', board: 'Bar' }, 'strip'],
  );
  j.yes();
  await soon();
  assert.deepEqual([h.say({ do: 'look' }).state, j.did], ['on', []], 'nothing went before the yes');
  assert.deepEqual(h.say({ do: 'light', n: 5, light: { ...LIGHT, extra: 'x' } }), {
    status: 200,
    state: 'on',
    note: '',
  });
  h.say({ do: 'light', n: 4, light: LIGHT }); // it was overtaken
  h.at += 4000;
  h.say({ do: 'light' });
  h.say({ do: 'light', n: 6, light: null });
  h.say({ do: 'light' });
  const { hold, ...safe } = safeLight(LIGHT);
  assert.deepEqual(
    j.did,
    [
      { type: 'strip', turn: 0, light: safe },
      { type: 'strip', turn: 0, light: { ...safe, age: 4.1 } },
      { type: 'strip', turn: 1, light: null },
      { type: 'strip', turn: 1, light: null },
    ],
    'still here is the last one again',
  );
  for (const light of ['x', {}, { points: [] }, { points: [{ level: NaN }] }, []])
    assert.equal(h.say({ do: 'light', n: 9, light }).status, 400);
  assert.equal(h.say({ do: 'light', n: 'x', light: LIGHT }).status, 400);
  assert.equal(j.did.length, 4);
  j.on.onEvent({ kind: 'strip', why: 'dimmed', text: 'Dimmed in WLED' });
  assert.equal(h.say({ do: 'light' }).note, 'Dimmed in WLED');
  j.on.onEvent({ kind: 'strip', why: 'on', text: '' });
  assert.equal(h.say({ do: 'light' }).note, '');
  j.on.onEvent({ kind: 'strip', text: 'Switched off in WLED' });
  assert.equal(h.say({ do: 'light' }).note, 'Switched off in WLED');
  // Another card or device can't take it, nor speak for it.
  assert.equal(h.say({ do: 'start' }, 'c-2').state, 'away');
  assert.equal(h.say({ do: 'light', n: 99, light: LIGHT }, 'c-1', 'ipad').state, 'off');
  h.say({ do: 'stop' }, 'c-2');
  assert.equal(j.closed, false);
  h.say({ do: 'stop' });
  assert.equal(j.closed, true);
  assert.deepEqual(h.trail, ['lights-started', 'lights-stopped']);
});

test('it ends with the page, the computer or a no, and says why', async (t) => {
  const h = home();
  t.after(h.strip.close);
  h.say({ do: 'start' });
  await soon();
  h.at += 9000;
  h.say({ do: 'light' });
  h.at += 9000;
  h.strip.tidy();
  assert.equal(h.jobs[0].closed, false);
  h.at += 2000;
  h.strip.tidy();
  assert.equal(h.jobs[0].closed, true);
  assert.match(h.say({ do: 'look' }).note, /background/);
  h.say({ do: 'start' });
  await soon();
  h.jobs[1].on.onEnd('Someone stopped the lights.');
  assert.deepEqual([h.say({ do: 'look' }).state, h.say({ do: 'look' }).note], ['off', 'Someone stopped the lights.']);
  h.fail = new ClientTrouble('Not allowed there.');
  h.say({ do: 'start' });
  await soon();
  assert.equal(h.say({ do: 'look' }).note, 'Not allowed there.');
  h.shut = true;
  assert.equal(h.say({ do: 'look' }).stopped, 'Studio Mac');
  assert.equal(h.say({ do: 'start' }).status, 409);
});

test('an agent can’t change what leads to a card with a strip, also once the computer is gone', () => {
  const h = home(),
    desk = makeDesk({ db: new DatabaseSync(':memory:') }),
    b = desk.list(E)[0],
    pane = (id, app) => ({ id, app, x: 0, y: 0, w: 288, h: 240 });
  b.layout.panes.push(pane('c-m', 'mic'), pane('c-f', 'button'), pane('c-1', 'homelight'));
  assert.equal(desk.put(E, b.id, b).status, 200);
  desk.lamps(h.real.real);
  const move = () =>
    desk.change(E, b.id, (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'c-1');
    });
  h.cards = ['new', 'c-1'];
  const no = move();
  assert.match(no.error || no.message || '', /real strip/);
  h.cards = [];
  assert.match(move().error || '', /real strip/, 'gone, and still kept');
  assert.equal(h.say({ do: 'look' }).old, true);
  h.say({ do: 'forget' });
  assert.equal(move().status, 200);
  h.strip.close();
});

test('a strip comes under the ability for lamps, with its blocks', () => {
  const c = makeClients({ db: new DatabaseSync(':memory:'), allowed: () => true });
  const add = (abilities) => {
    const { code } = c.code(E);
    const r = c.pair({ contract: 1, code, name: 'Mac', system: 'mac', version: '1', abilities }, 'x');
    assert.ok(r.token, JSON.stringify(r));
    return c.from(`Bearer ${r.token}`) || c.from({ headers: { authorization: `Bearer ${r.token}` } });
  };
  const offers = [
    { engine: 'strip', id: 'new', name: 'Strip', blocks: 80, on: true },
    { engine: 'strip', id: 'c-1', name: 'Strip', blocks: 1e9 },
  ];
  c.offer(add(['model']), { offers });
  assert.equal(c.list(E, 'strip').length, 0);
  c.offer(add(['light']), { offers });
  assert.deepEqual(
    c
      .list(E, 'strip')
      .filter((o) => !o.id.startsWith('any/'))
      .map((o) => o.blocks),
    [80, undefined],
  );
});

// ---------- the card ----------
/** A Real light card's works with a pretend server and clock. */
function card(t) {
  let time = 1000,
    on = 'off';
  const said = [],
    timers = [],
    got = { blocks: 80, can: true, on: 'Studio Mac', note: '' };
  let beat = null;
  const h = {
    said,
    up: true,
    set: (s) => {
      on = s;
    },
    note: (n) => {
      got.note = n;
    },
  };
  h.it = makeHomeLight(
    {},
    {
      page: { addEventListener() {} },
      from: () => ({ id: 's' }),
      runs: () => true,
      now: () => time,
      every: (fn) => {
        beat = fn;
        return 1;
      },
      never: () => {
        beat = null;
      },
      later: (fn, ms) => timers.push({ fn, at: time + ms }),
      far: async (id, body) => {
        if (!h.up) throw new Error('offline');
        said.push({ ...body, t: time });
        if (body.do === 'start') on = 'asking';
        if (body.do === 'stop') on = 'off';
        return body.do === 'light' ? { ok: true, state: on, note: got.note } : { ok: true, ...got, state: on };
      },
    },
  );
  h.pass = async (ms) => {
    for (const end = time + ms; time < end;) {
      time += 10;
      for (const x of timers.splice(0))
        if (x.at <= time) x.fn();
        else timers.push(x);
      if (time % 1000 === 0) beat?.();
      await null;
      await null;
      await null;
      await null;
    }
  };
  h.jump = (ms) => {
    time += ms;
  };
  h.lights = () => said.filter((x) => x.do === 'light');
  return h;
}

test('the card asks, waits for the yes, and sends at most 25 lights a second, the newest last', async () => {
  const c = card(),
    level = (x) => x.light?.points[0].level,
    L = (v) => safeLight({ points: [{ level: v }], fade: 0 });
  c.it.take('c', L(0.5));
  await c.pass(50);
  assert.equal(c.said.length, 0, 'light starts nothing');
  c.it.playHome('c');
  await c.pass(1500);
  assert.equal(c.lights().length, 0);
  assert.equal(c.it.is('c').here, false);
  c.set('on');
  await c.pass(1000);
  assert.deepEqual([c.lights().map(level), c.it.is('c').here, c.it.is('c').blocks], [[0.5], true, 80]);
  c.said.length = 0;
  for (let i = 0; i < 100; i++) {
    c.it.take('c', L(0.5 + i * 0.0005));
    await c.pass(10);
  }
  await c.pass(100);
  assert.ok(c.lights().length <= 27 && c.lights().length >= 20, String(c.lights().length));
  assert.equal(level(c.lights().at(-1)), 0.5495);
  const n = c.lights().map((x) => x.n);
  assert.deepEqual(
    n,
    [...n].sort((a, b) => a - b),
  );
  assert.ok(c.lights().every((x) => x.by === c.said[0].by && x.by.length === 32));
  c.said.length = 0;
  await c.pass(9000);
  assert.ok(c.lights().length >= 2 && c.lights().every((x) => x.light === undefined), 'it says that it’s still here');
  c.said.length = 0;
  c.it.take('c', null);
  await c.pass(50);
  assert.equal(c.lights()[0].light, null);
  c.it.take('c', L(0.6));
  await c.pass(100);
  assert.equal(level(c.lights().at(-1)), 0.6);
  c.it.stop('c');
  await c.pass(50);
  assert.ok(c.said.some((x) => x.do === 'stop'));
  assert.equal(c.it.is('c').on, false);
});

test('the card holds back flashing here too, and says why light ended', async () => {
  const c = card(),
    L = (v) => safeLight({ points: [{ level: v }], fade: 0 });
  c.it.playHome('c');
  await c.pass(50);
  c.set('on');
  await c.pass(1000);
  c.said.length = 0;
  for (let i = 0; i < 60; i++) {
    c.it.take('c', L(i % 2));
    await c.pass(50);
  }
  const all = c
      .lights()
      .filter((x) => x.light)
      .map((x) => x.light.points[0].level),
    turns = all.filter((v, i) => i && v !== all[i - 1]).length;
  assert.ok(turns >= 2 && turns <= 8, `${turns} swings in three seconds`);
  c.note('Switched off in WLED');
  await c.pass(6000);
  assert.deepEqual([c.it.is('c').note, c.it.is('c').bad], ['Switched off in WLED', '']);
  c.note('');
  c.jump(60_000);
  c.set('off');
  await c.pass(3000);
  assert.match(c.it.is('c').bad, /background/);
  assert.equal(c.it.is('c').on, false);
  c.it.playHome('c');
  await c.pass(50);
  c.set('on');
  await c.pass(1000);
  c.up = false;
  await c.pass(20_000);
  assert.match(c.it.is('c').bad, /reached/);
});
