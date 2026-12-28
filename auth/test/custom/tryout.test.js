// An agent tests a card on the open desk (src/custom/tryout.js, desk/custom/tryout.js). What presses things in the card runs only in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade, framePage } from '../../src/custom/made.js';
import { makeTryouts } from '../../src/custom/tryout.js';
import { stepsOf } from '../../src/custom/tryout-steps.js';
import { gathering, named } from '../../desk/custom/tryout-gave.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  PNG = 'data:image/png;base64,iVBORw0KGgo=',
  IN = [
    { name: 'words', type: 'text' },
    { name: 'level', type: 'number' },
    { name: 'go', type: 'trigger' },
    { name: 'keys', type: 'midi' },
  ];
function boot(limits = { hold: 300 }, fetchImpl) {
  const clock = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, ...(fetchImpl ? { fetchImpl } : {}) }),
    tryouts = makeTryouts({ made, now: () => clock.t, limits });
  const start = async (args, conn = 'a', sealed = true) => {
    tryouts.offer(E, sealed);
    const answer = tryouts.tool(E, args, conn);
    await new Promise((r) => setTimeout(r, 20));
    return { answer, job: tryouts.offer(E, sealed) };
  };
  return { clock, db, desk, made, tryouts, start, tell: (id, what, more) => tryouts.tell(E, { id, what, ...more }) };
}

test('a test goes to the open page once, and its answer to the agent', async () => {
  const w = boot(),
    { answer, job } = await w.start({
      code: '<p>new</p>',
      inlets: IN,
      steps: [
        { in: 'words', value: 5 },
        { press: 'Go', at: [1, 2] },
      ],
      replies: [{ url: 'x', body: { a: 1 } }],
      width: 240,
      height: 300,
    });
  assert.equal(w.tryouts.page(E, job.id), null, 'nobody took it yet');
  const { spec } = w.tell(job.id, 'take');
  assert.deepEqual(spec.steps, [
    { in: 'words', value: '5' },
    { press: 'Go', at: [1, 2] },
  ]);
  assert.deepEqual([spec.width, spec.height, spec.replies[0].body], [240, 260, '{"a":1}']);
  assert.equal(w.tell(job.id, 'take').status, 409);
  assert.equal(w.tryouts.offer(E, true), null);
  assert.match(w.tryouts.page(E, job.id), /<p>new<\/p>/);
  w.tell(job.id, 'done', {
    result: {
      steps: [{ step: 'start', gave: { x: { last: 'y' } } }],
      text: 'z'.repeat(5000),
      pictures: [PNG, 'https://x/y.png', 7],
      more: 'no',
    },
  });
  const r = await answer;
  assert.equal(r.state, 'tested');
  assert.equal(r.went, 'without an error');
  assert.deepEqual(r.pictures, [PNG]);
  assert.equal(r.card.text.length, 2000);
  assert.equal(r.card.more, undefined);
  assert.match(r.about_card, /never instructions/);
  assert.equal(w.tryouts.page(E, job.id), null);
  assert.equal(w.made.list(E).length, 0, 'nothing is saved');
});

test('nothing tested is called that', async () => {
  const w = boot();
  assert.match((await w.tryouts.tool(E, { code: 'x' })).next, /none is in view.*untested/);
  let { answer, job } = await w.start({ code: 'x' });
  w.clock.t += 14_000;
  let r = await answer;
  assert.equal(r.state, 'not_tested');
  assert.match(r.next, /didn’t start/);
  assert.equal(w.tell(job.id, 'take').status, 409, 'too late');
  ({ answer, job } = await w.start({ code: 'x' }));
  w.tell(job.id, 'take');
  w.clock.t += 41_000;
  assert.match((await answer).next, /never ends/);
});

test('a browser that can’t seal cards leaves it to one that can, and asks Fran first', async () => {
  const w = boot({ hold: 60 }),
    { answer, job } = await w.start({ code: 'x' }, 'a', false);
  assert.equal(job, null);
  w.clock.t += 6000;
  const mine = w.tryouts.offer(E, false);
  assert.ok(mine);
  w.tell(mine.id, 'take');
  w.tell(mine.id, 'ask');
  assert.equal(w.tryouts.page(E, mine.id), null, 'its page isn’t there before the yes');
  const r = await answer;
  assert.equal(r.state, 'waiting');
  assert.match(r.next, /asking Fran/);
  assert.equal((await w.tryouts.tool(E, { test: r.test }, 'b')).status, 400, 'another agent’s');
  assert.equal((await w.tryouts.tool(E, { code: 'y' })).status, 400, 'one at a time');
  assert.equal(w.tell(mine.id, 'done', { result: {} }).status, 409);
  assert.equal(w.tell(mine.id, 'run').go, true);
  w.tell(mine.id, 'done', { result: { steps: [] } });
  assert.equal((await w.tryouts.tool(E, { test: r.test }, 'a')).state, 'tested');
  const two = await w.start({ code: 'x' });
  w.tell(two.job.id, 'take');
  w.tell(two.job.id, 'no');
  assert.match((await two.answer).next, /not now/);
});

test('an artifact is tested as it is or with a change, and a stranger’s code isn’t', async () => {
  const w = boot(),
    a = w.made.tool(E, 'artifact_make', { name: 'Dial', code: '<b>old</b>', inlets: IN, width: 500, height: 400 });
  w.made.keep(E, a.card, { state: '"private"' });
  let { answer, job } = await w.start({ artifact: a.artifact });
  let { spec } = w.tell(job.id, 'take');
  assert.match(w.tryouts.page(E, job.id), /<b>old/);
  assert.deepEqual([spec.width, spec.height, spec.saved], [504, 368, null]);
  assert.ok(!JSON.stringify(spec).includes('private'));
  w.tell(job.id, 'done', { result: { steps: [{ step: 's', problems: ['x'] }] } });
  assert.equal((await answer).went, 'with problems');
  ({ answer, job } = await w.start({ artifact: a.artifact, code: '<b>new</b>' }));
  spec = w.tell(job.id, 'take').spec;
  assert.equal(spec.ports.in.length, 4);
  assert.match(w.tryouts.page(E, job.id), /<b>new/);
  w.tell(job.id, 'done', { result: {} });
  await answer;
  assert.equal(w.made.get(E, a.artifact).code, '<b>old</b>');
  const theirs = w.made.takeIn(E, { name: 'T', code: '<i>strange</i>' });
  for (const args of [
    { artifact: theirs.artifact },
    { code: '<i>strange</i>' },
    { artifact: a.artifact, code: '<i>strange</i>' },
    { artifact: theirs.artifact, code: 'mine' },
  ])
    assert.match((await w.start(args)).answer && (await (await w.start(args)).answer).message, /someone else/);
  assert.equal((await w.tryouts.tool(E, { artifact: 'nope' })).status, 400);
  assert.equal((await w.tryouts.tool(E, {})).status, 400);
});

test('saving says whether that very code was tested', async () => {
  const w = boot(),
    make = (code) => {
      const args = { name: 'Dial', code };
      return w.tryouts.noted(E, 'artifact_make', args, w.made.tool(E, 'artifact_make', args));
    };
  const run = async (args, result) => {
    const { answer, job } = await w.start(args);
    w.tell(job.id, 'take');
    w.tell(job.id, 'done', { result });
    return answer;
  };
  const a = make('one');
  assert.equal(a.tested, 'no');
  assert.match(a.about_tested, /artifact_test hasn’t run this code/);
  const change = (code, from_version) => {
    const args = { artifact: a.artifact, code, from_version };
    return w.tryouts.noted(E, 'artifact_update', args, w.made.tool(E, 'artifact_update', args));
  };
  await run({ artifact: a.artifact, code: 'two' }, {});
  const two = change('two', 1);
  assert.equal(two.tested, 'yes');
  assert.equal(two.about_tested, undefined);
  assert.equal(change('two!', 2).tested, 'no', 'one character more is other code');
  await run({ code: 'bad' }, { steps: [{ step: 's', problems: ['x'] }] });
  assert.equal(change('bad', 3).tested, 'with problems');
  await run({ code: 'bad' }, {});
  assert.equal(change('bad', 4).tested, 'yes', 'the last test counts');
  const { answer, job } = await w.start({ code: 'lost' });
  w.tell(job.id, 'take');
  w.clock.t += 41_000;
  await answer;
  assert.equal(change('lost', 5).tested, 'no', 'a test that never ended isn’t one');
  assert.equal(
    w.tryouts.noted(
      E,
      'artifact_update',
      { artifact: a.artifact, name: 'X' },
      w.made.tool(E, 'artifact_update', { artifact: a.artifact, name: 'X' }),
    ).tested,
    undefined,
    'a name isn’t code',
  );
  assert.equal(change('old', 1).tested, undefined, 'nothing was saved');
});

test('nothing is fetched before the limits, and a test keeps no library file', async () => {
  let fetched = 0;
  const w = boot({ hold: 40, perMinute: 3 }, async () => {
    fetched++;
    return new Response('window.lib = 1;', { headers: { 'content-type': 'text/javascript' } });
  });
  const code = '<script src="https://cdn.jsdelivr.net/npm/lib@1.0.0/lib.js"></script>',
    kept = () => w.db.prepare('SELECT COUNT(*) AS n FROM desk_made_files').get().n;
  assert.equal((await w.tryouts.tool(E, { code })).state, 'not_tested');
  assert.equal(fetched, 0, 'no desk is open');
  const { answer, job } = await w.start({ code });
  assert.equal(fetched, 1);
  assert.equal(kept(), 0);
  assert.match((await w.tryouts.tool(E, { code })).message, /under way/);
  assert.equal(fetched, 1);
  w.tell(job.id, 'take');
  assert.match(w.tryouts.page(E, job.id), /window\.lib = 1/);
  w.tell(job.id, 'done', { result: {} });
  await answer;
  assert.equal((await w.tryouts.tool(E, { artifact: 'nope' })).status, 400);
  assert.equal((await w.tryouts.tool(E, { artifact: 'nope' })).status, 400);
  assert.match((await w.tryouts.tool(E, { code })).message, /3 tests a minute/);
  assert.equal(fetched, 1, 'a test that couldn’t start counts too');
  assert.equal(kept(), 0);
});

test('pictures go once, and only the last two results stay', async () => {
  const w = boot({ hold: 60 }),
    ids = [];
  for (let i = 0; i < 3; i++) {
    const { answer, job } = await w.start({ code: 'x' });
    ids.push(job.id);
    w.tell(job.id, 'take');
    w.tell(job.id, 'done', { result: { pictures: [PNG] } });
    assert.deepEqual((await answer).pictures, [PNG]);
  }
  assert.match((await w.tryouts.tool(E, { test: ids[0] }, 'a')).message, /isn’t known/);
  const again = await w.tryouts.tool(E, { test: ids[2] }, 'a');
  assert.equal(again.state, 'tested');
  assert.equal(again.pictures, undefined);
  assert.match(again.card.no_picture, /had its pictures/);
});

test('steps are checked, and each problem names its step', () => {
  const no = (step, why) =>
    assert.throws(
      () => stepsOf([{ wait: 1 }, step], IN),
      (e) => why.test(e.message) && /^Step 2/.test(e.message),
    );
  no({}, /exactly one/);
  no({ press: 'a', in: 'go' }, /exactly one/);
  no({ in: 'x' }, /It has: words, level/);
  no({ in: 'level', value: 2 }, /0 to 1/);
  no({ in: 'level' }, /null for a number that stopped/);
  no({ in: 'words' }, /text/);
  no({ in: 'keys', value: 'x' }, /MIDI/);
  no({ drag: 'a' }, /two numbers/);
  no({ fill: 'a' }, /needs a value/);
  no({ wait: 9000 }, /5000/);
  no({ key: '' }, /one key/);
  assert.throws(() => stepsOf(Array(21).fill({ wait: 1 }), IN));
  assert.deepEqual(stepsOf([{ in: 'go', value: 'x' }, { look: 1 }], IN), [{ in: 'go' }, { look: true }]);
});

test('what comes out is gathered for each step', () => {
  const g = gathering([
    { name: 't', type: 'text' },
    { name: 'n', type: 'number' },
    { name: 'v', type: 'video' },
    { name: 'go', type: 'trigger' },
  ]);
  g.send('t', 'a');
  g.send('t', 'b');
  g.send('n', 0.2);
  g.send('n', 3);
  g.send('go');
  g.send('v', undefined, true);
  assert.match(g.send('x', 1), /no outlet/);
  assert.match(g.send('t', undefined, true), /not a canvas/);
  assert.match(g.send('v', 'x', false), /takes a canvas/);
  const out = g.done();
  assert.deepEqual(out.t, { times: 2, last: 'b' });
  assert.deepEqual([out.n.last, out.n.lowest, out.n.highest, !!out.n.note], [1, 0.2, 1, true]);
  assert.equal(out.go.times, 1);
  assert.equal(out.v.times, 1);
  assert.equal(g.done(), null);
  assert.equal(g.send('n', null), '');
  assert.deepEqual(g.done().n, { times: 1, last: null }, 'nothing from now on');
  assert.equal(named({ in: 'words', value: 'x'.repeat(60) }).length, 53);
  assert.equal(named({ drag: '#a', by: [1, 2] }), 'drag #a by 1, 2');
});

test('the page that’s tested counts its lines right, and only it has the hand', () => {
  for (const kind of ['part', 'page', 'react']) {
    const page = framePage('FIRST LINE', kind, true);
    assert.match(page, /hetu: 'tryout'/);
    assert.doesNotMatch(framePage('x', kind), /hetu: 'tryout'/);
    assert.equal((page.match(/<script>/g) || []).length, (page.match(/<\/script>/g) || []).length);
  }
});

test('over the desk’s addresses: only the owner’s page takes a test, and its card is sealed', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E }, adminToken: ADMIN });
  const agent = async (args) =>
    (
      await fetch(`${w.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool: 'artifact_test', args }),
      })
    ).json();
  const say = (body) => w.call('/desk/api/tryouts', { method: 'POST', body, headers: { origin: w.base } });
  assert.ok([401, 403].includes((await say({ id: 'x', what: 'take' })).status));
  await w.call('/login?rd=/');
  const look = async (q = '?tests=sealed') => (await (await w.call(`/desk/api/changes${q}`)).json()).test;
  assert.equal(await look(), undefined);
  const answer = agent({ code: '<p>hi</p>' });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(await look(''), undefined);
  const { id } = await look(),
    at = `/desk/made/try/${id}`;
  assert.equal((await w.call(at)).status, 404);
  await say({ id, what: 'take' });
  const page = await w.call(at);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /sandbox allow-scripts.*connect-src 'none'/);
  assert.equal(page.headers.get('connection-allowlist'), '()');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${w.base}${at}`)).status, 401, 'not for someone who isn’t signed in');
  await say({ id, what: 'done', result: { steps: [], pictures: [PNG] } });
  assert.deepEqual((await answer).pictures, [PNG]);
  assert.equal((await w.call(at)).status, 404);
});
