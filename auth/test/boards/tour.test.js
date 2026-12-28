// An agent guiding the view: who may, when, and what each side hears (src/boards/tour.js), and the camera's way (desk/agents/gliding.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeTour } from '../../src/boards/tour.js';
import { makeMade } from '../../src/custom/made.js';
import { bootAuth } from '../helpers.js';
globalThis.document ??= { documentElement: { hasAttribute: () => false } };
const { holdFor } = await import('../../desk/agents/tour.js'),
  { between, farness, glideFor } = await import('../../desk/agents/gliding.js');

const E = 'fran@example.com',
  PAGE = 'a'.repeat(24),
  OTHER = 'b'.repeat(24);
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} and ${b}`);
function boot(limits = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  let at = 1e9;
  const card = (kind, cords) => made.tool(E, 'board_add_card', { kind, cords }).card,
    a = card('webcam'),
    b = made.tool(E, 'board_add_card', {
      kind: 'capture',
      cords: [{ from: a, out: 'video', to: 'this', in: 'video' }],
    }).card;
  const tour = makeTour({ desk, now: () => at, limits: { hold: 60, answer: 200, ...limits } });
  return {
    tour,
    desk,
    a,
    b,
    later: (ms) => {
      at += ms;
    },
  };
}
/** Ask, allow, and answer each step as a page would. */
async function allowed(w, said = 'shown') {
  w.tour.heard(E);
  const first = w.tour.tool(E, { about: 'The new cards', cards: [w.a] });
  const { id, about } = w.tour.heard(E);
  assert.equal(about, 'The new cards');
  assert.equal(w.tour.press(E, { page: PAGE, tour: id, what: 'allow' }).status, 200);
  const { step } = await w.tour.next(E, { page: PAGE, tour: id });
  const after = w.tour.next(E, { page: PAGE, tour: id, done: { n: step.n, said } });
  return { id, step, after, first: await first };
}

test('nothing is asked while no desk is open, and nothing moves before Allow', async () => {
  const w = boot();
  assert.equal((await w.tour.tool(E, { about: 'x' })).state, 'nowhere');
  assert.equal(w.tour.heard(E), null);
  const r = await w.tour.tool(E, { about: 'x' });
  assert.equal(r.state, 'waiting');
  assert.equal(
    (await w.tour.next(E, { page: PAGE, tour: r.tour })).over,
    true,
    'a page that wasn’t allowed gets no step',
  );
  w.later(3 * 60_000);
  assert.equal(w.tour.heard(E), null, 'the question goes away');
  assert.match((await w.tour.tool(E, { tour: r.tour })).next, /didn’t answer/);
});

test('allowed: the step reaches that page alone, and the agent hears it arrived', async () => {
  const w = boot(),
    { id, step, first } = await allowed(w);
  assert.deepEqual(step.cards, [w.a]);
  assert.equal(first.state, 'shown');
  assert.equal(first.tour, id);
  assert.equal(w.tour.heard(E), null, 'other pages stop asking');
  assert.equal(w.tour.press(E, { page: OTHER, tour: id, what: 'allow' }).status, 409);
  assert.equal(w.tour.press(E, { page: OTHER, tour: id, what: 'stop' }).status, 409);
  assert.equal((await w.tour.next(E, { page: OTHER, tour: id })).over, true);
});

test('another conversation can’t use a yes that wasn’t to it', async () => {
  const w = boot();
  await allowed(w);
  assert.match((await w.tour.tool(E, { about: 'mine', cards: [w.a] })).message, /already/);
  assert.equal((await w.tour.tool(E, { tour: 't-guess', cards: [w.a] })).state, 'over');
});

test('they take over: the agent waits, and Go on lets it further', async () => {
  const w = boot(),
    { id, after } = await allowed(w, 'taken');
  w.tour.press(E, { page: PAGE, tour: id, what: 'pause' });
  assert.deepEqual(await after, { status: 200 }, 'no step while paused');
  assert.equal((await w.tour.tool(E, { tour: id, cards: [w.b] })).state, 'paused');
  const page = w.tour.next(E, { page: PAGE, tour: id }),
    call = w.tour.tool(E, { tour: id, cards: [w.b], joined: true, caption: ' Look  here ' });
  w.tour.press(E, { page: PAGE, tour: id, what: 'go' });
  const { step } = await page;
  assert.deepEqual([step.cards, step.near, step.caption], [[w.b], [w.a], 'Look here']);
  w.tour.next(E, { page: PAGE, tour: id, done: { n: step.n, said: 'shown' } });
  assert.equal((await call).state, 'shown');
});

test('not now and Stop end it, and no agent can ask again for a minute', async () => {
  const w = boot();
  w.tour.heard(E);
  const ask = w.tour.tool(E, { about: 'x' });
  w.tour.press(E, { page: PAGE, tour: w.tour.heard(E).id, what: 'no' });
  assert.match((await ask).next, /not now/);
  assert.match((await w.tour.tool(E, { about: 'x' })).message, /Go on without/);
  w.later(61_000);
  const { id, after } = await allowed(w);
  w.tour.press(E, { page: PAGE, tour: id, what: 'stop' });
  assert.equal((await after).over, true);
  assert.match((await w.tour.tool(E, { tour: id, cards: [w.a] })).next, /stopped/);
});

test('it ends with end, when nothing is shown for long, and when the page goes quiet', async () => {
  const w = boot();
  let { id, after } = await allowed(w);
  assert.equal((await w.tour.tool(E, { tour: id, end: true })).state, 'over');
  assert.equal((await after).over, true);
  ({ id, after } = await allowed(w));
  await after;
  w.later(46_000);
  assert.match((await w.tour.tool(E, { tour: id, cards: [w.a] })).next, /closed/);
});

test('a step whose answer got lost is given again, and one too late is dropped', async () => {
  const w = boot(),
    { id, after } = await allowed(w);
  await after;
  const call = w.tour.tool(E, { tour: id, cards: [w.b] });
  const one = await w.tour.next(E, { page: PAGE, tour: id }),
    two = await w.tour.next(E, { page: PAGE, tour: id });
  assert.deepEqual(one.step, two.step);
  assert.equal((await call).state, 'waiting');
  assert.equal(
    (await w.tour.next(E, { page: PAGE, tour: id, done: { n: one.step.n, said: 'shown' } })).step,
    undefined,
  );
});

test('a wrong board or card says so', async () => {
  const w = boot();
  w.tour.heard(E);
  for (const [args, why] of [
    [{ about: 'x', board: 'Nowhere' }, /no board called "Nowhere"/],
    [{ about: 'x', cards: ['p-no'] }, /no card p-no/],
    [{ about: 'x', cards: 'p' }, /list/],
    [{}, /about is needed/],
    [{ end: true }, /id/],
  ])
    assert.match((await w.tour.tool(E, args)).message, why);
  assert.equal(w.tour.heard(E), null, 'and asks nothing');
});

test('over the web: the desk’s own page only, and the MCP’s address for the agent', async (t) => {
  const ADMIN = 'a'.repeat(40),
    env = { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E };
  const w = await bootAuth(t, { env, adminToken: ADMIN, tourLimits: { hold: 200, answer: 1000 } });
  assert.equal((await w.call('/desk/api/tour', { method: 'POST', body: {}, headers: { origin: w.base } })).status, 401);
  await w.call('/login?rd=/');
  assert.equal(
    (await w.call('/desk/api/tour', { method: 'POST', body: { page: PAGE } })).status,
    403,
    'not from another page',
  );
  await w.call('/desk/api/changes');
  const agent = (args) =>
    fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool: 'board_show', args }),
    }).then((r) => r.json());
  const first = agent({ about: 'All of it' });
  let asks;
  while (!asks) asks = (await (await w.call('/desk/api/changes')).json()).tour;
  const post = async (p, body) =>
    (
      await w.call(p, { method: 'POST', body: { page: PAGE, tour: asks.id, ...body }, headers: { origin: w.base } })
    ).json();
  await post('/desk/api/tour', { what: 'allow' });
  const { step } = await post('/desk/api/tour/next', {});
  assert.deepEqual([step.board, step.cards], ['desk', []]);
  post('/desk/api/tour/next', { done: { n: step.n, said: 'shown' } });
  assert.equal((await first).state, 'shown');
});

test('the camera goes from one view to the other without a jump, and takes a calm time', () => {
  const a = { x: 100, y: 50, scale: 1 },
    b = { x: -2000, y: -700, scale: 0.5 };
  for (const [t, c] of [
    [0, a],
    [1, b],
  ])
    for (const k of ['x', 'y', 'scale']) near(between(a, b, 1200, 800, t)[k], c[k], `${k} at ${t}`);
  let last = a;
  for (let i = 1; i <= 60; i++) {
    const c = between(a, b, 1200, 800, i / 60);
    assert.ok(farness(last, c, 1200, 800) < 0.2);
    last = c;
  }
  near(farness(a, a, 1200, 800), 0, 'the same view');
  assert.ok(glideFor(0.01) >= 450 && glideFor(99) <= 1300);
  assert.equal(holdFor(''), 1400);
  assert.equal(holdFor('x'.repeat(200)), 5000);
});
