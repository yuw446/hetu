// An agent moves cards to another board (board_move_cards, src/custom/made-carry.js), through the tools and the desk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../../desk/boards/layout.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  pane = (id, app, i = 0, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into }),
  ids = (l) => l.panes.map((p) => p.id).sort();

/** Two boards, Room and Attic, and an AI that is connected. */
async function world(t) {
  const w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, adminToken: ADMIN, records: true });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const { conn } = w.auth.connections(FRAN)[0];
  w.tool = async (tool, args) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.send = async (path, method, body) => {
    const r = await w.call(path, { method, body, headers: { origin: w.base } });
    return { status: r.status, ...(await r.json()) };
  };
  w.idOf = (r) => /access_ask with refusal "([\w-]{12})"/.exec(r.message)?.[1];
  w.waits = () => w.live.state(FRAN).access;
  /** The refused call is asked about, and Fran answers yes. */
  w.allow = async (no) => {
    assert.ok(w.idOf(no), no.message);
    const q = await w.tool('access_ask', { refusal: w.idOf(no), why: 'Tidier' }),
      row = w.waits()[0];
    assert.equal((await w.send('/desk/api/ais/access', 'POST', { id: q.asked, yes: true })).status, 200, q.message);
    return row;
  };
  w.board = (id, panes, cables = [], more = {}) => {
    const had = w.desk.list(FRAN).find((b) => b.id === id),
      r = w.desk.put(FRAN, id, {
        name: id[0].toUpperCase() + id.slice(1),
        position: 3,
        ...(had ? { version: had.version } : {}),
        layout: migrate({ panes, deck: panes.map((p) => p.id), cables, ...more }),
      });
    assert.equal(r.status, 200, r.error);
  };
  w.on = (id) => w.desk.list(FRAN).find((b) => b.id === id).layout;
  w.move = (cards, more = {}) => w.tool('board_move_cards', { board: 'room', cards, to: 'attic', ...more });
  /** Custom cards made by an agent, as panes for a board. */
  const service = w.made;
  w.made = async (...names) => {
    const r = await w.tool('artifact_make', {
      about: 'A card to test with',
      name: 'Chart',
      not_these: [],
      why_new: 'It’s for this test.',
      code: '<p>x</p>',
      place: false,
      inlets: [{ name: 'in', type: 'text', label: 'In' }],
      outlets: [{ name: 'out', type: 'text', label: 'Out' }],
    });
    assert.ok(r.artifact, r.message);
    const { ports } = service.get(FRAN, r.artifact);
    return names.map((id, i) => pane(id, 'made', i, { made: r.artifact, title: 'Chart', ports }));
  };
  return w;
}

test('custom cards go at once, with their ids, what they saved and the cords between them', async (t) => {
  const w = await world(t);
  w.board('room', await w.made('p-a', 'p-b', 'p-c'), [
    cord('p-a', 'out', 'p-b', 'in'),
    cord('p-b', 'out', 'p-c', 'in'),
  ]);
  w.board('attic', [pane('p-z', 'slider')]);
  const r = await w.move(['p-a', 'p-b']);
  assert.equal(r.status, 200, r.message);
  assert.deepEqual([ids(w.on('room')), ids(w.on('attic'))], [['p-c'], ['p-a', 'p-b', 'p-z']]);
  assert.deepEqual(
    w.on('attic').cables.map((c) => [c.from, c.to]),
    [['p-a', 'p-b']],
  );
  assert.deepEqual([r.moved, r.from.cards_left, r.board.id], [2, 1, 'attic']);
  assert.deepEqual(
    r.unplugged.map((c) => [c.from, c.out, c.to, c.in]),
    [['p-b', 'out', 'p-c', 'in']],
  );
  assert.deepEqual(r.cards.map((c) => c.id).sort(), ['p-a', 'p-b']);
  assert.ok(w.desk.history.newest(FRAN, 'room') && w.desk.history.newest(FRAN, 'attic'));
  assert.equal((await w.move(['p-a', 'p-b'], { board: 'attic', to: 'room' })).status, 200, 'and back');
  assert.deepEqual(ids(w.on('room')), ['p-a', 'p-b', 'p-c']);
});

test('with a built-in card among them Fran allows the move, once and for these cards', async (t) => {
  const w = await world(t),
    [a] = await w.made('p-a');
  w.board('room', [a, pane('p-1', 'slider', 1), pane('p-2', 'wave', 2)], [cord('p-1', 'level', 'p-2', 'speed')]);
  w.board('attic', []);
  const no = await w.move(['p-a', 'p-1']);
  assert.equal(no.status, 400);
  assert.equal(w.on('attic').panes.length, 0);
  const row = await w.allow(no);
  assert.equal(row.asks, 'Move 2 cards from “Room” to “Attic”?');
  assert.equal(row.does, '“Chart” and “Slider”, with what’s in them. Unplugs 1 cord to cards that stay.');
  assert.equal((await w.move(['p-2'])).status, 400, 'not for another card');
  assert.equal((await w.move(['p-1', 'p-a'])).status, 200);
  assert.deepEqual(ids(w.on('attic')), ['p-1', 'p-a']);
  assert.equal((await w.move(['p-1', 'p-a'], { board: 'attic', to: 'room' })).status, 400, 'once');
});

test('a yes ends when one of the cards changed', async (t) => {
  const w = await world(t);
  w.board('room', [pane('p-1', 'wave')]);
  w.board('attic', []);
  await w.allow(await w.move(['p-1']));
  w.board('room', [pane('p-1', 'wave', 0, { shape: 'saw' })]);
  assert.equal((await w.move(['p-1'])).status, 400);
  assert.deepEqual(ids(w.on('room')), ['p-1']);
});

test('while Fran sees changes first, a move of custom cards asks too', async (t) => {
  const w = await world(t);
  w.board('room', await w.made('p-a'));
  w.board('attic', []);
  assert.equal((await w.send('/desk/api/ais/boards', 'PUT', { on: true })).status, 200);
  const no = await w.move(['p-a']);
  assert.match(no.message, /see changes to boards first/);
  await w.allow(no);
  assert.equal((await w.move(['p-a'])).status, 200);
  assert.deepEqual(ids(w.on('attic')), ['p-a']);
});

test('a board without room for them: Fran makes it, and then they go', async (t) => {
  const w = await world(t);
  w.board('room', await w.made('p-a', 'p-b', 'p-c'));
  w.board(
    'attic',
    Array.from({ length: 38 }, (_, i) => pane(`s-${i}`, 'slider', i)),
  );
  const all = ['p-a', 'p-b', 'p-c'],
    row = await w.allow(await w.move(all));
  assert.equal(row.asks, 'Let “Attic” hold 80 cards?');
  assert.match(row.does, /^It holds 40 and has 38, so 3 more don’t fit\./);
  assert.equal((await w.move(all)).status, 200);
  assert.equal(w.on('attic').panes.length, 41);
  w.board(
    'room',
    Array.from({ length: 120 }, (_, i) => pane(`t-${i}`, 'slider', i)),
    [],
    { most: 160 },
  );
  const top = await w.move(ids(w.on('room')));
  assert.match(top.message, /160 cards at most/);
  assert.equal(w.idOf(top), undefined);
});

test('what stays Fran’s: sensitive cards, also in a stack or at a cord, keys, and In and Out of a board that’s a card', async (t) => {
  const w = await world(t),
    [a, b, c] = await w.made('p-a', 'p-b', 'p-c');
  const still = async (cards, says) => {
    const was = JSON.stringify([w.on('room'), w.on('attic')]),
      r = await w.move(cards);
    assert.notEqual(r.status, 200);
    assert.match(r.message, says);
    assert.equal(w.idOf(r), undefined, 'and there’s nothing to ask');
    assert.equal(JSON.stringify([w.on('room'), w.on('attic')]), was);
  };
  w.board(
    'room',
    [
      pane('p-f', 'folder', 5, { title: 'Pile' }),
      { ...a, folder: 'p-f' },
      { ...b, folder: 'p-f' },
      c,
      pane('p-k', 'key', 7),
    ],
    [cord('p-c', 'out', 'p-a', 'in')],
  );
  w.board('attic', []);
  w.desk.locks.set(FRAN, ['p-a'], 'locked');
  await still(['p-a'], /sensitive/);
  await still(['p-f'], /sensitive/);
  await still(['p-c'], /sensitive/);
  w.desk.locks.set(FRAN, ['p-a'], '');
  await still(['nope', 'p-c'], /no card nope/);
  await still(['p-k'], /Key cards/);
  assert.equal((await w.move(['p-f'])).status, 200, 'a stack takes along what’s in it');
  assert.deepEqual(ids(w.on('attic')), ['p-a', 'p-b', 'p-f']);

  w.board('room', [pane('p-in', 'enter')]);
  w.board('desk2', [pane('p-ch', 'chain', 0, { board: 'attic', title: 'Attic' })]);
  await still(['p-in'], /In or an Out card/);
  assert.match((await w.move(['p-in'], { to: 'room' })).message, /already/);
  assert.match((await w.move(['p-in'], { to: 'nowhere' })).message, /no board called/);
  assert.match((await w.move([], {})).message, /1 to 160/);
});

test('a cord cut on the way to a Live card is asked about, and a Live card with all that feeds it isn’t changed', async (t) => {
  const w = await world(t);
  w.board('room', await w.made('p-a', 'p-b'), [cord('p-a', 'out', 'p-b', 'in')]);
  w.board('attic', []);
  w.desk.locks.setLive(FRAN, ['p-b'], true);
  const no = await w.move(['p-a']);
  assert.match(no.message, /which is Live/);
  assert.equal(w.on('attic').panes.length, 0);
  assert.equal((await w.move(['p-a', 'p-b'])).status, 200);
  assert.ok(w.desk.locks.lives(FRAN).has('p-b'));
});
