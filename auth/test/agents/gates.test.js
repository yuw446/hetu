// What a step refuses once Fran turned its switch on (src/agents/gates.js), with the real custom cards behind it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { makeProcess } from '../../src/agents/process.js';
import { STOPS } from '../../desk/agents/step-rules.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  ADMIN = 'a'.repeat(40),
  ALL = Object.values(STOPS).map((x) => x.step);
function boot(stops = ALL) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    wishes = makeWishes({ db, desk }),
    made = makeMade({ db, desk }),
    ran = new Map(),
    steps = makeProcess({
      db,
      desk,
      wishes,
      cardsOf: (e, id) => made.cardsOf(e, id).map((x) => x.card),
      art: made.get,
      writer: made.writer,
      tested: (e, code) => ran.get(code) || 'no',
    }),
    home = desk.list(E)[0].id;
  steps.set(E, { on: true });
  for (const step of stops) steps.set(E, { stop: { step, on: true } });
  /** A call as the server handles it: refused first, then done and noted. */
  async function call(tool, args = {}, conn = A) {
    const message = steps.before(E, tool, args, conn);
    if (message) return { status: 409, message };
    const { status, ...rest } =
      tool === 'wish_plan'
        ? steps.tool(E, args, conn)
        : tool === 'artifact_test'
          ? test_(args)
          : tool.startsWith('wish_')
            ? wishes.tool(E, tool, args, conn)
            : await made.use(E, tool, { board: home, ...args }, 'claude', conn);
    return { status, ...rest, ...steps.after(E, tool, args, status, rest, conn) };
  }
  function test_({ artifact, code = made.get(E, artifact).code, bad = false }) {
    ran.set(code, bad ? 'with problems' : 'yes');
    return { status: 200, state: 'tested', went: bad ? 'with problems' : 'without an error' };
  }
  const take = async (text = 'A clock', conn = A) => {
    const { id } = wishes.act(E, 'POST', { board: home, text, place: { x: 1, y: 2 } });
    return { id, ...(await call('wish_take', { wish: id }, conn)) };
  };
  const plan = (wish, ...cards) =>
    call('wish_plan', { wish, cards: cards.length ? cards : [{ name: 'Clock', how: 'new' }] });
  const job = (id) => steps.state(E).jobs.find((j) => j.id === id),
    panes = () => desk.list(E).find((b) => b.id === home).layout.panes;
  return { steps, made, wishes, ran, call, take, plan, job, panes, home };
}
const make = (code, more) => ['artifact_make', { about: 'A card to test with', name: 'Clock', code, ...more }];

test('every switch is off until Fran turns it on, and only a step with a rule has one', async () => {
  const s = boot([]),
    w = await s.take();
  assert.deepEqual(s.steps.state(E).stops, []);
  assert.ok(w.steps.every((x) => !x.hetu_refuses));
  assert.equal((await s.call(...make('<p>1</p>'))).status, 200);
  assert.deepEqual([s.job(w.id).stops, s.job(w.id).stopped], [['unplanned', 'untested'], []]);
  for (const stop of [{ step: 'read', on: true }, { step: 'constructor', on: true }, { step: 'plan' }, null, 'plan'])
    assert.equal(s.steps.set(E, { stop }).status, 400, JSON.stringify(stop));
});

test('code is refused without a plan and outside it, and the plan opens the way', async () => {
  const s = boot(['plan', 'code']),
    w = await s.take();
  assert.equal(w.steps[1].hetu_refuses, 'code without a plan');
  assert.match((await s.call(...make('<p>1</p>'))).message, /wants a plan/);
  assert.equal(s.made.list(E).length, 0, 'nothing was made');
  await s.plan(w.id);
  const first = await s.call(...make('<p>1</p>'));
  assert.equal(first.status, 200);
  assert.match((await s.call(...make('<p>2</p>'))).message, /isn’t in your plan/);
  assert.equal(
    (await s.call('artifact_update', { artifact: ` ${first.artifact} `, code: '<p>3</p>', from_version: 1 })).status,
    200,
    'its own card, and no switch on testing',
  );
  const other = (
    await s.made.use(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Other',
      code: '<p>o</p>',
      board: s.home,
    })
  ).artifact;
  assert.equal((await s.call('artifact_update', { artifact: other, code: 'x', from_version: 1 })).status, 409);
  assert.equal((await s.call('artifact_update', { artifact: other, restore_version: 1, from_version: 1 })).status, 409);
  assert.equal((await s.call('artifact_update', { artifact: other, name: 'Named' })).status, 200, 'a name is no code');
  await s.plan(w.id, { name: 'Clock', how: 'new' }, { name: 'Other', how: 'change', id: other });
  assert.equal((await s.call('artifact_update', { artifact: other, code: 'x', from_version: 2 })).status, 200);
  assert.deepEqual(s.job(w.id).stopped, ['unplanned', 'outside', 'outside']);
});

test('untested code gets on no board, by any of the ways there are', async () => {
  const s = boot(['put']),
    w = await s.take();
  assert.match((await s.call(...make('<p>1</p>'))).message, /artifact_test/);
  assert.match((await s.call(...make('```html\n<p>1</p>\n```'))).message, /artifact_test/);
  const { artifact } = await s.call(...make('<p>1</p>', { place: false }));
  assert.ok(artifact, 'saved off the boards, it can be tested');
  const add = () => s.call('board_add_card', { kind: 'artifact', artifact });
  assert.equal((await add()).status, 409);
  assert.equal((await s.call('board_make', { name: 'B', cards: [{ key: 'a', artifact }] })).status, 409);
  assert.equal((await s.call('board_swap_card', { card: 'x', artifact })).status, 409);
  await s.call('artifact_test', { artifact, bad: true });
  assert.equal((await add()).status, 409, 'a failed test isn’t one');
  assert.equal(
    (await s.call('artifact_update', { artifact, code: '<p>2</p>', from_version: 1 })).status,
    200,
    'it’s on no board yet',
  );
  assert.equal((await add()).status, 409);
  await s.call('artifact_test', { artifact });
  assert.equal((await add()).status, 200);
  assert.equal(
    (await s.call('artifact_update', { artifact, code: '<p>3</p>', from_version: 2 })).status,
    409,
    'now it’s on one',
  );
  assert.equal((await s.call('artifact_update', { artifact, restore_version: 1, from_version: 2 })).status, 409);
  await s.call('artifact_test', { artifact, code: '<p>3</p>' });
  assert.equal((await s.call('artifact_update', { artifact, code: '<p>3</p>', from_version: 2 })).status, 200);
  assert.equal(s.panes().filter((p) => p.app === 'made').length, 1);
  assert.equal((await s.call('wish_done', { wish: w.id })).status, 200);
});

test('Fran’s own cards, older ones and every other kind go on a board untested', async () => {
  const s = boot(['put']),
    old = (
      await s.made.use(
        E,
        'artifact_make',
        { about: 'A card to test with', name: 'Old', code: '<p>o</p>', place: false },
        'claude',
        A,
      )
    ).artifact;
  await new Promise((r) => setTimeout(r, 5));
  await s.take();
  const hers = (
    await s.made.use(
      E,
      'artifact_make',
      { about: 'A card to test with', name: 'Hers', code: '<p>h</p>', place: false },
      'you',
    )
  ).artifact;
  for (const artifact of [old, hers])
    assert.equal((await s.call('board_add_card', { kind: 'artifact', artifact })).status, 200);
  assert.equal((await s.call('board_add_card', { kind: 'wave' })).status, 200);
});

test('after three failed tests it stops, until Fran lets it go on', async () => {
  const s = boot(['test']),
    w = await s.take(),
    again = (bad, code) => s.call('artifact_test', { code, bad });
  for (const c of ['1', '2']) await again(true, c);
  await again(false, '3');
  for (const c of ['4', '5', '6']) assert.equal((await again(true, c)).status, 200);
  assert.match((await again(false, '7')).message, /Tell Fran what’s wrong/);
  assert.equal(s.steps.before(E, 'artifact_test', { test: 'abc' }, A), '', 'it may still hear how one went');
  assert.ok(s.job(w.id).stuck);
  assert.equal(s.steps.set(E, { again: w.id }).jobs[0].stuck, false);
  assert.equal((await again(false, '7')).status, 200);
  assert.equal(s.steps.set(E, { again: 'none' }).status, 404);
});

test('giving the wish back, or a second one, is no way round', async () => {
  const s = boot(),
    w = await s.take();
  for (const c of ['1', '2', '3']) await s.call('artifact_test', { code: c, bad: true });
  await s.call('wish_take', { wish: w.id, back: true });
  assert.equal(s.job(w.id), undefined);
  await s.call('wish_take', { wish: w.id });
  assert.equal((await s.call('artifact_test', { code: '4' })).status, 409);
  const two = await s.take('Another');
  assert.equal((await s.call(...make('<p>1</p>'))).status, 409, 'neither has a plan');
  await s.plan(two.id);
  assert.match((await s.call(...make('<p>1</p>'))).message, /untested/, 'one has, so that isn’t what’s in the way');
  assert.equal((await s.call(...make('<p>1</p>'), B)).status, 200, 'another connection has no wish');
});

test('a refusal names its wish, for another chat of the same account, and refused calls don’t pile up', async () => {
  const s = boot(),
    w = await s.take(),
    no = await s.call(...make('<p>1</p>'));
  assert.ok(no.message.includes(w.id));
  assert.match(no.message, /another chat of the same account/);
  for (let i = 0; i < 200; i++) {
    await s.call('artifact_update', { artifact: `a${i}`, code: 'x' });
    await s.call('artifact_update', { artifact: `<${i}>`, code: 'x' });
  }
  assert.equal(s.job(w.id).stopped.length, 50);
});

test('a failed test that’s heard of twice counts once', async () => {
  const s = boot(['test']),
    w = await s.take();
  for (const test of ['a', 'b', 'a', 'b', 'a'])
    s.steps.after(E, 'artifact_test', { test }, 200, { state: 'tested', went: 'with problems' }, A);
  assert.equal(s.job(w.id).stuck, false);
  s.steps.after(E, 'artifact_test', { test: 'c' }, 200, { state: 'tested', went: 'with problems' }, A);
  assert.ok(s.job(w.id).stuck);
});

test('a switch counts for the jobs that begin after it, and off it counts for none', async () => {
  const s = boot([]),
    one = await s.take();
  s.steps.set(E, { stop: { step: 'plan', on: true } });
  assert.equal((await s.call(...make('<p>1</p>'))).status, 200);
  await s.call('wish_done', { wish: one.id });
  await s.take();
  assert.equal((await s.call(...make('<p>2</p>'))).status, 409);
  s.steps.set(E, { stop: { step: 'plan', on: false } });
  assert.equal((await s.call(...make('<p>2</p>'))).status, 200);
  s.steps.set(E, { stop: { step: 'plan', on: true } });
  assert.equal((await s.call(...make('<p>3</p>'))).status, 409, 'on again, it holds the same job again');
});

test('the server refuses before anything is done, and only the owner turns a switch', async (t) => {
  const a = await bootAuth(t, {
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E },
    adminToken: ADMIN,
  });
  const set = (body) => a.call('/desk/api/steps', { method: 'POST', body, headers: { origin: a.base } });
  assert.equal((await set({ stop: { step: 'plan', on: true } })).status, 401);
  await a.call('/login?rd=/');
  await set({ on: true });
  const got = await (await set({ stop: { step: 'plan', on: true } })).json();
  assert.deepEqual([got.on, got.stops], [true, ['plan']]);
  const home = a.desk.list(E).find((x) => x.id !== got.board).id,
    w = a.wishes.act(E, 'POST', { board: home, text: 'x', place: { x: 0, y: 0 } }).id;
  const tool = (name, args) =>
    fetch(`${a.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tool: name, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: A } }),
    });
  await tool('wish_take', { wish: w });
  const no = await tool('artifact_make', {
    about: 'A card to test with',
    name: 'Clock',
    code: '<p>x</p>',
    board: home,
  });
  assert.equal(no.status, 409);
  assert.deepEqual(Object.keys(await no.json()), ['message']);
  assert.equal(a.made.list(E).length, 0);
});
