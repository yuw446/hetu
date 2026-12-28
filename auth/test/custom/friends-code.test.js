// Someone who isn't Hetu's owner changes the code of a card on their own desk: what they may, and what they get less of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade, GUEST_CODE } from '../../src/custom/made.js';
import { makeBroken } from '../../src/custom/broken.js';
import { makeGuestTurns } from '../../src/agents/guest-turns.js';
import { loads } from '../../src/custom/bring.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  G = 'friend@example.com',
  H = 'other@example.com',
  LIB = 'https://cdn.jsdelivr.net/npm/x@1/x.js',
  SITE = 'api.weather.example';
function boot() {
  const got = [],
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({
      db,
      desk,
      fetches: (e) => e === FRAN,
      fetchImpl: async (u) => {
        got.push(String(u));
        return new Response('window.X = 1;');
      },
    });
  for (const e of [FRAN, G, H]) desk.list(e);
  /** A card that came in a file, let run or not. */
  const card = async (e, code, { run = true, ...more } = {}) => {
    const { artifact } = made.takeIn(e, { name: 'Lamp', code, ...more });
    if (run) assert.equal((await made.letRun(e, artifact, made.get(e, artifact).stamp)).status, 200);
    return artifact;
  };
  const write = async (e, id, code, how = 'save', more = {}) => {
    const o = made.edit(e, id);
    assert.equal(o.status, 200, o.error);
    return made[how](e, id, { rev: o.draft.rev, code, ...more });
  };
  return { got, db, desk, made, card, write };
}

test('a friend tries, saves and goes back, on their own copy only, and it stays marked as someone else’s', async () => {
  const { made, card, write } = boot(),
    id = await card(G, '<p>one</p>'),
    hers = await card(FRAN, '<p>one</p>');
  assert.equal((await write(G, id, '<p>two</p>', 'draft', { run: true })).status, 200);
  assert.match(await made.draftPage(G, id), /two/);
  const s = await made.save(G, id, { rev: made.edit(G, id).draft.rev, code: '<p>two</p>' });
  assert.deepEqual([s.status, s.version], [200, 2]);
  assert.match(await made.page(G, id, 2), /two/);
  assert.equal(made.get(FRAN, hers).code, '<p>one</p>');
  assert.equal(made.list(G)[0].given, true);
  assert.equal((await write(G, id, '<p>one</p>', 'draft', { from: 1 })).status, 200);
  for (const [e, x] of [
    [G, hers],
    [H, id],
  ]) {
    assert.equal(made.edit(e, x).status, 404);
    assert.equal((await made.draft(e, x, { code: 'x', rev: 1 })).status, 404);
    assert.equal((await made.save(e, x, { code: 'x', rev: 1 })).status, 404);
    assert.equal(await made.draftPage(e, x), null);
  }
});

test('code that waits for a yes can’t be edited, tried or copied into another card', async () => {
  const { made, card, write } = boot(),
    id = await card(G, '<p>strange</p>', { run: false }),
    mine = await card(G, '<p>fine</p>');
  assert.equal(made.edit(G, id).status, 403);
  assert.equal((await made.save(G, id, { code: 'x', rev: 1 })).status, 403);
  assert.equal((await write(G, mine, '<p>strange</p>', 'draft', { run: true })).status, 403);
  assert.equal((await write(G, mine, '<p>strange</p>')).status, 403);
  assert.equal(await made.draftPage(G, mine), null);
  assert.equal(made.get(G, mine).version, 1);
});

test('nothing is got from the web for a friend, and code that needs it is never saved', async () => {
  const { got, made, card, write } = boot(),
    id = await card(G, '<p>one</p>'),
    code = `<script src="${LIB}"></script>`;
  for (const how of ['draft', 'save']) {
    const r = await write(G, id, code, how, { run: true });
    assert.equal(r.status, 403);
    assert.match(r.error, /loads something/);
  }
  assert.equal(await made.draftPage(G, id), null);
  assert.deepEqual([got.length, made.get(G, id).version], [0, 1]);
  const hers = await card(FRAN, code);
  assert.ok(hers);
  assert.equal(got.length, 1);
  assert.equal((await write(G, id, code)).status, 200, 'what the owner’s cards got is here');
  assert.equal(got.length, 1);
});

test('an older version that asks a site stays where it is', async () => {
  const { db, made, card, write } = boot(),
    id = await card(G, '<p>one</p>');
  assert.equal((await write(G, id, '<p>two</p>')).status, 200);
  db.prepare('UPDATE desk_made_versions SET hosts = ? WHERE email = ? AND id = ? AND n = 1').run(
    JSON.stringify([SITE]),
    G,
    id,
  );
  const r = await write(G, id, '<p>one</p>', 'draft', { from: 1 });
  assert.equal(r.status, 403);
  assert.match(r.error, /site/);
  assert.equal((await write(G, id, '<p>three</p>')).status, 200);
  assert.deepEqual(made.get(G, id).hosts, []);
});

test('a friend keeps ten versions, an owner fifty', async () => {
  const { made, card, write } = boot(),
    id = await card(G, '0'),
    hers = await card(FRAN, '0');
  for (let i = 1; i < 14; i++)
    for (const [e, x] of [
      [G, id],
      [FRAN, hers],
    ])
      assert.equal((await write(e, x, `v${i}`)).status, 200);
  assert.equal(made.edit(G, id).versions.length, 10);
  assert.equal(made.edit(FRAN, hers).versions.length, 14);
});

test('a friend’s room counts drafts and older versions, and is checked in the turn of the write', async () => {
  const { made, card, write } = boot(),
    big = (c, n = 250_000) => c.repeat(n),
    ids = [];
  for (let i = 0; i < 7; i++) ids.push(await card(G, big(String(i))));
  const size = () => made.sizes().find((x) => x.email === G)?.size;
  assert.equal(size(), 1_750_000);
  made.edit(G, ids[0]);
  assert.ok(size() > 2_250_000, 'an open editor counts, with what it began from');
  await made.draft(G, ids[0], { closed: true });
  assert.equal(size(), 1_750_000);
  let last;
  for (const c of 'abcdefghij') {
    last = await write(G, ids[1], big(c));
    if (last.status !== 200) break;
  }
  assert.equal(last.status, 400);
  assert.match(last.error, /no room/);
  assert.ok(size() <= GUEST_CODE);
  // Several at once don't get past it together.
  const open = ids
    .slice(2)
    .map((id) => [id, made.edit(G, id)])
    .filter(([, o]) => o.status === 200);
  await Promise.all(open.map(([id, o]) => made.save(G, id, { rev: o.draft.rev, code: big('z') })));
  assert.ok(size() <= GUEST_CODE, String(size()));
  assert.equal((await write(FRAN, await card(FRAN, big('0')), big('1'))).status, 200);
});

test('a friend’s changed card that breaks calls no Claude, not the owner’s either', async () => {
  const { db, made, card, write } = boot(),
    news = [],
    broken = makeBroken({ db, made, talks: { room: () => ({ board: 'b' }) }, news: (e) => news.push(e) }),
    id = await card(G, '<p>one</p>');
  const breaks = (e, on, version) => broken.heard(e, on, { version, problem: 'x is not defined' });
  assert.equal((await write(G, id, '<p>two</p>')).version, 2);
  const at = made.tool(G, 'board_add_card', { kind: 'artifact', artifact: id }).card;
  assert.equal(made.onCard(G, at).version, 2);
  breaks(G, at, 2);
  breaks(FRAN, at, 2);
  for (const e of [G, FRAN]) assert.deepEqual(broken.place.waiting(e), []);
  assert.deepEqual(news, []);
  // The same break on a card the owner had made does wait for their Claude, so the lists above aren't empty for some other reason.
  const own = await made.use(
      FRAN,
      'artifact_make',
      { about: 'A card to test with', name: 'Own', code: '<p>one</p>' },
      'claude',
      `c-${'a'.repeat(16)}`,
    ),
    on = own.card || own.cards[0].card;
  breaks(FRAN, on, 1);
  assert.deepEqual(news, [FRAN]);
  assert.equal(broken.place.waiting(FRAN).length, 1);
});

test('turns: 40 changes a minute, 60 tries an hour, one at a time and two for all of them', async () => {
  let at = 1e12;
  const t = makeGuestTurns({ isOwner: (e) => e === FRAN, now: () => at });
  for (let i = 0; i < 40; i++) assert.equal(t.look(G), null);
  assert.equal(t.look('Friend@Example.com').status, 429);
  assert.equal(t.look(H), null);
  at += 60_001;
  assert.equal(t.look(G), null);
  for (let i = 0; i < 60; i++) assert.equal(t.try(G), null);
  assert.equal(t.try(G).status, 429);
  at += 3_600_001;
  assert.equal(t.try(G), null);
  for (let i = 0; i < 99; i++) assert.equal(t.look(FRAN) || t.try(FRAN), null);
  let running = 0,
    most = 0;
  const work = async () => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return { status: 200 };
  };
  const all = await Promise.all([
    ...Array.from({ length: 12 }, (_, i) => t.alone(`g${i}@example.com`, work)),
    t.alone('g0@example.com', work),
  ]);
  assert.equal(most, 2);
  assert.deepEqual(
    all.map((r) => r.status),
    [...Array(10).fill(200), 429, 429, 429],
  );
  await assert.rejects(
    t.alone(G, async () => {
      throw new Error('no');
    }),
  );
  assert.equal((await t.alone(G, work)).status, 200, 'trouble lets the place go');
});

test('thousands of tags that never close are read in one go', () => {
  for (const unit of ['<script ', '<script "', "<script '>' ", `<link "' `]) {
    const at = performance.now();
    loads(unit.repeat(256_000 / unit.length));
    assert.ok(performance.now() - at < 200, unit);
  }
  assert.deepEqual(
    loads(`<script a='>' src="${LIB}"></script><script "><script src="${LIB}2"></script>`).map((x) => x.url),
    [LIB, `${LIB}2`],
  );
});

test('over the web: a friend edits their own card; pasting, examples, trust and an owner’s things stay refused', async (t) => {
  const w = await bootAuth(t, { env: { ...POLICY_ENV, OWNER_EMAILS: FRAN }, dev: G }),
    own = { origin: w.base },
    zip = (x) => gzipSync(JSON.stringify(x));
  await w.call('/login');
  const { artifact } = w.made.takeIn(G, { name: 'Lamp', code: '<p>one</p>' }),
    at = `/desk/api/made/${artifact}`;
  const edit = async (p = 'edit') => w.call(`${at}/${p}`, { headers: own });
  assert.equal((await edit()).status, 403, 'not before it’s let run');
  await w.made.letRun(G, artifact, w.made.get(G, artifact).stamp);
  const o = await (await edit()).json();
  assert.equal(o.draft.code, '<p>one</p>');
  const save = (raw, how = 'save') => w.call(`${at}/${how}`, { method: 'PUT', raw, headers: own });
  const s = await save(zip({ rev: o.draft.rev, code: '<p>two</p>' }));
  assert.equal(s.status, 200);
  assert.equal((await s.json()).version, 2);
  assert.equal((await save(gzipSync('x'.repeat(5_000_000)))).status, 413);
  assert.equal((await save(Buffer.from('no'))).status, 400);
  for (const [p, method] of [
    ['/desk/api/made/paste', 'POST'],
    ['/desk/api/made/example', 'POST'],
    ['/desk/api/docs', 'GET'],
    ['/desk/api/trust', 'GET'],
  ])
    assert.ok((await w.call(p, { method, ...(method === 'GET' ? {} : { body: {} }), headers: own })).status >= 403, p);
  let last;
  for (let i = 0; i < 45; i++) last = await edit();
  assert.equal(last.status, 429);
});
