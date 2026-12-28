// The board that says how agents work (src/agents/process.js, desk/agents/step-rules.js): what an agent gets, what's noted, and who may change it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { makeProcess } from '../../src/agents/process.js';
import { MAX_SAYS, ORDER, START, STEPS, wayOf } from '../../desk/agents/step-rules.js';
import { countOf } from '../../desk/agents/steps.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  A = `c-${'a'.repeat(16)}`,
  B = `c-${'b'.repeat(16)}`,
  ADMIN = 'a'.repeat(40);
function boot({ on = true } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    wishes = makeWishes({ db, desk }),
    made = makeMade({ db, desk }),
    steps = makeProcess({ db, desk, wishes, cardsOf: (e, id) => (id === 'art-old' ? ['card-old'] : []) }),
    home = desk.list(E)[0].id;
  const first = steps.set(E, on ? { on } : {});
  const wish = (text = 'A clock') => wishes.act(E, 'POST', { board: home, text, place: { x: 1, y: 2 } }).id;
  /** A call as the server sees it: to wishes for real, and to the others with the answer they'd have. */
  const call = (tool, args = {}, answer = {}, conn = A) => {
    const { status, ...rest } = tool.startsWith('wish_')
      ? wishes.tool(E, tool, args, conn)
      : { status: 200, ...answer };
    return { status, ...rest, ...steps.after(E, tool, args, status, rest, conn) };
  };
  const plan = (w, cards, conn = A) => steps.tool(E, { wish: w, cards }, conn),
    job = (w) => steps.state(E).jobs.find((j) => j.id === w),
    board = () => desk.list(E).find((b) => b.id === first.board),
    edit = (fn) => {
      const b = board();
      fn(b.layout);
      return desk.put(E, b.id, b);
    };
  return { desk, wishes, made, steps, board, edit, wish, call, plan, job };
}
const NEW = [{ name: 'Clock', how: 'new' }];

test('it’s off until Fran turns it on, and an agent then gets the steps with a wish', () => {
  const s = boot({ on: false }),
    w = s.wish();
  assert.equal(s.steps.state(E).on, false);
  assert.equal(s.call('wish_take', { wish: w }).steps, undefined);
  assert.equal(s.plan(w, NEW).status, 409);
  s.call('wish_take', { wish: w, back: true });
  assert.equal(s.steps.set(E, { on: true }).on, true);
  const got = s.call('wish_take', { wish: w });
  assert.deepEqual(
    got.steps.map((x) => x.step),
    ORDER.map((k) => STEPS[k].name),
  );
  assert.equal(got.steps[3].if_it_fails, 'Back to: Write the code');
  assert.match(got.about_steps, /no permission/);
  assert.deepEqual(s.job(w).did, { read: 1 });
});

test('a job that goes by the steps has nothing that would have been stopped', () => {
  const s = boot(),
    w = s.wish();
  s.call('wish_take', { wish: w });
  assert.equal(s.plan(w, NEW).next, 'Go on with: Write the code.');
  s.call(
    'artifact_make',
    { about: 'A card to test with', code: 'x', place: false },
    { artifact: 'art-1', version: 1, tested: 'no' },
  );
  s.call('artifact_test', { artifact: 'art-1' }, { state: 'tested', went: 'without an error' });
  s.call('access_ask');
  s.call('board_add_card', { kind: 'artifact', artifact: 'art-1' });
  s.call('wish_done', { wish: w });
  const j = s.job(w);
  assert.deepEqual(Object.keys(j.did).sort(), [...ORDER].sort());
  assert.deepEqual(j.stops, []);
  assert.ok(j.done);
  assert.deepEqual(j.plan, NEW);
});

test('it notes code without a plan, outside it and untested, and a fourth try, and refuses none of them', () => {
  const s = boot(),
    w = s.wish();
  s.call('wish_take', { wish: w });
  assert.equal(
    s.call('artifact_make', { about: 'A card to test with', code: 'x' }, { artifact: 'art-1', tested: 'no' }).status,
    200,
  );
  assert.deepEqual(s.job(w).stops, ['unplanned', 'untested']);
  s.plan(w, [
    { name: 'Clock', how: 'new' },
    { name: 'Old', how: 'change', id: 'card-old' },
  ]);
  s.call('artifact_update', { artifact: 'art-old', code: 'y' }, { artifact: 'art-old', tested: 'yes' });
  s.call('artifact_update', { artifact: 'art-1', name: 'Only a name' }, { artifact: 'art-1' });
  assert.equal(s.job(w).stops.length, 2, 'the card’s own id is in the plan, and a name is no code');
  s.call('artifact_update', { artifact: 'art-9', code: 'y' }, { artifact: 'art-9', tested: 'yes' });
  assert.deepEqual(s.job(w).stops, ['unplanned', 'untested', 'outside']);
  for (let i = 0; i < 3; i++)
    s.call('artifact_test', { artifact: 'art-1' }, { state: 'tested', went: 'with problems' });
  assert.equal(s.job(w).stops.length, 3);
  s.call('artifact_test', { artifact: 'art-1' }, { state: 'tested', went: 'without an error' });
  assert.deepEqual(s.job(w).stops, ['unplanned', 'untested', 'outside', 'tries']);
  assert.equal(s.call('artifact_test', { artifact: 'art-1' }, { state: 'not_tested' }).status, 200);
  assert.equal(s.job(w).did.test, 4, 'one that never ran isn’t a test');
});

test('what one account does counts for a job only while it has one wish, and another’s never', () => {
  const s = boot(),
    [one, two] = [s.wish(), s.wish('Another')];
  s.call('wish_take', { wish: one });
  s.call('artifact_make', { about: 'A card to test with', code: 'x' }, { artifact: 'a', tested: 'yes' }, B);
  assert.equal(s.job(one).did.code, undefined);
  assert.equal(s.plan(one, NEW, B).status, 409);
  s.call('wish_take', { wish: two });
  s.call('artifact_make', { about: 'A card to test with', code: 'x' }, { artifact: 'a', tested: 'yes' });
  assert.equal(s.job(one).did.code, undefined);
  assert.ok(s.job(one).unsure && s.job(two).unsure);
  assert.equal(s.plan(two, NEW).status, 200, 'a plan names its wish');
  s.wishes.act(E, 'PUT', { id: two, state: 'waiting' }); // Fran took it back
  s.call('artifact_make', { about: 'A card to test with', code: 'x' }, { artifact: 'a', tested: 'yes' });
  assert.equal(s.job(one).did.code, 1);
  assert.equal(s.plan(two, NEW).status, 409);
});

test('a job keeps the steps it started with', () => {
  const s = boot(),
    [one, two] = [s.wish(), s.wish()];
  s.call('wish_take', { wish: one });
  assert.equal(s.edit((l) => (l.panes.find((p) => p.step === 'plan').says = 'Three cards at most.')).status, 200);
  assert.equal(s.call('wish_take', { wish: one }).steps[1].do, STEPS.plan.says);
  assert.equal(s.call('wish_take', { wish: two }).steps[1].do, 'Three cards at most.');
});

test('the cords give the order: a step that’s unplugged is out, and has no rule', () => {
  const s = boot(),
    w = s.wish();
  s.edit((l) => {
    l.cables = l.cables.filter((c) => ![c.from, c.to].includes('s-plan'));
    l.cables.push({ from: 's-read', out: 'then', to: 's-code', in: 'from' });
  });
  assert.deepEqual(
    wayOf(s.board().layout).map((x) => x.step),
    ['read', 'code', 'test', 'ask', 'put'],
  );
  s.call('wish_take', { wish: w });
  s.call('artifact_make', { about: 'A card to test with', code: 'x' }, { artifact: 'a', tested: 'yes' });
  assert.deepEqual(s.job(w).stops, []);
  assert.equal(s.plan(w, NEW).status, 409);
  const round = migrate({ ...START, v: LAYOUT_VERSION });
  round.cables.push({ from: 's-put', out: 'then', to: 's-read', in: 'from' });
  assert.ok(wayOf(round).length <= 6, 'cords in a circle end somewhere');
});

test('no agent reads or changes the board, and without it the steps are off', () => {
  const s = boot(),
    { id } = s.board();
  assert.match(s.made.tool(E, 'board_get', { board: id }).board.private, /only Fran changes it/);
  for (const [tool, args] of [
    ['board_add_card', { board: id, kind: 'note' }],
    ['board_set_card', { card: 's-plan', name: 'x' }],
    ['board_remove_card', { board: id, card: 's-plan' }],
    ['board_cords', { board: id, remove: [s.board().layout.cables[0]] }],
    ['board_add_card', { board: 'desk', kind: 'step' }],
  ])
    assert.notEqual(s.made.tool(E, tool, args).status, 200, `${tool} ${args.kind || ''}`);
  assert.equal(s.board().layout.panes.length, 6);
  assert.ok(s.desk.privateCards(E).has('s-plan'));
  s.desk.remove(E, id);
  assert.equal(s.steps.state(E).on, false);
});

test('a plan is a short list of names and ids, and nothing else of it is kept', () => {
  const s = boot(),
    w = s.wish();
  s.call('wish_take', { wish: w });
  for (const cards of [
    undefined,
    [],
    [{ how: 'new' }],
    [{ name: 'x', how: 'drop' }],
    [{ name: 'x', how: 'change' }],
    [null],
    Array(13).fill(NEW[0]),
  ])
    assert.equal(s.plan(w, cards).status, 400, JSON.stringify(cards));
  s.plan(w, [{ name: `<b>${'x'.repeat(200)}\n`, how: 'use', id: 'c 1', more: 'y' }]);
  const [c] = s.job(w).plan;
  assert.deepEqual(Object.keys(c), ['name', 'how']);
  assert.ok(c.name.length <= 60 && !/[<>\n]/.test(c.name));
});

test('a Step card keeps its step and Fran’s own words, also when an older page saves the board', () => {
  const pane = (more) => ({ id: 'a', app: 'step', x: 0, y: 0, w: 336, h: 312, ...more }),
    keep = (p) => migrate({ v: LAYOUT_VERSION, panes: [p], cables: [] }).panes[0];
  assert.equal(keep(pane({ step: 'plan', says: STEPS.plan.says })).says, undefined);
  assert.equal(keep(pane({ step: 'plan', says: '' })).says, '');
  assert.equal(keep(pane({ step: 'plan', says: 'x'.repeat(5000) })).says.length, MAX_SAYS);
  assert.equal(keep(pane({ step: 'constructor' })).step, undefined);
  const stored = migrate({ ...START, v: LAYOUT_VERSION });
  stored.panes[1].says = 'Mine';
  const old = {
      ...stored,
      v: 62,
      cables: [],
      panes: stored.panes.map((p) =>
        Object.fromEntries(Object.entries(p).filter(([k]) => !['step', 'says'].includes(k))),
      ),
    },
    back = migrate(keepLook(old, stored));
  assert.equal(back.panes[1].says, 'Mine');
  assert.equal(back.cables.length, stored.cables.length);
});

test('a card says how often its step was done, and what would have been stopped', () => {
  const j = (did, stops) => ({ way: ORDER, did, stops });
  assert.deepEqual(countOf('plan', []), { did: '', stops: [] });
  assert.deepEqual(countOf('plan', [j({ plan: 1 }, []), j({}, ['unplanned', 'untested'])]), {
    did: 'Seen in 1 of 2 jobs',
    stops: ['Would have stopped 1 time: code without a plan'],
  });
  assert.deepEqual(countOf('plan', [{ ...j({}, []), stopped: ['unplanned'] }]).stops, [
    'Stopped 1 time: code without a plan',
  ]);
});

test('only the owner’s page reaches the board’s switch, and an agent gets the steps from the server', async (t) => {
  const a = await bootAuth(t, {
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: `${E},bo@example.com`, APP_HETU_EMAILS: E },
    adminToken: ADMIN,
  });
  const page = async (w, method = 'GET', body) => {
    if (!w.jar.size) await w.call('/login?rd=/');
    return w.call('/desk/api/steps', { method, body, headers: { origin: w.base } });
  };
  assert.equal((await a.call('/desk/api/steps')).status, 401);
  const on = await (await page(a, 'POST', { on: true })).json();
  assert.ok(on.on && on.board);
  const b = await bootAuth(t, {
    dev: 'bo@example.com',
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: `${E},bo@example.com`, APP_HETU_EMAILS: E },
  });
  assert.equal((await page(b)).status, 404);
  const home = a.desk.list(E).find((x) => x.id !== on.board).id,
    w = a.wishes.act(E, 'POST', { board: home, text: 'x', place: { x: 0, y: 0 } }).id;
  const tool = async (name, args) =>
    (
      await fetch(`${a.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool: name, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: A } }),
      })
    ).json();
  assert.equal((await tool('wish_take', { wish: w })).steps.length, 6);
  assert.equal((await tool('wish_plan', { wish: w, cards: NEW })).planned, 1);
  await tool('artifact_make', {
    about: 'A card to test with',
    name: 'Clock',
    code: '<p>x</p>',
    board: home,
    not_these: [],
    why_new: 'It’s for this test.',
  });
  const j = (await (await page(a)).json()).jobs[0];
  assert.deepEqual([j.did.read, j.did.plan, j.did.code, j.did.put], [1, 1, 1, 1]);
  assert.deepEqual(j.stops, ['untested']);
});
