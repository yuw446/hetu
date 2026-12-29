// Hetu's own open cards made somebody's own, and back (src/custom/own.js, desk/basics/owning.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { basic } from '../../src/basics/basics.js';
import { become, loose } from '../../desk/basics/owning.js';
import { beginningText } from '../../desk/agents/beginning.js';

const E = 'fran@example.com';
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  return { db, desk, made };
}
const slider = { kind: 'slider', keeps: { value: 0.4, low: -2, high: 8, x: 40, code: 'no' } };

test('a card made yours starts from Hetu’s code, with what it kept, and knows what it began as', async () => {
  const { db, made } = boot(),
    r = await made.own.mine(E, 's', slider);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(r.made.own, { kind: 'slider' });
  assert.deepEqual(r.made.ports, { in: [], out: [{ name: 'level', type: 'number', label: 'Level' }] });
  assert.equal(made.get(E, r.made.id).code, basic('slider').code);
  assert.deepEqual(made.card(E, 's').state, {
    value: 0.4,
    low: -2,
    high: 8,
    label: '',
    unit: '',
    step: 0,
    upright: false,
    look: 'line',
  });
  assert.equal(beginningText(made.beginning(E, r.made.id)), 'Hetu’s own card “Slider”, made yours');
  // The same card gets its own again, and another card one of its own, or a change to one would change both.
  assert.equal((await made.own.mine(E, 's', slider)).made.id, r.made.id);
  assert.notEqual((await made.own.mine(E, 't', slider)).made.id, r.made.id);
  db.prepare("UPDATE desk_made_versions SET code = code || ' ' WHERE id = ?").run(r.made.id);
  assert.notEqual((await made.own.mine(E, 'u', slider)).made.id, r.made.id);
  // Hetu's file has moved on since.
  db.prepare("UPDATE desk_made_own SET code = 'older' WHERE artifact = ?").run(r.made.id);
  assert.deepEqual(made.list(E).find((m) => m.id === r.made.id).own, { kind: 'slider', moved: true });
});

test('what a card keeps together on the board goes along too', async () => {
  const { made } = boot();
  await made.own.mine(E, 'f', { kind: 'filter', keeps: { id: 'f', x: 4, filter: { kind: 'noise', amount: 0.3 } } });
  assert.deepEqual(made.card(E, 'f').state, { kind: 'noise', amount: 0.3 });
  await made.own.mine(E, 'l', { kind: 'slider', keeps: { value: 0.4, dial: { label: 'Tide', unit: 'm', junk: 1 } } });
  const { label, unit, value, junk } = made.card(E, 'l').state;
  assert.deepEqual({ label, unit, value, junk }, { label: 'Tide', unit: 'm', value: 0.4, junk: undefined });
});

test('one that nobody changed is used again once no card has it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const { desk, made } = boot(),
    { made: first } = await made.own.mine(E, 's', slider),
    pane = { id: 's', app: 'made', made: first.id, title: 'Slider', ports: first.ports, x: 0, y: 0, w: 288, h: 168 };
  assert.equal(desk.put(E, 'b', { name: 'B', layout: { panes: [pane], cables: [] } }).status, 200);
  t.mock.timers.tick(120_000);
  const { made: second } = await made.own.mine(E, 't', slider);
  assert.notEqual(second.id, first.id, 'it is on a board');
  assert.equal(desk.change(E, 'b', (at) => void (at.panes = [])).status, 200);
  t.mock.timers.tick(120_000);
  assert.ok([first.id, second.id].includes((await made.own.mine(E, 'u', slider)).made.id));
});

test('only open cards can be made yours, and not a card that is custom already', async () => {
  const { desk, made } = boot();
  assert.equal((await made.own.mine(E, 's', { kind: 'key', keeps: {} })).status, 400);
  assert.equal((await made.own.mine(E, 's', { kind: 'constructor' })).status, 400);
  assert.equal((await made.own.mine(E, 'a/b', slider)).status, 400);
  const { board } = desk.look(E).length ? { board: desk.look(E)[0].id } : {};
  const on = made.tool(E, 'artifact_make', { ...(board ? { board } : {}), name: 'A', code: 'a' });
  assert.ok(on.card, JSON.stringify(on));
  assert.equal((await made.own.mine(E, on.card, slider)).status, 409);
  assert.equal(made.own.back(E, on.card).status, 404); // Hetu has no such card
  assert.equal(made.own.back(E, 'nowhere').status, 404);
});

test('its place on the board stays, and what only one of the two has goes', () => {
  const p = { id: 's', app: 'slider', x: 1, y: 2, w: 300, h: 168, name: 'Dim', folder: 'f', value: 0.4, low: -2 },
    ports = { in: [], out: [{ name: 'level', type: 'number' }] },
    mine = become(p, { app: 'made', made: 'a1', ports });
  assert.deepEqual(mine, {
    id: 's',
    x: 1,
    y: 2,
    w: 300,
    h: 168,
    name: 'Dim',
    folder: 'f',
    app: 'made',
    made: 'a1',
    ports,
  });
  assert.deepEqual(
    become({ ...mine, api: true, keeps: true }, { app: 'slider', value: 0.4, low: -2, high: undefined }),
    p,
  );
  const layout = {
    panes: [mine],
    cables: [
      { from: 's', out: 'level', to: 'r', in: 'level' },
      { from: 's', out: 'extra', to: 'r', in: 'level' },
    ],
  };
  assert.deepEqual(loose(layout, mine, { id: 's', app: 'slider' }), [layout.cables[1]]);
});
