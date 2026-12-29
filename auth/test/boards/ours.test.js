import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeOurs, OURS } from '../../src/boards/ours.js';
import { MAX_BOARDS } from '../../desk/boards/layout.js';
import { bootAuth } from '../helpers.js';

const E = 'marigold@example.com';
function wire({ db, desk, made }, extra = {}) {
  return makeOurs({
    db,
    desk,
    made,
    files: makeBoardFiles({ db, desk, made, patches: makePatches({ db, desk }) }),
    ...extra,
  });
}
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    ours = wire({ db, desk, made });
  desk.list(E);
  const on = (id) => desk.list(E).find((b) => b.id === id),
    row = (key) => ours.list(E).find((x) => x.key === key);
  const change = (id, fn) => {
    const b = structuredClone(on(id));
    fn(b);
    const r = desk.put(E, id, b);
    assert.equal(r.status, 200, r.error);
    return r.board;
  };
  return { db, desk, made, ours, on, row, change };
}

test('nobody gets one by itself; added, it’s there with its cards plugged in and allowed to run', async () => {
  const { desk, made, ours, row } = boot();
  assert.deepEqual(
    [ours.mine(E), desk.list(E).length, ours.list(E).map((x) => [x.name, x.board, x.closedAt])],
    [
      {},
      1,
      [
        ['Background music', undefined, undefined],
        ['洛书', undefined, undefined],
        ['Neotype Lab', undefined, undefined],
        ['Light bar', undefined, undefined],
      ],
    ],
  );
  const r = await ours.open('Marigold@Example.com', 'music');
  assert.deepEqual(
    [r.status, r.fresh, r.board.name, r.board.layout.panes.length, r.board.layout.cables.length],
    [200, true, 'Background music', 11, 16],
  );
  assert.deepEqual([r.ours, row('music').board], [{ [r.board.id]: 'music' }, r.board.id]);
  const all = new Map(made.list(E).map((a) => [a.id, a]));
  assert.ok(r.board.layout.panes.every((p) => all.has(p.made)));
  assert.ok(
    !r.board.layout.panes.some((p) => desk.given(E).card(p, r.board)),
    'none of its cards waits as a stranger’s',
  );
  assert.equal((await ours.open(E, 'music')).board.id, r.board.id, 'pressed again, it’s the same one');
  assert.equal((await ours.open(E, 'nothing')).status, 404);
});

test('closed, it’s on no list; brought back, it’s as it was left, with its versions and closed cards', async () => {
  const { desk, made, ours, on, row, change } = boot(),
    { board } = await ours.open(E, 'music'),
    id = board.id;
  const [first, second] = board.layout.panes;
  made.keep(E, second.id, { state: { mine: 1 } });
  change(id, (b) => {
    b.name = 'My music';
    b.layout.panes[1].x += 480;
  });
  change(id, (b) => {
    b.layout.panes = b.layout.panes.filter((p) => p.id !== first.id);
    b.layout.cables = b.layout.cables.filter((c) => ![c.from, c.to].includes(first.id));
  });
  const had = on(id),
    n = made.list(E).length,
    r = ours.close(E, id);
  assert.deepEqual([r.status, r.closed, r.first, r.ours], [200, 'music', true, {}]);
  assert.deepEqual([on(id), row('music').board, typeof row('music').closedAt], [undefined, undefined, 'number']);
  await desk.canCome(E);
  assert.ok(desk.near(E).has(second.id), 'what its cards keep isn’t cleared away');
  const back = await ours.open(E, 'music');
  assert.deepEqual(
    [back.status, back.fresh, back.board.id, back.board.name, back.board.position],
    [200, undefined, id, 'My music', had.position],
  );
  assert.deepEqual(back.board.layout.panes, had.layout.panes);
  assert.ok(back.board.version > had.version);
  assert.deepEqual(
    desk.closed.list(E, id).map((x) => x.pane.id),
    [first.id],
  );
  assert.equal(made.list(E).length, n);
  assert.equal(ours.close(E, id).first, false, 'the tip comes once');
  assert.equal(ours.close(E, 'desk'), null, 'any other board isn’t Hetu’s');
});

test('starting fresh puts a new one in its place, closed or on the desk, and makes no card twice', async () => {
  const { desk, made, ours, on, change } = boot(),
    a = (await ours.open(E, 'luoshu')).board,
    n = made.list(E).length;
  desk.put(E, 'b-later', { name: 'Later', position: 9, layout: {} });
  change(a.id, (b) => {
    b.layout.panes[0].x += 960;
  });
  const b = await ours.open(E, 'luoshu', { fresh: true });
  assert.deepEqual([b.status, on(a.id), b.board.position], [200, undefined, a.position]);
  assert.deepEqual(
    [b.board.layout.panes.length, b.board.layout.panes[0].x, made.list(E).length],
    [a.layout.panes.length, a.layout.panes[0].x, n],
  );
  ours.close(E, b.board.id);
  const c = await ours.open(E, 'luoshu', { fresh: true });
  assert.deepEqual([c.status, c.fresh, desk.away.all(E)], [200, true, []]);
  assert.deepEqual(
    [c.board.layout.panes.length, c.board.layout.cables.length],
    [30, 34],
    'all of 洛书, the cards about components too',
  );
  assert.deepEqual(desk.openAgain(E, b.board.id).status, 404);
});

test('a board from before of that name with its cards is theirs; one with only the name isn’t', async () => {
  const a = boot(),
    { board } = await a.ours.open(E, 'music');
  a.db.exec('DELETE FROM desk_ours');
  assert.deepEqual(a.ours.mine(E), { [board.id]: 'music' });
  assert.equal(a.row('music').newer, undefined);
  const b = boot();
  b.desk.put(E, 'b-1', { name: 'Background music', position: 3, layout: {} });
  assert.deepEqual([b.ours.mine(E), b.ours.close(E, 'b-1')], [{}, null]);
});

test('someone new gets the ones to start with, after their own boards, once; closed, one is in Settings', async (t) => {
  const seen = [],
    { call, desk } = await bootAuth(t, {
      dev: 'fran@example.com',
      records: true,
      welcome: true,
      ours: (x) => {
        const o = wire(x);
        return { ...o, start: (e) => (seen.push(e), o.start(e)) };
      },
    });
  await call('/login?rd=/');
  const state = async () => (await call('/desk/api/state')).json(),
    s = await state(),
    [neo, light] = ['Neotype Lab', 'Light bar'].map((n) => s.boards.find((b) => b.name === n));
  assert.deepEqual(
    [s.boards.map((b) => b.name), s.welcome, s.beside, s.ours],
    [
      ['Welcome', 'Desk', 'Neotype Lab', 'Light bar'],
      s.boards[0].id,
      [neo.id, light.id],
      { [neo.id]: 'neotype', [light.id]: 'lightbar' },
    ],
  );
  assert.ok(s.made.some((a) => a.name === 'Camera')); // their code is there in the same answer
  const again = await state();
  assert.deepEqual([again.beside, again.boards.length, seen.length], [undefined, 4, 1]);
  assert.equal(desk.list('fran@example.com').length, 4);
});
test('one closed or deleted doesn’t come back by itself, and one that can’t be added holds nothing up', async (t) => {
  const { ours, row, desk } = boot(),
    [id] = await ours.start(E);
  assert.equal(ours.close(E, id).first, true);
  assert.deepEqual([desk.list(E).length, !!row('neotype').closedAt, row('neotype').board], [2, true, undefined]);
  const said = t.mock.method(console, 'error', () => {}),
    b = boot(),
    bad = wire(b, { ours: [{ ...OURS[0], start: true, text: '{}' }, ...OURS.slice(2)] }),
    ids = await bad.start(E);
  assert.deepEqual([ids.length, said.mock.callCount(), b.desk.list(E).length], [2, 1, 3]);
});
test('the owner’s own board that one was made from isn’t taken for it', async () => {
  const { db, ours, desk } = boot(),
    [id] = await ours.start(E);
  db.exec('DELETE FROM desk_ours');
  assert.deepEqual([ours.mine(E), ours.close(E, id), desk.list(E).length], [{}, null, 3]);
});
/** Every text in a value, also in what a card saved, which is JSON in a text. */
function texts(v) {
  if (v && typeof v === 'object') return Object.values(v).flatMap(texts);
  if (typeof v !== 'string') return [];
  if (/^[{[]/.test(v))
    try {
      return texts(JSON.parse(v));
    } catch {
      /* A text that only starts like JSON */
    }
  return [v];
}
test('what everyone new gets needs nothing of theirs and says nothing of the owner’s', () => {
  for (const x of OURS.filter((o) => o.start)) {
    const { boards, code } = JSON.parse(x.text),
      kinds = new Set(boards.flatMap((b) => b.cards.map((c) => c.kind)));
    assert.deepEqual(
      [...kinds].filter((k) => !['made', 'button', 'slider', 'wave', 'folder'].includes(k)),
      [],
      `${x.name}: a kind of card that may need something`,
    );
    assert.ok(code.every((a) => !a.services && !/hetu\.(?:ask|fetch|key)\b/.test(a.code.join('\n'))));
    // A private word can't be known here: read what the cards saved before adding a file
    for (const t of texts([boards, code]))
      for (const [what, no] of [
        ['the owner’s name', /fran/i],
        ['an email address', /[\w.]+@[\w-]+\.[a-z]/i],
        ['the id of a card, a board or a custom card', /\b(?:p-[0-9a-z]{12,}|b-[0-9a-f]{16}|a[0-9a-f]{12})\b/i],
        ['a web address', /https?:\/\/(?!www\.w3\.org)/i],
        ['a network address', /\b\d{1,3}(?:\.\d{1,3}){3}\b|[\w-]\.local\b/i],
      ])
        assert.doesNotMatch(t, no, `${x.name}: ${what}`);
    // Fonts added to a Pixel font card come from someone's computer, under its licence
    for (const c of boards.flatMap((b) => b.cards))
      assert.deepEqual(JSON.parse(c.saved ?? '{}').added ?? [], [], `${x.name}: fonts from a computer`);
    assert.ok(x.text.length < 1_000_000);
  }
});

test('a newer file is said, and nothing changes by itself', async () => {
  const x = boot(),
    { board } = await x.ours.open(E, 'music'),
    next = wire(x, { ours: OURS.map((o) => ({ ...o, hash: `${o.hash}2` })) });
  assert.deepEqual(
    next.list(E).map((o) => o.newer),
    [true, undefined, undefined, undefined],
  );
  assert.deepEqual((await next.open(E, 'music')).board.layout, board.layout);
  await next.open(E, 'music', { fresh: true });
  assert.equal(next.list(E)[0].newer, undefined);
});

test('on a full desk it stays closed, and the last board can’t be closed', async () => {
  const { desk, ours } = boot(),
    { board } = await ours.open(E, 'music');
  desk.remove(E, 'desk');
  assert.equal(ours.close(E, board.id).status, 400);
  desk.put(E, 'b-0', { name: 'x', position: 0, layout: {} });
  ours.close(E, board.id);
  for (let i = 1; i < MAX_BOARDS; i++) desk.put(E, `b-${i}`, { name: 'x', position: i, layout: {} });
  for (const fresh of [false, true]) assert.equal((await ours.open(E, 'music', { fresh })).status, 400);
  desk.remove(E, 'b-1');
  assert.equal((await ours.open(E, 'music')).board.id, board.id);
});

test('on the page: the same address deletes a board or closes one of Hetu’s, and only their own', async (t) => {
  const { call: ask, desk, base } = await bootAuth(t, { dev: 'fran@example.com', ours: (x) => wire(x) });
  const call = (p, o = {}) => ask(p, { ...o, headers: { origin: base } });
  await call('/login?rd=/');
  const post = (body) => call('/desk/api/ours/music', { method: 'POST', body }),
    of = async (p) => (await call(p)).json();
  const { board } = await (await post({})).json(),
    state = await of('/desk/api/state');
  assert.deepEqual(state.ours, { [board.id]: 'music' });
  const gone = await (await call(`/desk/api/boards/${board.id}`, { method: 'DELETE' })).json();
  assert.deepEqual(gone, { ok: true, closed: 'music', first: true, ours: {} });
  assert.ok((await of('/desk/api/ours')).ours[0].closedAt);
  assert.equal((await (await post({})).json()).board.id, board.id);
  desk.put('fran@example.com', 'b-own', { name: 'Own', position: 4, layout: {} });
  assert.deepEqual(await (await call('/desk/api/boards/b-own', { method: 'DELETE' })).json(), { ok: true });
  assert.deepEqual(desk.away.all('other@example.com'), []);
});

test('an agent can’t change the code of a card while its board is closed, sensitive or not', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count }),
    ours = wire({ db, desk, made });
  desk.list(E);
  const { board } = await ours.open(E, 'music'),
    pane = board.layout.panes[0],
    art = () => made.get(E, pane.made);
  const send = (extra = {}) =>
    made.tool(E, 'artifact_update', {
      artifact: pane.made,
      code: `${art().code}<!-- new -->`,
      from_version: art().version,
      ...extra,
    });
  ours.close(E, board.id);
  const had = art();
  for (const x of [{}, { outlets: [] }, { only_suggest: true }])
    assert.match((await send(x)).message, /on a board that Fran closed/);
  assert.deepEqual([art().version, art().code], [had.version, had.code]);
  await ours.open(E, 'music');
  assert.equal((await send()).version, had.version + 1, 'back on the desk, it goes as before');
});

test('a suggestion that waited can’t be taken while the board is closed, and what the code can reach counts closed boards', async () => {
  const { desk, made, ours } = boot(),
    { board } = await ours.open(E, 'music'),
    id = board.layout.panes[0].made,
    a = made.get(E, id);
  await made.tool(E, 'artifact_update', {
    artifact: id,
    code: `${a.code}<!-- 2 -->`,
    from_version: a.version,
    only_suggest: true,
  });
  const [o] = made.offered(E);
  ours.close(E, board.id);
  const r = await made.takeOffer(E, id, { offer: o.offer, reach: o.reach });
  assert.deepEqual([r.status, made.get(E, id).version], [409, a.version]);
  assert.match(r.error, /Bring that back first/);
  await ours.open(E, 'music');
  assert.equal((await made.takeOffer(E, id, { offer: o.offer, reach: o.reach })).status, 200);
  assert.equal(desk.all(E).length, 2);
});

test('a sensitive card on a closed board stays guarded, and holds the board', async () => {
  const { desk, made, ours } = boot(),
    { board } = await ours.open(E, 'music'),
    p = board.layout.panes[0];
  desk.locks.set(E, [p.id], true);
  assert.equal(ours.close(E, board.id).status, 423);
  await desk.locks.during(
    () => {},
    () => ours.close(E, board.id),
  );
  assert.ok(desk.away.get(E, board.id));
  assert.equal(desk.locks.made(E, p.made).status, 423);
  assert.equal(ours.forget(E, 'music').status, 423);
  assert.equal((await ours.open(E, 'music', { fresh: true })).status, 423);
  assert.deepEqual([desk.list(E).length, made.get(E, p.made).id], [1, p.made]);
  assert.equal(
    (
      await desk.locks.during(
        () => {},
        () => ours.forget(E, 'music'),
      )
    ).status,
    200,
  );
});

test('a closed one can be deleted for good, and only a closed one', async () => {
  const { desk, ours, row } = boot(),
    { board } = await ours.open(E, 'music');
  assert.equal(ours.forget(E, 'music').status, 404);
  ours.close(E, board.id);
  const r = ours.forget(E, 'music');
  assert.deepEqual(
    [r.status, r.ours[0].closedAt, row('music').board, desk.away.all(E)],
    [200, undefined, undefined, []],
  );
  assert.equal(ours.forget(E, 'music').status, 404);
  assert.equal((await ours.open(E, 'music')).fresh, true);
});

test('brought back, its cards have the ports their code has by then, and no cord ends nowhere', async () => {
  const { desk, made, ours } = boot(),
    { board } = await ours.open(E, 'music'),
    c = board.layout.cables[0],
    p = board.layout.panes.find((x) => x.id === c.from),
    a = made.get(E, p.made);
  ours.close(E, board.id);
  desk.locks.artifacts((e, id) => (id === p.made ? { title: a.name, ports: { in: a.ports.in, out: [] } } : null)); // changed in the editor since, from another card of the same code
  const back = (await ours.open(E, 'music')).board;
  assert.deepEqual(back.layout.panes.find((x) => x.id === p.id).ports.out, []);
  assert.ok(!back.layout.cables.some((x) => x.from === p.id));
  assert.equal(back.layout.cables.length, board.layout.cables.filter((x) => x.from !== p.id).length);
});
