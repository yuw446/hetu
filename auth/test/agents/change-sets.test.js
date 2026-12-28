// New code of several cards that an AI on Hetu's MCP says goes together (src/agents/change-sets.js): all of it is used, or none, and one Undo takes it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goesSay, pressAt, pressOf } from '../../desk/custom/goes-with.js';
import { GRAPH, POLICY_ENV } from '../helpers.js';
import { E as FRAN, boot } from './agent-boot.js';

const ADMIN = 'a'.repeat(40);
const code = (words) => `<p>${words}</p>`,
  OUT = [{ name: 'wave', type: 'text' }],
  IN = [{ name: 'wave', type: 'text' }];

/** Two cards on one board, and an AI that's connected. on: AIs ask before they change boards. */
async function world(t, { on = false, ...more } = {}) {
  const w = (await boot(t, { records: true, env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, site: more })).site;
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  w.conn = w.auth.connections(FRAN)[0].conn;
  w.tool = async (tool, args = {}, conn = w.conn) => {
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
  w.press = (body) => w.send('/desk/api/ais/boards', 'POST', body);
  w.gate = () => w.live.state(FRAN).gate;
  w.goes = async (id) => (await (await w.call('/desk/api/changes')).json()).offered.find((o) => o.id === id)?.goes;
  assert.equal(w.desk.put(FRAN, 'room', { name: 'Room', position: 3, layout: { panes: [], cables: [] } }).status, 200);
  const make = async (name) => {
    const r = w.made.tool(FRAN, 'artifact_make', { about: name, name, board: 'room', code: code('old') });
    assert.ok(r.card, JSON.stringify(r));
    return r;
  };
  [w.a, w.b, w.c] = [await make('Channels'), await make('Lamplight'), await make('Third')];
  if (on) assert.equal((await w.send('/desk/api/ais/boards', 'PUT', { on: true })).status, 200);
  w.now = (x) => w.made.get(FRAN, x.artifact).version;
  w.update = (x, more = {}, conn) =>
    w.tool('artifact_update', { artifact: x.artifact, from_version: w.now(x), code: code('new'), ...more }, conn);
  w.with = (x, y, more = {}, conn) => w.update(x, { goes_with: [y.artifact], ...more }, conn);
  w.cords = () => w.desk.list(FRAN).find((b) => b.id === 'room').layout.cables;
  w.wave = () => [{ from: w.a.card, out: 'wave', to: w.b.card, in: 'wave' }];
  return w;
}

test('nothing is in use until the last part is there, then all of it at once, with its cord and one Undo', async (t) => {
  const w = await world(t);
  const one = await w.with(w.a, w.b, { outlets: OUT });
  assert.equal(one.suggested, true, JSON.stringify(one));
  assert.deepEqual(one.waits_for, [w.b.artifact]);
  assert.equal(w.now(w.a), 1);
  const half = await w.goes(w.a.artifact);
  assert.match(goesSay(half).says[0], /goes with “Lamplight”, where Claude is still at work/);
  assert.equal(w.gate().offers.length, 0);

  const two = await w.with(w.b, w.a, { inlets: IN, cords: w.wave() });
  assert.equal(two.status, 200, two.message);
  assert.equal(two.suggested, undefined, JSON.stringify(two));
  assert.equal(two.version, 2);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [2, 2]);
  assert.equal(w.cords().length, 1);
  const [d] = w.gate().done;
  assert.equal(d.undo, true);
  assert.equal((await w.press({ do: 'undo', id: d.id })).status, 200);
  assert.equal(w.made.get(FRAN, w.a.artifact).code, code('old'));
  assert.equal(w.made.get(FRAN, w.b.artifact).code, code('old'));
  assert.equal(w.cords().length, 0);
  assert.equal((await w.press({ do: 'undo', id: d.id })).status, 409);
});

test('where AIs ask first, all of it is one suggestion, used from under a card or left as a whole', async (t) => {
  const w = await world(t, { on: true });
  await w.with(w.a, w.b);
  const two = await w.with(w.b, w.a);
  assert.equal(two.suggested, true);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [1, 1]);
  const goes = await w.goes(w.a.artifact);
  assert.equal(goesSay(goes).use, 'Use both');
  assert.equal(pressAt(goes), 'ais/boards');
  assert.equal(w.gate().offers.length, 1);
  assert.deepEqual(
    w.gate().offers[0].lines.map((l) => l.do),
    ['code', 'code'],
  );
  assert.equal((await w.press({ ...pressOf(goes, 'POST'), stamp: 'x' })).status, 409);
  assert.equal((await w.press(pressOf(goes, 'POST'))).status, 200);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [2, 2]);
  assert.equal((await w.tool('board_get', { board: 'room' })).your_suggestions[0].now, 'Fran applied it.');

  await w.with(w.a, w.b);
  await w.with(w.b, w.a);
  const [x] = w.gate().offers;
  assert.equal((await w.press({ do: 'cancel', id: x.id })).status, 200);
  assert.equal(await w.goes(w.a.artifact), undefined);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [2, 2]);
  assert.match((await w.tool('board_get', { board: 'room' })).your_suggestions[0].now, /cancelled/);
});

test('a part sent again takes its place, and asks again', async (t) => {
  const w = await world(t, { on: true });
  await w.with(w.a, w.b);
  await w.with(w.b, w.a);
  const [x] = w.gate().offers;
  const again = await w.update(w.a, { code: code('better') }); // without goes_with: it still belongs to the others
  assert.deepEqual(again.together?.slice().sort(), [w.a.artifact, w.b.artifact].sort(), JSON.stringify(again));
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  const [y] = w.gate().offers;
  assert.notEqual(y.id, x.id);
  assert.equal((await w.press({ do: 'apply', id: y.id, stamp: y.stamp })).status, 200);
  assert.equal(w.made.get(FRAN, w.a.artifact).code, code('better'));
});

test('when a cord can’t go in, nothing does, and the first part still waits', async (t) => {
  const w = await world(t);
  await w.with(w.a, w.b);
  const no = await w.with(w.b, w.a, { inlets: IN, cords: w.wave() });
  assert.equal(no.status, 400, JSON.stringify(no));
  assert.match(no.message, /wasn’t kept, and none of it is in use/);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [1, 1]);
  assert.equal(w.cords().length, 0);
  assert.ok(await w.goes(w.a.artifact));
  // The first is put right, then the second comes again.
  await w.update(w.a, { outlets: OUT });
  const yes = await w.with(w.b, w.a, { inlets: IN, cords: w.wave() });
  assert.equal(yes.version, 2, JSON.stringify(yes));
  assert.equal(w.cords().length, 1);
});

test('a part that was used by itself, or left, doesn’t hold the other one up as a half', async (t) => {
  const w = await world(t);
  await w.with(w.a, w.b);
  const { id: offer } = w.made.waitsOn(FRAN, w.a.artifact);
  assert.equal(w.made.leaveOffer(FRAN, w.a.artifact, { offer }).status, 200);
  assert.equal((await w.with(w.b, w.a)).waits_for?.[0], w.a.artifact, 'it’s a new set, that waits for its other part');
  assert.equal(w.now(w.b), 1);
  // Taken out of it, it goes in as any change does.
  const alone = await w.update(w.c, { goes_with: [] });
  assert.equal(alone.version, 2, JSON.stringify(alone));
});

test('only for cards on one board, of one AI, and with new code', async (t) => {
  const w = await world(t);
  const bad = async (x, more, why) => {
    const r = await w.update(x, more);
    assert.equal(r.status, 400, JSON.stringify(r));
    assert.match(r.message, why);
    assert.equal(w.made.waitsOn(FRAN, x.artifact), null);
  };
  await bad(w.a, { goes_with: [w.a.artifact] }, /names the other artifacts/);
  await bad(w.a, { goes_with: ['m-0000000000000000'] }, /one card, all on the same board/);
  await bad(w.a, { goes_with: w.b.artifact }, /list of artifacts/);
  await bad(w.a, { goes_with: [w.b.artifact], code: undefined, name: 'X' }, /go with new code/);
  assert.equal(w.desk.put(FRAN, 'hall', { name: 'Hall', position: 4, layout: { panes: [], cables: [] } }).status, 200);
  const far = w.made.tool(FRAN, 'artifact_make', { about: 'Far', name: 'Far', board: 'hall', code: code('old') });
  await bad(w.a, { goes_with: [far.artifact] }, /all on the same board/);

  // Another AI's change isn't part of it.
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const other = w.auth.connections(FRAN).find((c) => c.conn !== w.conn).conn;
  await w.with(w.a, w.b);
  const r = await w.update(w.b, {}, other);
  assert.equal(r.waits_for, undefined);
  assert.ok(!r.together);
  assert.equal(w.now(w.a), 1);
});

test('a new site keeps its own yes, and the rest waits for it', async (t) => {
  const w = await world(t);
  const one = await w.with(w.a, w.b, { hosts: ['example.com'], reasons: { 'example.com': 'The tides.' } });
  assert.equal(one.suggested, true, JSON.stringify(one));
  const two = await w.with(w.b, w.a);
  assert.equal(two.suggested, true);
  assert.match(two.next, /press of their own/);
  const [x] = w.gate().offers;
  assert.equal(x.stamp, undefined);
  assert.deepEqual(
    x.its.map((c) => c.name),
    ['Channels'],
  );
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: 'x' })).status, 409);
  assert.equal(goesSay(await w.goes(w.a.artifact)).first, true, 'its own card has the press');
  assert.equal(goesSay(await w.goes(w.b.artifact)).first, false);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [1, 1]);
});

test('an AI that read from a connected app lately gets no press for all of it', async (t) => {
  let read = false;
  const w = await world(t, { on: true, readLately: () => read });
  await w.with(w.a, w.b);
  await w.with(w.b, w.a);
  const [x] = w.gate().offers;
  read = true;
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.equal(w.gate().offers[0].stamp, undefined);
  assert.equal(w.gate().offers[0].its.length, 2);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [1, 1]);
});

test('when its AI is stopped, the change doesn’t wait as one any more', async (t) => {
  const w = await world(t, { on: true });
  await w.with(w.a, w.b);
  await w.with(w.b, w.a);
  const [x] = w.gate().offers;
  w.boardGate.stopFor(FRAN, w.conn);
  assert.equal((await w.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.deepEqual([w.now(w.a), w.now(w.b)], [1, 1]);
});
