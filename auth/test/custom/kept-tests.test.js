// Tests that stay with a card (src/custom/kept-tests.js): kept, held against new code, and answered by Fran. The open desk is played here: what comes out is made up from the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootAuth } from '../helpers.js';
import { makeStory } from '../../src/agents/story.js';
import { inWords, wentWrong } from '../../desk/custom/kept-words.js';
import { broughtBy, ofItself, stepsFor, summed } from '../../desk/custom/card-tests.js';
import { testsSay } from '../../desk/custom/update-rules.js';
import { causesOf } from '../../desk/agents/why.js';
import { docOf, judge, record } from '../../src/custom/kept-judge.js';

const E = 'fran@example.com',
  PORTS = {
    in: [{ name: 'f', type: 'text', label: 'Fahrenheit' }],
    out: [{ name: 'c', type: 'text', label: 'Celsius' }],
  };
/** Pretend code: "times N" gives N times what comes in. */
const ran = (spec, code) => {
  const by = Number(/times ([\d.]+)/.exec(code)?.[1] ?? 0),
    now = /clock/.test(code) ? Math.random() : 0;
  const steps = [
    { did: 'start' },
    ...spec.steps.map((s) => ({ did: 'x', gave: { c: { times: 1, last: s.value * by + now } } })),
  ];
  if (/broken/.test(code)) steps[0].problems = ['x is not defined'];
  return { steps, text: `Is ${by}`, problems: [], ms: 5 };
};
async function boot(t) {
  const site = await bootAuth(t, {
    adminToken: 'a'.repeat(40),
    env: { SIGNIN_EMAILS: E, OWNER_EMAILS: E, APP_HETU_EMAILS: E },
    agented: ({ db, talks, made }) => ({
      story: makeStory({
        db,
        talks,
        code: (e, id, n) => made.get(e, id, n)?.code ?? null,
        waits: (e, id) => made.waitsOn(e, id)?.id || '',
      }),
    }),
  });
  await site.call('/login?rd=/');
  const card = site.made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Degrees',
    code: '<p>times 2</p>',
    inlets: PORTS.in,
    outlets: PORTS.out,
  });
  assert.equal(card.status, 200, JSON.stringify(card));
  const api = async (p, method = 'GET', body) => {
    const r = await site.call(p, { method, body, headers: { origin: site.base } });
    return { status: r.status, ...(await r.json()) };
  };
  const agent = async (tool, args) => {
    const r = await fetch(`${site.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tool, args }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  /** An open desk that seals cards. */
  let going = null;
  const ranOf = [],
    during = { does: null }; // what happens while a test runs
  const open = (sealed = true) => {
    const { tryouts } = site;
    tryouts.offer(E, sealed);
    going = setInterval(() => {
      if (sealed) site.keptTests.look(E);
      let id = tryouts.offer(E, sealed)?.id;
      while (id) {
        const got = tryouts.tell(E, { id, what: 'take' });
        if (got.status !== 200) return;
        const page = tryouts.page(E, id);
        during.does?.();
        ranOf.push(/times [\d.]+/.exec(page)?.[0]);
        id = tryouts.tell(E, { id, what: 'done', result: ran(got.spec, page.slice(page.lastIndexOf('<p>'))) }).next;
      }
    }, 15);
    t.after(() => clearInterval(going));
  };
  const close = () => clearInterval(going);
  const update = (code, more = {}) =>
    agent('artifact_update', { artifact: card.artifact, from_version: version(), code, ...more });
  const tests = (b) => api(`/desk/api/made/${card.artifact}/tests`, b ? 'POST' : 'GET', b);
  const version = () => site.made.get(E, card.artifact).version;
  const keep = (name = 'Doubles', value = 10, more = {}) =>
    agent('artifact_test', { artifact: card.artifact, keep: name, steps: [{ in: 'f', value }], ...more });
  return { site, card, id: card.artifact, api, agent, open, close, update, tests, version, keep, ranOf, during };
}

test('what it says in words, and when it passes', () => {
  const doc = docOf({ steps: [{ in: 'f', value: 72 }], expect: [{ out: 'c', is: 22.2 }] }, PORTS);
  assert.equal(inWords(doc, PORTS), '72 in, 22.2 out');
  const gave = (last, more) => ({
    steps: [{ did: 'start' }, { did: 'x', gave: { c: { times: 1, last } } }],
    text: '',
    ...more,
  });
  assert.equal(judge(doc, gave(22.205), PORTS), null, 'near enough');
  assert.equal(judge(doc, gave('22.2'), PORTS), null, 'a number written as text');
  const off = judge(doc, gave(71.9), PORTS);
  assert.match(wentWrong({ name: 'Warm', ...off }), /22\.2.*71\.9/);
  assert.match(judge(doc, gave(22.2), { ...PORTS, out: [] }).error, /gone/);
  assert.match(judge(doc, { steps: [{ problems: ['no'] }, {}] }, PORTS).error, /no/);
  assert.throws(() => docOf({ steps: [], expect: [{ out: 'nope', is: 1 }] }, PORTS), /no outlet/);
  // What changes by itself is only said to come.
  const twice = record(PORTS, gave(1), gave(2));
  assert.deepEqual(twice, [{ step: 1, out: 'c', gave: true }]);
  assert.equal(record(PORTS, gave(1), gave(1))[0].is, 1);
});

test('an agent keeps one, and its next version goes in once it passes', async (t) => {
  const b = await boot(t);
  assert.equal((await b.keep()).state, 'not_tested', 'nobody is there');
  b.open();
  const kept = await b.keep();
  assert.equal(kept.kept?.in_words, '10 in, 20 out', JSON.stringify(kept));
  const bad = await b.update('<p>times 3</p>');
  assert.equal(bad.tests, 'fails 1 of 1', JSON.stringify(bad));
  assert.match(bad.failed[0], /20.*30/);
  assert.equal(b.version(), 1, 'it waits');
  const got = await b.agent('artifact_get', { artifact: b.id });
  assert.equal(got.tests[0].now, 'passes');
  assert.match(got.your_change_fails[0], /30/);
  const good = await b.update('<p>times 2 and nicer</p>');
  assert.match(good.tests, /passes 1 of 1/, JSON.stringify(good));
  assert.equal(good.version, 2);
  assert.equal(good.suggested, undefined);
  assert.equal(b.version(), 2);
  assert.equal(b.site.made.waitsOn(E, b.id), null);
});

test('with no desk open it waits, and goes in when one opens', async (t) => {
  const b = await boot(t);
  b.open();
  await b.keep();
  b.close();
  b.site.tryouts.offer(E, true, true); // the page went to safe mode: nobody tests
  const r = await b.update('<p>times 2 later</p>');
  assert.equal(r.suggested, true, JSON.stringify(r));
  assert.match(r.next, /open desk/);
  assert.equal(b.version(), 1);
  assert.equal((await b.api('/desk/api/changes')).tests[b.id].offer.is, '');
  b.open();
  for (let i = 0; i < 100 && b.version() === 1; i++) await new Promise((go) => setTimeout(go, 50));
  assert.equal(b.version(), 2);
});

test('Fran can use one that fails, and nothing of the agent’s changes a test', async (t) => {
  const b = await boot(t);
  b.open();
  await b.keep();
  await b.update('<p>times 3</p>');
  // Another right answer under the same name only asks.
  const { changes } = { changes: await b.api('/desk/api/changes') };
  assert.equal(changes.tests[b.id].offer.is, 'failed');
  const offer = changes.offered[0].offer;
  const used = await b.api(`/desk/api/made/${b.id}/offer`, 'POST', { offer, reach: '' });
  assert.equal(used.status, 200, JSON.stringify(used));
  assert.equal(b.version(), 2);
  const again = await b.keep();
  assert.equal(again.asked, true, JSON.stringify(again));
  let l = await b.tests();
  assert.equal(l.tests[0].words, '10 in, 20 out');
  assert.equal(l.tests[0].ask.words, '10 in, 30 out');
  const gone = await b.agent('artifact_test', { artifact: b.id, forget: 'doubles' });
  assert.equal(gone.asked, true);
  l = await b.tests({ do: 'answer', test: l.tests[0].test, yes: false });
  assert.equal(l.tests.length, 1);
  assert.equal(l.tests[0].ask, undefined);
  l = await b.tests({ do: 'right', test: l.tests[0].test });
  assert.equal(l.tests[0].words, '10 in, 30 out');
  l = await b.tests({ do: 'drop', test: l.tests[0].test });
  assert.equal(l.tests.length, 0);
  assert.equal((await b.update('<p>times 9</p>')).version, 3, 'without tests it goes in as ever');
});

test('a private card’s tests are Fran’s alone', async (t) => {
  const b = await boot(t);
  b.open();
  await b.keep('Secret sum');
  const shut = b.site.made.isShut;
  b.site.db.prepare('UPDATE desk_made_tests SET private = 1').run();
  assert.equal(typeof shut, 'function');
  const n = b.ranOf.length,
    r = await b.update('<p>times 2 x</p>');
  assert.equal(r.suggested, true);
  assert.match(r.next, /always passes Fran/);
  assert.doesNotMatch(JSON.stringify(r), /test|Secret/i);
  assert.equal(b.ranOf.length, n, 'it was answered before anything ran');
  assert.doesNotMatch(JSON.stringify(await b.agent('artifact_get', { artifact: b.id })), /Secret|"tests"/);
  assert.match((await b.keep('Another')).message, /Only Fran/);
  for (let i = 0; i < 100 && (await b.api('/desk/api/changes')).tests[b.id].offer.is !== 'passed'; i++)
    await new Promise((go) => setTimeout(go, 50));
  assert.equal(b.version(), 1, 'passing gives it nothing');
});

test('a card made private while its tests run: the agent hears what it hears of any that waits', async (t) => {
  const b = await boot(t);
  const put = await b.agent('board_add_card', { board: 'Desk', artifact: b.id });
  assert.equal(put.status, 200, JSON.stringify(put));
  const [{ card }] = b.site.made.cardsOf(E, b.id);
  b.open();
  await b.keep('Secret sum');
  for (const code of ['<p>times 3</p>', '<p>times 2 y</p>']) {
    b.site.db.prepare('UPDATE desk_made_tests SET private = 0').run();
    b.site.desk.locks.set(E, [card], null);
    b.during.does = () => b.site.desk.locks.set(E, [card], 'private');
    const n = b.ranOf.length,
      r = await b.update(code);
    assert.ok(b.ranOf.length > n, 'they ran');
    assert.equal(r.suggested, true, JSON.stringify(r));
    assert.match(r.next, /always passes Fran/);
    assert.doesNotMatch(JSON.stringify(r), /test|Secret|limit|fail/i);
    assert.equal(b.version(), 1);
    b.site.desk.locks.set(E, [card], null);
    assert.doesNotMatch(
      JSON.stringify(await b.agent('artifact_get', { artifact: b.id })),
      /Secret|"tests"/,
      'for good',
    );
    // A Work chat hears no more than that either.
    b.site.db.prepare('UPDATE desk_made_tests SET private = 0').run();
    b.site.db.prepare('DELETE FROM desk_made_tested').run();
    const now = await b.site.keptTests.atOnce(E, b.id, 'x', null);
    assert.doesNotMatch(JSON.stringify(now), /test|Secret|fails/i);
  }
});

test('what can’t be kept, and Fran’s own', async (t) => {
  const b = await boot(t);
  b.open();
  assert.match(
    (await b.keep('Key', 1, { saved: { k: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789' } })).message,
    /key/,
  );
  assert.match((await b.keep('x', 1, { code: 'new' })).message, /as it is/);
  assert.match((await b.keep('')).message, /name/);
  const tried = await b.tests({ do: 'try', steps: [{ in: 'f', value: 4 }] });
  assert.deepEqual(tried.expect, [{ out: 'c', is: 8, within: 0.01 }], JSON.stringify(tried));
  const wrong = { do: 'save', name: 'Four', steps: [{ in: 'f', value: 4 }], expect: [{ out: 'c', is: 9 }] };
  assert.match((await b.tests(wrong)).off, /gives 8 now/);
  assert.equal((await b.tests()).tests.length, 0);
  const l = await b.tests({ ...wrong, sure: true });
  assert.equal(l.tests[0].by, 'you');
  const went = await b.tests({ do: 'run' });
  assert.equal(went.tests[0].is, 'failed');
  assert.equal((await b.api('/desk/api/changes')).tests[b.id].now.failed.length, 1);
  for (let i = 1; i < 12; i++) await b.tests({ ...wrong, name: `T${i}`, sure: true });
  assert.match((await b.tests({ ...wrong, name: 'T13', sure: true })).error, /12/);
  assert.equal(b.site.made.remove(E, b.id).status, 200);
  assert.equal(b.site.db.prepare('SELECT COUNT(*) AS n FROM desk_made_tests').get().n, 0);
});

test('what the desk says of them', () => {
  const t = (more) => ({ id: 'o', only: true, of: 3, failed: [], ...more }),
    fail = { is: 'failed', failed: [{ say: 'a' }, { say: 'b' }, { say: 'c' }] };
  assert.equal(testsSay(undefined, 0), null);
  assert.deepEqual(testsSay(t(fail), 0), {
    fails: true,
    title: 'Claude’s new version fails 3 of 3 tests',
    lines: ['a', 'b'],
    more: 1,
  });
  assert.deepEqual(testsSay(t({ is: '' }), 0), { quiet: true }, 'they run in a moment');
  assert.deepEqual(testsSay(t({ is: '' }), 60_000), { untested: true });
  assert.equal(testsSay(t({ is: 'passed', only: false }), 0), null, 'it waits for Fran for another reason');
  const l = { version: 4, tests: [{ is: 'passed' }, { is: 'failed' }] };
  assert.equal(summed(l), '1 of 2 fails on version 4');
  assert.equal(ofItself({ name: 'Warm', say: '“Warm” should give 1. It gave 2.' }), 'Should give 1. It gave 2.');
  const ports = { in: [...PORTS.in, { name: 'go', type: 'trigger' }, { name: 'n', type: 'number' }], out: [] };
  const got = broughtBy(
    [
      { in: 'f', text: 'x' },
      { in: 'n', number: 0.12345 },
      { in: 'gone', text: 'y' },
    ],
    ports,
  );
  assert.deepEqual(got, { f: 'x', n: 0.123 });
  assert.deepEqual(stepsFor(ports, { ...got, go: true }), [
    { in: 'f', value: 'x' },
    { in: 'n', value: 0.123 },
    { in: 'go' },
  ]);
  assert.equal(
    causesOf([], [], 0, [], [{ id: 'p', made: 'a', version: 2, of: 3, failed: fail.failed }])[0].say,
    'It fails 3 of 3 tests',
  );
});
