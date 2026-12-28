import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeMade } from '../../src/custom/made.js';
import { leadsTo, makeRoomLights } from '../../src/cards/lights.js';
import { ClientTrouble } from '../../src/system/clients.js';
import { askFor } from '../../desk/cards/lights.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  card = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 288, h: 240, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into });

/** A desk with a room on it: art → kaleidoscope → Lights, a Slider on its Brightness, and a Button on Night. */
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, chains: () => ({ state: () => ({ cards: [] }) }) }),
    first = desk.list(E)[0];
  const art = (name, code = 'one') =>
    made.tool(E, 'artifact_make', {
      name,
      code,
      inlets: [{ name: 'text', type: 'text' }],
      outlets: [{ name: 'video', type: 'video' }],
      board: first.id,
    });
  const one = art('Moving art'),
    other = art('Other art');
  for (const r of [one, other]) assert.ok(r.card, JSON.stringify(r));
  const b = desk.list(E)[0];
  b.layout.panes.push(
    card('c-k', 'filter', { look: 'kaleidoscope' }),
    card('c-l', 'lights'),
    card('c-s', 'slider'),
    card('c-b', 'button'),
    card('c-free', 'filter'),
    card('c-other', 'lights'),
    card('c-ai', 'ai', { wait: true }),
  );
  b.layout.cables.push(
    cord(one.card, 'video', 'c-k', 'video'),
    cord('c-k', 'video', 'c-l', 'video'),
    cord('c-s', 'level', 'c-l', 'level'),
    cord('c-b', 'trigger', 'c-l', 'night'),
    cord('c-ai', 'text', one.card, 'text'),
  );
  const r = desk.put(E, b.id, b);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.board.layout.cables.length, 5, JSON.stringify(r.board.layout.cables));
  return { db, desk, made, b: b.id, one, other, tool: (n, a) => made.tool(E, n, a) };
}

test('an agent can’t change what leads to a card with real lamps, and can around it', () => {
  const w = boot(),
    refused = (n, a) =>
      assert.throws(
        () => {
          const r = w.tool(n, a);
          if (r?.message || r?.error) throw new Error(r.message || r.error);
        },
        /real lamps/,
        `${n} ${JSON.stringify(a)}`,
      );
  const cords = (a) => assert.ok(w.tool('board_cords', { board: w.b, ...a }).cords, JSON.stringify(a));
  // As a pretend room it's a card like any other.
  cords({ unplug: [cord('c-s', 'level', 'c-l', 'level')] });
  cords({ plug: [cord('c-s', 'level', 'c-l', 'level')] });

  w.desk.lamps(() => new Set(['c-l']));
  assert.deepEqual([...w.desk.lampsFrom(E)].sort(), [w.one.card, 'c-ai', 'c-b', 'c-k', 'c-s'].sort());
  refused('board_cords', {
    board: w.b,
    unplug: [cord('c-k', 'video', 'c-l', 'video')],
    plug: [cord(w.other.card, 'video', 'c-l', 'video')],
  }); // straight into it
  refused('board_cords', {
    board: w.b,
    unplug: [cord(w.one.card, 'video', 'c-k', 'video')],
    plug: [cord(w.other.card, 'video', 'c-k', 'video')],
  }); // by a detour
  refused('board_cords', { board: w.b, unplug: [cord('c-b', 'trigger', 'c-l', 'night')] });
  refused('board_set_card', { board: w.b, card: 'c-ai', prompt: 'Now' }); // its prompt isn't on the board itself, and it waits already
  refused('board_remove_card', { board: w.b, card: w.one.card });
  refused('artifact_update', { artifact: w.one.artifact, from_version: 1, code: 'strobe' });
  refused('artifact_make', {
    name: 'New art',
    code: 'x',
    outlets: [{ name: 'video', type: 'video' }],
    board: w.b,
    cords: [cord('this', 'video', 'c-l', 'video')],
  });
  // The rest of the board, and the other room, stay as they were for an agent.
  cords({ plug: [cord(w.other.card, 'video', 'c-other', 'video')] });
  cords({
    unplug: [cord(w.other.card, 'video', 'c-other', 'video')],
    plug: [cord(w.other.card, 'video', 'c-free', 'video')],
  });
  const two = w.tool('artifact_update', { artifact: w.other.artifact, from_version: 1, code: 'two' });
  assert.equal(two.version, 2, JSON.stringify(two));
  assert.equal(
    w.desk.change(E, w.b, (l) => {
      Object.assign(
        l.panes.find((p) => p.id === 'c-k'),
        { edge: 'double', edgeColour: 'blue', collapsed: true },
      );
    }).status,
    200,
    'nor does its border',
  );
  assert.ok(
    !w.tool('board_card_look', { board: w.b, card: 'c-k', colour: 'green' }).message,
    'how a card looks changes nothing',
  );
  // Fran themselves can.
  const b = w.desk.list(E)[0];
  b.layout.cables = b.layout.cables.filter((c) => c.to !== 'c-l');
  assert.equal(w.desk.put(E, b.id, b).status, 200);
});

test('an agent can’t move a Slider that leads to real lamps, board open or not; a card Fran lets agents use still runs, and its panel says so', async () => {
  const w = boot(),
    uses = makeUses({
      db: w.db,
      desk: w.desk,
      made: w.made,
      records: makeRecords({ db: w.db, desk: w.desk }),
      limits: { hold: 60, answer: 150 },
    }),
    page = 'page00000001';
  const on = (c) => {
      const s = uses.state(E, w.b).tools[c];
      assert.equal(uses.set(E, c, { on: true, name: s.name, about: s.about, seen: s.stamp }).status, 200);
    },
    move = () => uses.tool(E, 'card_use', { card: 'c-s', inputs: { level: 0.9 } });
  on('c-s');
  on(w.one.card);
  assert.equal((await move()).state, 'done', 'a pretend room');
  assert.ok(!uses.state(E, w.b).tools['c-s'].lamps);
  w.desk.lamps(() => new Set(['c-l']));
  assert.deepEqual(
    [
      uses.state(E, w.b).tools['c-s'].lamps,
      uses.state(E, w.b).tools[w.one.card].lamps,
      uses.state(E, w.b).tools[w.other.card].lamps,
    ],
    [true, true, false],
  );
  const shut = await move();
  assert.equal(shut.state, 'refused');
  assert.match(shut.next, /real lamps/);
  uses.next(E, { page, board: w.b });
  const open = await move();
  assert.equal(open.state, 'refused');
  assert.match(open.next, /real lamps/);
  assert.notEqual((await uses.tool(E, 'card_use', { card: w.one.card, inputs: { text: 'hi' } })).state, 'refused');
});

test('what leads to a card goes through chains on other boards', () => {
  const boards = (more = []) => [
    {
      id: 'b1',
      layout: {
        panes: [card('n', 'lights'), card('ch', 'chain', { board: 'b2' })],
        cables: [cord('ch', 'done', 'n', 'night')],
      },
    },
    {
      id: 'b2',
      layout: {
        panes: [card('in', 'enter'), card('out', 'leave'), card('ai', 'ai')],
        cables: [cord('in', 'text', 'ai', 'text'), cord('ai', 'text', 'out', 'text')],
      },
    },
    ...more,
  ];
  const at = leadsTo(boards(), new Set(['n']));
  assert.deepEqual([...at.cards].sort(), ['ai', 'ch', 'in', 'out']);
  const another = {
    id: 'b3',
    layout: {
      panes: [card('ch2', 'chain', { board: 'b2' }), card('btn', 'button')],
      cables: [cord('btn', 'trigger', 'ch2', 'run')],
    },
  };
  assert.notEqual(leadsTo(boards([another]), new Set(['n'])).says, at.says, 'a new board that sets it off');
  assert.equal(
    leadsTo(boards([{ id: 'b4', layout: { panes: [card('x', 'button')], cables: [] } }]), new Set(['n'])).says,
    at.says,
  );
});

/** A pretend computer at home. */
function home() {
  const h = { on: true, cards: ['new'], jobs: [], fail: null, hold: false };
  h.clients = {
    list: (email, engine) => (engine === 'light' ? h.cards.map((c) => ({ id: `pc1/${c}`, on: h.on && !h.shut })) : []),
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
  return h;
}
const soon = () => new Promise((r) => setTimeout(r, 5));

test('real lamps: they press, someone at home says yes, and the colours go there at most once a second', async (t) => {
  let at = 1e6;
  const h = home(),
    trail = [],
    l = makeRoomLights({
      db: new DatabaseSync(':memory:'),
      clients: h.clients,
      now: () => at,
      trail: { tell: (e) => trail.push(e) },
      feeds: () => [{ name: 'Art', agent: true }],
      cardOf: (email, id) => (id.startsWith('c-') ? { name: 'Lights', board: 'Party' } : null),
    });
  t.after(() => l.close());
  const say = (b, id = 'c-1', by = 'mac') => l.act(E, id, { by, ...b });
  assert.deepEqual(say({ do: 'look' }), {
    status: 200,
    can: true,
    on: 'Studio Mac',
    state: 'off',
    lamps: [],
    note: '',
  });
  say({ do: 'colours', lamps: { l1: [1, 0, 0] } });
  say({ do: 'night' });
  assert.equal(h.jobs.length, 0, 'nothing starts by itself');
  assert.equal(say({ do: 'start' }, 'x-gone').status, 404);
  h.hold = true;
  say({ do: 'start' });
  assert.deepEqual([say({ do: 'look' }).state, say({ do: 'look' }).from], ['asking', [{ name: 'Art', agent: true }]]);
  assert.deepEqual([h.jobs[0].id, h.jobs[0].request], ['pc1/new', { card: 'c-1', name: 'Lights', board: 'Party' }]);
  h.jobs[0].yes();
  await soon();
  const j = h.jobs[0],
    on = (text, why) => j.on.onEvent({ kind: 'lamp', text, why });
  on('l1', 'on');
  on('l2', 'on');
  on('<b>', 'on');
  assert.deepEqual([say({ do: 'look' }).state, say({ do: 'look' }).lamps], ['on', ['l1', 'l2']]);
  // Only colours, only for lamps there are, and no more than one set a second.
  say({ do: 'colours', lamps: { l1: [1, 0.12345, 0], l9: [1, 1, 1] } });
  say({ do: 'colours', lamps: { l1: [0, 0, 0] } });
  assert.deepEqual(j.did, [{ type: 'light', lamps: { l1: [1, 0.123, 0] } }]);
  at += 1000;
  for (const bad of [{ l1: [2, 0, 0] }, { l1: [1, 1] }, { l1: ['1', 0, 0] }, { l9: [1, 1, 1] }, [], null, 'x'])
    assert.equal(say({ do: 'colours', lamps: bad }).status, 400);
  on('l1', 'changed');
  assert.deepEqual(say({ do: 'colours', lamps: { l1: [1, 1, 1], l2: [1, 1, 1] } }).lamps, ['l2']);
  assert.deepEqual(j.did.at(-1), { type: 'light', lamps: { l2: [1, 1, 1] } });
  // One page at a time: neither the iPad nor another card gets them.
  assert.equal(say({ do: 'start' }, 'c-1', 'ipad').state, 'away');
  assert.equal(say({ do: 'stop' }, 'c-1', 'ipad').state, 'away');
  assert.equal(say({ do: 'start' }, 'c-2').state, 'away');
  assert.equal(h.jobs.length, 1);
  assert.ok(!j.closed);
  at += 1000;
  say({ do: 'night' });
  say({ do: 'night' });
  say({ do: 'colours', lamps: { l2: [1, 1, 1] } });
  assert.deepEqual(j.did.slice(2), [{ type: 'end', how: 'night' }]);
  assert.equal(say({ do: 'look' }).state, 'night');
  j.on.onEnd('');
  assert.deepEqual([say({ do: 'look' }).state, say({ do: 'look' }).note], ['off', 'Good night.']);
  // What's kept in the log says when, and no colour.
  assert.deepEqual(
    trail.map((e) => e.do),
    ['lights-started', 'lights-stopped'],
  );
  assert.ok(!JSON.stringify(trail).includes('0.123'));
});

test('a page that went away lets the lamps go, and a no says why', async (t) => {
  let at = 1e6;
  const h = home(),
    l = makeRoomLights({
      db: new DatabaseSync(':memory:'),
      clients: h.clients,
      now: () => at,
      cardOf: () => ({ name: 'Lights', board: 'Party' }),
    });
  t.after(() => l.close());
  h.cards = ['new', 'c-1'];
  const say = (b, by = 'mac') => l.act(E, 'c-1', { by, ...b });
  assert.deepEqual([...l.real(E)], ['c-1']);
  say({ do: 'start' });
  await soon();
  assert.equal(h.jobs[0].id, 'pc1/c-1', 'an allowed card isn’t asked about again');
  at += 9000;
  say({ do: 'look' });
  at += 9000;
  l.tidy();
  assert.ok(!h.jobs[0].closed);
  at += 2000;
  l.tidy();
  assert.ok(h.jobs[0].closed);
  assert.equal(say({ do: 'look' }, 'ipad').state, 'off');
  say({ do: 'start' }, 'ipad');
  await soon();
  assert.equal(say({ do: 'look' }, 'ipad').state, 'on');
  say({ do: 'stop' }, 'ipad');
  assert.ok(h.jobs[1].closed);
  h.fail = new ClientTrouble('Nobody at that computer said yes.', true);
  say({ do: 'start' });
  await soon();
  assert.deepEqual([say({ do: 'look' }).state, say({ do: 'look' }).note], ['off', 'Nobody at that computer said yes.']);
  h.fail = null;
  h.shut = true;
  assert.deepEqual(
    [say({ do: 'look' }).can, say({ do: 'look' }).stopped, say({ do: 'start' }).status],
    [false, 'Studio Mac', 409],
    'stopped at the computer',
  );
  h.shut = false;
  assert.equal(say({ do: 'look' }).stopped, undefined);
  h.on = false;
  assert.equal(say({ do: 'look' }).stopped, undefined, 'a computer that’s off isn’t stopped');
  assert.equal(say({ do: 'look' }).can, false);
  assert.equal(say({ do: 'start' }).status, 409);
  assert.deepEqual([...l.real(E)], ['c-1'], 'its cords stay hers while the computer is off');
  h.cards = ['new'];
  assert.deepEqual(
    [[...l.real(E)], say({ do: 'look' }).old],
    [['c-1'], true],
    'and after it was taken off the list there',
  );
  h.cards = ['c-1'];
  assert.equal(say({ do: 'forget' }).status, 409);
  h.cards = [];
  assert.equal(say({ do: 'forget' }).real, undefined);
  assert.equal(l.real(E).size, 0);
});

test('only an owner’s own desk reaches lamps', async (t) => {
  const env = { ...POLICY_ENV, OWNER_EMAILS: E },
    h = home(),
    lamps = makeRoomLights({
      db: new DatabaseSync(':memory:'),
      clients: h.clients,
      cardOf: () => ({ name: 'Lights', board: 'Party' }),
    });
  t.after(() => lamps.close());
  const mine = await bootAuth(t, { lamps, env }),
    ask = (w) =>
      w.call('/desk/api/lights/c-1', {
        method: 'POST',
        body: { do: 'look', by: 'x' },
        headers: { 'content-type': 'application/json', origin: w.base },
      });
  assert.notEqual((await ask(mine)).status, 200, 'signed out');
  await mine.call('/login');
  const r = await ask(mine);
  assert.equal(r.status, 200);
  const friend = await bootAuth(t, { lamps, env, dev: 'friend@example.com' });
  await friend.call('/login');
  assert.equal((await ask(friend)).status, 404);
});

test('what lamps are asked for: the picture’s colours, as a screen has them, times Brightness', () => {
  const a = askFor(
    [],
    4,
    {
      colours: [
        [1, 0, 0],
        [0, 0, 1],
      ],
      bright: 1,
    },
    0.5,
  );
  assert.equal(a.lamps.length, 4);
  assert.ok(a.lamps.flat().every((v) => v >= 0 && v <= 1));
  assert.ok(Math.abs(Math.max(...a.lamps[0]) - 0.735) < 0.01, 'half the light looks like 0.735');
  assert.deepEqual(
    askFor(
      a.full,
      4,
      {
        colours: [
          [0, 0, 1],
          [1, 0, 0],
        ],
        bright: 1,
      },
      0.5,
    ).lamps,
    a.lamps,
    'and two colours don’t swap for nothing',
  );
});
