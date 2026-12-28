// Which cards an agent may test together, and what it hears of them (src/custom/tryout-with.js, tryout.js). How the values go is in test-browser/joined.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeTryouts } from '../../src/custom/tryout.js';
import { alike, makeLikeAny } from '../../src/custom/tryout-with.js';
import { makeWires } from '../../desk/custom/tryout-wires.js';

const E = 'fran@example.com',
  X = [{ name: 'x', type: 'text' }],
  Y = [{ name: 'y', type: 'text' }];
/** Room → Bar → Meter on one board. */
function boot() {
  const clock = { t: 1e12 },
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    tryouts = makeTryouts({ made, now: () => clock.t, limits: { hold: 300, perMinute: 100 } }),
    card = (name, more = {}) => {
      const r = made.tool(E, 'artifact_make', { name, code: `<p>${name}</p>`, inlets: X, outlets: Y, ...more });
      assert.equal(r.status, 200, r.message);
      return r;
    };
  const room = card('Room'),
    bar = card('Bar', { cords: [{ from: room.card, out: 'y', to: 'this', in: 'x' }] }),
    meter = card('Meter', { cords: [{ from: bar.card, out: 'y', to: 'this', in: 'x' }] });
  const start = async (args, joins = true, sealed = true) => {
    tryouts.offer(E, sealed, false, joins);
    const answer = tryouts.tool(E, args, 'a');
    await new Promise((r) => setTimeout(r, 20));
    return { answer, job: tryouts.offer(E, sealed, false, joins) };
  };
  const main = { artifact: room.artifact, card: room.card, with: [bar.card] };
  const tell = (id, what, more) => tryouts.tell(E, { id, what, ...more });
  return { clock, db, desk, made, tryouts, card, room, bar, meter, start, main, tell };
}

test('the page gets each card, what it saved and the cords, and the agent hears what was left out', async () => {
  const w = boot();
  w.made.keep(E, w.bar.card, { state: '{"rest":0.3}' });
  const { answer, job } = await w.start({ ...w.main, steps: [{ in: 'x', value: 'hi', card: w.bar.card }] });
  const { spec } = w.tell(job.id, 'take');
  assert.deepEqual(
    spec.others.map((o) => [o.card, o.name, o.saved]),
    [[w.bar.card, 'Bar', { rest: 0.3 }]],
  );
  assert.deepEqual(spec.cords, [{ from: w.room.card, out: 'y', to: w.bar.card, in: 'x', type: 'text' }]);
  assert.deepEqual(spec.steps, [{ in: 'x', value: 'hi', card: w.bar.card }]);
  assert.match(w.tryouts.page(E, job.id, 1), /Bar/);
  assert.equal(w.tryouts.page(E, job.id, 2), null);
  const others = [
    { card: w.bar.card, gave: { y: 'z' }, name: 'forged' },
    { card: 'p-other', gave: { y: 'z' } },
  ];
  w.tell(job.id, 'done', {
    result: { steps: [{ step: 'start', others }], saved: { a: 1 }, others: [{ card: w.bar.card, text: 'lit' }] },
  });
  const got = await answer;
  assert.deepEqual(got.card.steps[0].others, [{ card: w.bar.card, name: 'Bar', gave: { y: 'z' } }]);
  assert.deepEqual(got.card.others, [{ card: w.bar.card, name: 'Bar', text: 'lit' }]);
  assert.equal(got.card.saved, undefined);
  assert.deepEqual(got.not_in_the_test, [{ from: w.bar.card, out: 'y', to: w.meter.card, in: 'x' }]);
  assert.equal(w.tryouts.testedOf(E, '<p>Room</p>'), 'with other cards', 'not the test by itself');
});

test('only a page that seals cards and knows of this gets such a test', async () => {
  const w = boot();
  for (const [joins, sealed] of [
    [false, true],
    [true, false],
  ]) {
    const { answer, job } = await w.start(w.main, joins, sealed);
    assert.equal(job, null);
    assert.match((await answer).next, /seals them/);
  }
  const { answer, job } = await w.start(w.main);
  assert.ok(job);
  w.clock.t += 9000;
  assert.equal(w.tryouts.offer(E, false, false, true), null);
  w.tell(job.id, 'take');
  w.tell(job.id, 'done', { result: { steps: [] } });
  await answer;
});

test('a card that’s closed, Live, held, Hetu’s own, 3D or elsewhere isn’t run along', async () => {
  const w = boot(),
    no = async (args) => {
      const { answer, job } = await w.start({ ...w.main, ...args });
      assert.equal(job, null);
      return (await answer).message;
    };
  const heavy = w.card('Space', { code: '<canvas></canvas><script>c.getContext("webgl2")</script>' });
  assert.match(await no({ with: [heavy.card] }), /graphics card/);
  assert.match(await no({ with: ['p-nowhere'] }), /isn’t on that board/);
  assert.match(await no({ with: [w.room.card] }), /in it anyway/);
  assert.match(await no({ with: [] }), /1 to 5/);
  assert.match(await no({ card: w.bar.card }), /of this artifact/);
  assert.match(await no({ with: undefined }), /go with with/);
  assert.match(await no({ cords: [{ from: w.bar.card, out: 'nope', to: w.room.card, in: 'x' }] }), /Cord 1/);
  assert.match(await no({ cords: [{ from: w.bar.card, out: 'y', to: w.meter.card, in: 'x' }] }), /cards of this test/);
  assert.match(await no({ cords: [{ from: w.bar.card, out: 'y', to: w.room.card, in: 'x' }] }), /loop/);
  assert.match(await no({ steps: [{ in: 'x', value: 'a', card: w.meter.card }] }), /isn’t in this test/);
  const { lives } = w.desk.locks;
  w.desk.locks.lives = () => new Set([w.bar.card]);
  assert.match(await no({}), /Live/);
  w.desk.locks.lives = lives;
  w.desk.locks.set(E, [w.bar.card], 'private');
  const said = await no({});
  assert.match(said, /private/);
  assert.doesNotMatch(said, /Bar/);
  w.desk.locks.set(E, [w.bar.card], '');
  w.db.prepare('UPDATE desk_made_versions SET held = 1 WHERE id = ?').run(w.bar.artifact);
  assert.match(await no({}), /someone else/);
});

test('what a private card gave on is closed two cords further too', async () => {
  const w = boot();
  w.desk.locks.set(E, [w.room.card], true);
  const { answer, job } = await w.start({ artifact: w.bar.artifact, card: w.bar.card, with: [w.meter.card] });
  assert.equal(job, null);
  assert.equal((await answer).status, 400);
  const more = await w.start({ code: '<p>new</p>', with: [w.meter.card] });
  assert.equal(more.job, null);
  assert.match((await more.answer).message, /stay on the desk|private/);
});

test('one that’s closed meanwhile takes the whole answer with it', async () => {
  for (const when of ['before it’s fetched', 'before the answer']) {
    const w = boot(),
      { answer, job } = await w.start(w.main),
      close = () => {
        w.desk.locks.set(E, [w.bar.card], 'private');
      };
    if (when === 'before it’s fetched') close();
    const took = w.tell(job.id, 'take');
    assert.equal(!!took.spec, when === 'before the answer');
    if (took.spec) {
      close();
      w.tell(job.id, 'done', { result: { steps: [], text: 'secret', others: [{ card: w.bar.card, text: 'secret' }] } });
    }
    const got = await answer;
    assert.equal(got.status, 400, when);
    assert.doesNotMatch(JSON.stringify(got), /secret|Bar/);
  }
});

test('code that’s mostly someone’s held code gets no other cards', async () => {
  const w = boot(),
    code = `<p id="a">Theirs</p><script>const all = [1, 2, 3].map((x) => x * 2); hetu.on('x', (t) => { document.getElementById('a').textContent = t + all.join(); });</script>`,
    theirs = w.card('Theirs', { code });
  w.db.prepare('UPDATE desk_made_versions SET held = 1 WHERE id = ?').run(theirs.artifact);
  const { answer, job } = await w.start({ code: code.replace('Theirs', 'Mine'), inlets: X, with: [w.bar.card] });
  assert.equal(job, null);
  assert.match((await answer).message, /someone else’s/);
  assert.equal(alike(code, '<p>Something of its own that was written for this card and no other one</p>'), false);
});

test('a circle of cords is stopped at a number of values, and nothing goes on after it', () => {
  const got = [],
    copies = new Map(['a', 'b'].map((k) => [k, { into: (m) => got.push([k, m]), film() {} }])),
    cords = [
      { from: 'a', out: 'o', to: 'b', in: 'i', type: 'trigger' },
      { from: 'b', out: 'o', to: 'a', in: 'i', type: 'trigger' },
    ];
  const wires = makeWires({ cords, copies: () => copies, names: (k) => k, now: () => 5, later: () => 0 });
  wires.send('a', 'o');
  assert.equal(got.length, 0, 'not before every card is up');
  wires.begin();
  for (let i = 0; i < 600; i++) wires.send('a', 'o');
  assert.equal(got.length, 500);
  assert.match(wires.stopped(), /answer each other/);
  wires.send('b', 'o');
  assert.equal(got.length, 500);
});

test('new code is compared with many held ones, also when not all of them can be remembered', async () => {
  const code = (n) => Array.from({ length: 200 }, (_, i) => `const v${n}_${i} = ${n} * ${i};`).join('\n'),
    all = [1, 2, 3, 4].map(code),
    likeAny = makeLikeAny(2500);
  for (let i = 0; i < 2; i++) {
    assert.equal(await likeAny(code(9), all), false);
    assert.equal(await likeAny(`${code(3)}\nconst more = 1;`, all), true);
  }
  assert.equal(await likeAny('x', []), false);
});
