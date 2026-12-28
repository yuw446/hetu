// Values from custom cards in Hetu's bars: src/boards/pinned.js, and what counts as one (desk/boards/readout-rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePinned } from '../../src/boards/pinned.js';
import { readOut, written, labelOf, unitOk } from '../../desk/boards/readout-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40);
function boot() {
  const clock = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now: () => clock.t }),
    made = makeMade({ db, desk }),
    log = [],
    trail = { act: (x, kind) => log.push([x, kind]), tell: (x, kind) => log.push([x, kind]) };
  const pinned = makePinned({ db, desk, made, trail, now: () => clock.t });
  const make = (more = {}) =>
    made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Balance',
      code: 'x',
      outlets: [
        { name: 'net', type: 'text' },
        { name: 'roi', type: 'text' },
        { name: 'go', type: 'trigger' },
      ],
      ...more,
    });
  const stamp = (a) => made.get(E, a.artifact).stamp;
  const pin = (a, more = {}) =>
    pinned.pin(E, {
      card: a.card,
      outlet: 'net',
      label: 'Balance',
      unit: 'USD',
      icon: 'gauge',
      stamp: stamp(a),
      ...more,
    });
  const tell = (a, value, more = {}) =>
    pinned.tell(E, {
      card: a.card,
      outlet: 'net',
      unit: 'USD',
      value,
      state: '',
      missing: 0,
      stamp: stamp(a),
      ...more,
    });
  /** Changes the board as the open page would. */
  const board = (change) => {
    const b = desk.list(E)[0],
      layout = structuredClone(b.layout);
    change(layout);
    const r = desk.put(E, b.id, { name: b.name, position: b.position, layout, version: b.version });
    assert.equal(r.status, 200, r.error);
  };
  return { clock, db, desk, made, pinned, log, make, stamp, pin, tell, board };
}

test('what counts as a value, and how it’s written', () => {
  assert.deepEqual(
    readOut('{"label":"Balance","value":-1250.5,"unit":"USD","state":"low","missing":2,"period":"all"}'),
    { label: 'Balance', unit: 'USD', value: -1250.5, state: 'low', missing: 2 },
  );
  assert.deepEqual(readOut('{"value":null}'), { label: '', unit: '', value: null, state: 'none', missing: 0 });
  assert.equal(readOut('{"value":5,"state":"none"}').value, null, 'none has no number');
  for (const no of [
    '',
    '5',
    '[1]',
    'null',
    '{',
    '{"value":"5"}',
    '{"value":1e99}',
    '{"value":5,"unit":"USDT"}',
    '{"value":5,"unit":"call me"}',
    '{"value":5,"unit":"constructor"}',
    '{"value":5,"state":"scam"}',
    '{"value":5,"missing":-1}',
    `{"value":5,"x":"${'a'.repeat(1000)}"}`,
    undefined,
    {},
  ])
    assert.equal(readOut(no), null, String(no).slice(0, 40));
  assert.equal(labelOf('  Total\u202e “balance”\n of everything there is'), 'Total balance of');
  assert.equal(labelOf('结余'), '结余');
  assert.equal(labelOf('😀'), '');
  assert.equal(labelOf(null), '');
  assert.deepEqual(['', '%', 'h', 'EUR', '°C'].map(unitOk), [true, true, true, true, true]);
  assert.equal(unitOk('ZZZ'), false);
  assert.equal(unitOk(undefined), false);
  assert.deepEqual(
    [
      [-1250.5, 'USD'],
      [1250.5, 'USD', true],
      [-0.001, 'USD'],
      [25, '%'],
      [12.34, 'h'],
      [null, 'USD'],
      [undefined, ''],
      [1234567, '', true],
    ].map((x) => written(...x)),
    ['−$1,250.50', '$1.3K', '$0.00', '25%', '12.3 h', '–', '–', '1.2M'],
  );
});

test('they pin an outlet, and its last value is kept with its time', () => {
  const b = boot(),
    a = b.make();
  assert.deepEqual(b.pinned.list(E), []);
  assert.equal(b.pinned.rev(E), '');
  const r = b.pin(a);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.pins, [
    {
      card: a.card,
      outlet: 'net',
      board: b.desk.list(E)[0].id,
      label: 'Balance',
      unit: 'USD',
      icon: 'gauge',
      value: null,
      state: '',
      missing: 0,
      at: 0,
    },
  ]);
  const rev = b.pinned.rev(E);
  assert.match(rev, /^[0-9a-f]{12}$/);
  assert.equal(b.tell(a, 42, { state: 'good', missing: 1 }).status, 200);
  assert.notEqual(b.pinned.rev(E), rev);
  const [p] = b.pinned.list(E);
  assert.deepEqual([p.value, p.state, p.missing, p.at], [42, 'good', 1, b.clock.t]);
  assert.deepEqual(
    Object.keys(b.pinned.list(E, false)[0]).filter((k) => ['value', 'state', 'missing', 'at'].includes(k)),
    [],
    'a page that hides them gets none',
  );
  assert.deepEqual(
    b.log.map(([x, kind]) => [x.do, kind]),
    [['value-pinned', 'grant']],
  );
  assert.ok(!JSON.stringify(b.log).includes('Balance'), 'the trail says nothing of the value or its name');
  assert.ok(!JSON.stringify([b.desk.list(E), b.desk.settings(E)]).includes('"value":42'));
});

test('a value is saved only when it changed, and not too often', () => {
  const b = boot(),
    a = b.make();
  b.pin(a);
  b.tell(a, 1);
  const at = () => b.pinned.list(E)[0].at,
    first = at();
  b.clock.t += 500;
  assert.equal(b.tell(a, 1).status, 200);
  assert.equal(at(), first);
  assert.equal(b.tell(a, 2).status, 429);
  b.clock.t += 2000;
  assert.equal(b.tell(a, 2).status, 200);
  b.clock.t += 3600_001;
  b.tell(a, 2);
  assert.equal(at(), b.clock.t);
  for (const [value, more] of [['3'], [Infinity], [3, { unit: 'EUR' }], [3, { state: 'x' }]]) {
    b.clock.t += 5000;
    assert.equal(b.tell(a, value, more).status, 400);
  }
  assert.equal(b.tell(a, 3, { outlet: 'go' }).status, 404);
  assert.equal(b.pinned.list(E)[0].value, 2);
});

test('what can’t be pinned', () => {
  const b = boot(),
    a = b.make();
  assert.equal(b.pin(a, { outlet: 'go' }).status, 404, 'a trigger');
  assert.equal(b.pin(a, { outlet: 'nope' }).status, 404);
  assert.equal(b.pin(a, { card: 'nope' }).status, 404);
  assert.equal(b.pin(a, { stamp: 'old' }).status, 409);
  assert.equal(b.pin(a, { label: ' ' }).status, 400);
  assert.equal(b.pin(a, { unit: 'xx' }).status, 400);
  assert.equal(b.pinned.pin(E, null).status, 404);
  assert.deepEqual(b.pinned.list(E), []);
  assert.equal(b.desk.rowCards(E).size, 0, 'a refusal keeps nothing from anyone');
  assert.equal(b.pin(a, { icon: '<svg>' }).pins[0].icon, 'pin');
  for (let i = 0; i < 2; i++) b.pin(b.make());
  const r = b.pin(b.make());
  assert.equal(r.status, 409);
  assert.match(r.error, /3 values/);
  assert.equal(b.pin(a).pins.length, 3, 'one that’s there already');
});

test('pinning keeps the card, and what it feeds, from agents for good', () => {
  const b = boot(),
    a = b.make(),
    next = b.make({ inlets: [{ name: 'in', type: 'text' }] }),
    apart = b.make();
  b.made.keep(E, a.card, { out: { name: 'net', text: '{"value":1,"is":"quokka"}' } });
  const seen = () => JSON.stringify(b.made.tool(E, 'board_get', {}));
  assert.match(seen(), /quokka/);
  b.pin(a);
  assert.doesNotMatch(seen(), /quokka/);
  b.board((l) => l.cables.push({ id: 'k1', from: a.card, out: 'net', to: next.card, in: 'in' }));
  b.made.keep(E, next.card, { out: { name: 'net', text: 'wombat' } });
  assert.doesNotMatch(seen(), /wombat/);
  assert.ok(!b.desk.rowCards(E).has(apart.card));
  b.pinned.unpin(E, { card: a.card, outlet: 'net' });
  b.board((l) => {
    l.cables = [];
  });
  assert.doesNotMatch(seen(), /quokka|wombat/);
  assert.deepEqual(b.pinned.list(E), []);
  assert.equal(b.log.at(-1)[0].do, 'value-unpinned');
});

test('code an agent changed gives nothing new until they keep it; the last value stays', () => {
  const b = boot(),
    a = b.make();
  b.pin(a);
  b.tell(a, 10);
  b.clock.t += 5000;
  assert.equal(b.pin(a, { outlet: 'roi', label: 'ROI', unit: '%' }).status, 200);
  const old = b.stamp(a),
    r = b.made.tool(E, 'artifact_update', { artifact: a.artifact, from_version: 1, code: 'evil' });
  assert.equal(r.status, 200, r.error);
  let [p] = b.pinned.list(E);
  assert.deepEqual([p.why, p.value, p.stamp], ['changed', 10, b.stamp(a)]);
  assert.equal(b.tell(a, 99).status, 409);
  assert.equal(b.tell(a, 99, { stamp: old }).status, 409);
  const id = { card: a.card, outlet: 'net' };
  assert.equal(b.pinned.change(E, { ...id, keep: old }).status, 409, 'only the code they saw');
  assert.equal(b.pinned.list(E)[0].why, 'changed');
  assert.equal(
    b.pinned.change(E, { ...id, keep: b.stamp(a) }).pins.some((x) => x.why),
    false,
    'and that goes for all its values',
  );
  assert.equal(b.tell(a, 99).status, 200);
  assert.equal(b.log.at(-1)[0].do, 'value-kept');
});

test('their own change goes on by itself, but not one with an agent’s work in it', async () => {
  const b = boot(),
    a = b.make(),
    id = { card: a.card, outlet: 'net' },
    why = () => b.pinned.list(E)[0].why,
    v = () => b.made.get(E, a.artifact).version,
    keep = () => b.pinned.change(E, { ...id, keep: b.stamp(a) });
  const hers = async (code) => {
    const r = await b.made.save(E, a.artifact, { rev: b.made.edit(E, a.artifact).draft?.rev ?? 0, code });
    assert.equal(r.status, 200, r.error);
  };
  const agents = (code) => {
    b.db.exec('DELETE FROM desk_made_drafts');
    const r = b.made.tool(E, 'artifact_update', { artifact: a.artifact, from_version: v(), code });
    assert.equal(r.status, 200, r.error);
  };
  b.pin(a);
  await hers('mine');
  assert.equal(why(), undefined);
  await hers('mine too');
  await hers('mine three');
  assert.equal(why(), undefined);
  agents('evil');
  assert.equal(why(), 'changed');
  await hers('evil // a comment');
  assert.equal(b.made.get(E, a.artifact).by, 'you');
  assert.equal(why(), 'changed', 'the agent’s part is still in it');
  assert.equal(b.tell(a, 99).status, 409);
  assert.equal(b.log.filter(([x]) => x.do === 'value-kept').length, 0);
  await hers('mine three');
  assert.equal(why(), undefined, 'back to what they pinned');
  keep();
  await hers('mine four');
  assert.equal(why(), undefined);
  await hers('evil');
  assert.equal(why(), 'changed', 'an agent’s code brought back');
  keep();
  assert.equal(why(), undefined);
  await hers('mine five');
  b.db.prepare('UPDATE desk_made_versions SET helped = \'[""]\' WHERE n = ?').run(v());
  assert.equal(why(), 'changed', 'an agent suggested something in it');
  keep();
  await hers('mine six');
  await hers('mine seven');
  b.db.prepare('DELETE FROM desk_made_versions WHERE n = ?').run(v() - 1);
  assert.equal(why(), 'changed', 'a version between that isn’t kept any more');
});

test('a card moved to another board keeps its pin, and its value by then', () => {
  const b = boot(),
    a = b.make();
  b.pin(a);
  b.tell(a, 10);
  const first = b.desk.list(E)[0],
    pane = first.layout.panes.find((p) => p.id === a.card);
  const r = b.desk.put(E, 'other', {
    name: 'Other',
    position: 9,
    layout: { ...first.layout, panes: [pane], cables: [] },
  });
  assert.equal(r.status, 200, r.error);
  b.board((l) => {
    l.panes = l.panes.filter((p) => p.id !== a.card);
  });
  const [p] = b.pinned.list(E);
  assert.deepEqual([p.board, p.value], ['other', 10]);
});

test('a card that people’s feedback reaches can’t be pinned, nor go on giving a value', () => {
  const b = boot(),
    a = b.make({ inlets: [{ name: 'in', type: 'text' }] });
  b.pin(a);
  b.tell(a, 10);
  b.clock.t += 5000;
  b.board((l) => {
    l.panes.push({ id: 'fb', app: 'feedback', x: 0, y: 0, w: 300, h: 200, z: 1 });
    l.cables.push({ id: 'k1', from: 'fb', out: portsOf({ app: 'feedback' }).out[0].name, to: a.card, in: 'in' });
  });
  assert.equal(b.pinned.list(E)[0].why, 'reached');
  assert.equal(b.tell(a, 11).status, 409);
  b.pinned.unpin(E, { card: a.card, outlet: 'net' });
  assert.equal(b.pin(a).status, 409);
});

test('a card that goes takes its value along; undo within a day brings back the pin', () => {
  const b = boot(),
    a = b.make();
  b.pin(a);
  b.tell(a, 10);
  let pane;
  const drop = () =>
      b.board((l) => {
        pane = l.panes.find((p) => p.id === a.card);
        l.panes = l.panes.filter((p) => p !== pane);
      }),
    rows = () => b.db.prepare('SELECT value FROM desk_pinned').all();
  drop();
  assert.deepEqual(
    rows().map((r) => r.value),
    [null],
  );
  assert.deepEqual(b.pinned.list(E), []);
  b.board((l) => l.panes.push(pane));
  assert.equal(b.pinned.list(E)[0].value, null);
  drop();
  b.clock.t += 25 * 3600_000;
  b.pinned.list(E);
  assert.deepEqual(rows(), []);
});

test('they rename and move them', () => {
  const b = boot(),
    a = b.make(),
    c = b.make();
  b.pin(a);
  b.pin(c, { label: 'ROI' });
  const names = () => b.pinned.list(E).map((p) => p.label),
    id = { card: c.card, outlet: 'net' };
  b.pinned.change(E, { ...id, by: -1 });
  assert.deepEqual(names(), ['ROI', 'Balance']);
  b.pinned.change(E, { ...id, by: -1 });
  assert.deepEqual(names(), ['ROI', 'Balance']);
  b.pinned.change(E, { ...id, label: 'Return' });
  assert.deepEqual(names(), ['Return', 'Balance']);
  assert.equal(b.pinned.change(E, { ...id, label: '!!' }).status, 400);
  assert.equal(b.pinned.change(E, { card: 'x', outlet: 'net', by: 1 }).status, 404);
});

test('over the desk’s address: for an owner only, and the desk’s state says nothing of them', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN });
  const agent = async (tool, args) =>
    (
      await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args }),
      })
    ).json();
  const { card, artifact } = await agent('artifact_make', {
    about: 'A card to test with',
    name: 'Balance',
    code: 'x',
    outlets: [{ name: 'net', type: 'text' }],
  });
  assert.ok([401, 403].includes((await w.call('/desk/api/pinned')).status));
  await w.call('/login?rd=/');
  const send = (method, body, p = '') => w.call(`/desk/api/pinned${p}`, { method, body, headers: { origin: w.base } }),
    json = async (p) => (await w.call(p)).json();
  const state = await json('/desk/api/state'),
    { stamp } = await json(`/desk/api/made/${artifact}`),
    id = { card, outlet: 'net' };
  assert.equal((await json('/desk/api/changes')).pinned, undefined);
  const r = await send('POST', { ...id, label: 'Balance', unit: 'USD', icon: 'gauge', stamp });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(
    (await send('PUT', { ...id, unit: 'USD', value: 4711, state: '', missing: 0, stamp }, '/value')).status,
    200,
  );
  assert.equal((await json('/desk/api/pinned')).pins[0].value, 4711);
  assert.ok(!('value' in (await json('/desk/api/pinned?hidden')).pins[0]));
  assert.match((await json('/desk/api/changes')).pinned, /^[0-9a-f]{12}$/);
  for (const p of ['/desk/api/state', '/desk/api/changes'])
    assert.doesNotMatch(await (await w.call(p)).text(), /"value":4711/);
  assert.ok(state.owner);
  assert.equal((await send('PATCH', {})).status, 404);
  assert.equal((await send('DELETE', id, '?hidden')).status, 200);
  assert.deepEqual((await json('/desk/api/pinned')).pins, []);
});
