// What Fran names of another board in a Work chat, for its Claude Code to read (src/agents/elsewhere.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';

const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));
const over = { done: true, tokens: { in: 1, out: 1 } };
/** Two cards on the first board, and Lamp and Stairs with a cord between them on another. */
async function ready(t) {
  const d = await boot(t);
  await d.join();
  await d.offers();
  const { made } = d.site,
    far = made.tool(E, 'board_make', { name: 'Studio plans', author: 'claude' }).board.id,
    lamp = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Lamp',
      code: 'let fade = 3;',
      board: far,
      outlets: [{ name: 'out', type: 'number' }],
    }).card,
    stairs = made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Stairs',
      code: 'let step = 9;',
      board: far,
      inlets: [{ name: 'x', type: 'number' }],
      cords: [{ from: lamp, out: 'out', to: 'this', in: 'x' }],
    }).card,
    home = d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one)).id,
    post = (words, elsewhere, card = d.one) => d.api('/desk/api/talks', 'POST', { card, words, elsewhere });
  return {
    ...d,
    far,
    lamp,
    stairs,
    home,
    own: chatOf(home),
    post,
    link: `[Studio plans](https://hetu.test/?board=${far})`,
  };
}
const begin = async (d, words, named, card, n = 0) => {
  const r = await d.post(words, named, card);
  assert.equal(r.error, undefined);
  const job = await d.next(n);
  await d.say(job, { took: true });
  return job;
};

test('a card that’s named can be read, and nothing else of its board', async (t) => {
  const d = await ready(t);
  for (const [n, card] of [d.one, d.own].entries()) {
    const job = await begin(d, `Fade like [[card:${d.lamp}]]`, [{ card: d.lamp }], card, n),
      [x] = dataOf(job).named_elsewhere;
    assert.deepEqual([x.card, x.name, x.on.name], [d.lamp, 'Lamp', 'Studio plans']);
    const got = await d.use(job, 'card_read', { card: d.lamp });
    assert.match(got.code, /fade = 3/);
    assert.equal(got.on_another_board, 'Studio plans');
    assert.ok((await d.use(job, 'card_read', { card: d.stairs })).problem);
    assert.match((await d.use(job, 'card_read', { elsewhere: d.far })).problem, /didn’t name that board/);
    assert.ok((await d.use(job, 'card_read', { card: d.lamp, values: true })).problem, 'not what its cords carry');
    assert.ok((await d.use(job, 'card_suggest', { move_to: d.lamp, found: 'x' })).problem, 'no work moves there');
    await d.say(job, { text: 'Read.', new: true }, over);
  }
  assert.ok(d.trail.some((e) => e.do === 'agent-elsewhere' && e.board === d.far));
});

test('a board that’s named shows its cards and cords, and opens its cards', async (t) => {
  const d = await ready(t),
    job = await begin(d, `What is on ${d.link}?`, [{ board: d.far }]),
    got = await d.use(job, 'card_read', { elsewhere: d.far });
  assert.deepEqual(got.cards.map((c) => c.name).sort(), ['Lamp', 'Stairs']);
  assert.equal(got.cords.length, 1);
  assert.equal(got.steps, undefined, 'nothing can be changed there');
  assert.match((await d.use(job, 'card_read', { card: d.stairs })).code, /step = 9/);
  const cut = { tool: 'board_cords', args: { unplug: [{ from: d.lamp, out: 'out', to: d.stairs, in: 'x' }] } };
  assert.match((await d.use(job, 'card_suggest', { board: [cut], why: 'x' })).problem, /Read the board first/);
  await d.use(job, 'card_read', { board: true });
  assert.ok((await d.use(job, 'card_suggest', { board: [cut], why: 'x' })).problem, 'its cords are not this board’s');
});

test('an id opens nothing when Fran didn’t name it, and the next message starts with nothing open', async (t) => {
  const d = await ready(t);
  // In the words only, as in a pasted text, and in what the page sent only.
  let job = await begin(d, `See [[card:${d.lamp}]]`, undefined);
  assert.equal(dataOf(job).named_elsewhere, undefined);
  assert.ok((await d.use(job, 'card_read', { card: d.lamp })).problem);
  await d.say(job, { text: 'No.', new: true }, over);
  job = await begin(d, 'See it', [{ card: d.lamp }, { board: d.far }, null, { card: 7 }], d.one, 1);
  assert.ok((await d.use(job, 'card_read', { card: d.lamp })).problem);
  await d.say(job, { text: 'No.', new: true }, over);
  job = await begin(d, `See [[card:${d.lamp}]]`, [{ card: d.lamp }], d.one, 2);
  assert.ok((await d.use(job, 'card_read', { card: d.lamp })).code);
  await d.say(job, { text: 'Yes.', new: true }, over);
  job = await begin(d, 'And now?', [], d.one, 3);
  assert.ok((await d.use(job, 'card_read', { card: d.lamp })).problem);
  const many = Array.from(
    { length: 7 },
    () =>
      d.site.made.tool(E, 'artifact_make', { about: 'A card to test with', name: 'N', code: 'n', board: d.far }).card,
  );
  assert.match(
    (
      await d.post(
        many.map((c) => `[[card:${c}]]`).join(' '),
        many.map((card) => ({ card })),
      )
    ).error,
    /6 things/,
  );
});

test('what a card there has saved isn’t told, and no setting moves between two boards', async (t) => {
  const d = await ready(t),
    kept = d.site.made.keep(E, d.lamp, {
      state: '{"fade":3}',
      version: 1,
      by: 'you',
      turn: d.site.made.turns(E)[d.lamp],
    }),
    job = await begin(d, `Fade like ${d.link}`, [{ board: d.far }], d.own),
    got = await d.use(job, 'card_read', { elsewhere: d.far });
  assert.equal(kept.status, 200);
  assert.equal(got.cards.find((c) => c.card === d.lamp).settings_it_keeps, undefined);
  await d.use(job, 'card_read', { board: true });
  const settings = [{ from: d.lamp, to: d.one, names: { fade: 'fade' } }];
  assert.match((await d.use(job, 'card_suggest', { settings, why: 'x' })).problem, /stay on this board/);
});

test('closed cards stay shut, named or on a board that’s named', async (t) => {
  const d = await ready(t);
  d.site.desk.locks.set(E, [d.stairs], true);
  const job = await begin(d, `See [[card:${d.stairs}]] and ${d.link}`, [{ card: d.stairs }, { board: d.far }]);
  assert.deepEqual(dataOf(job).named_elsewhere[0], { card: d.stairs, closed: true });
  assert.match((await d.use(job, 'card_read', { card: d.stairs })).problem, /closed to you/);
  const got = await d.use(job, 'card_read', { elsewhere: d.far }),
    stairs = got.cards.find((c) => c.card === d.stairs);
  assert.deepEqual([stairs.closed, stairs.name], [true, undefined]);
  assert.deepEqual(got.cords, [{ from: d.lamp, to: d.stairs }]);
  // Closed between two reads. What it feeds counts as closed too, as everywhere.
  assert.ok((await d.use(job, 'card_read', { card: d.lamp })).code);
  d.site.desk.locks.set(E, [d.lamp], true);
  assert.equal((await d.use(job, 'card_read', { card: d.lamp })).code, undefined);
});

test('a stranger’s card isn’t read from another board, and its name isn’t told', async (t) => {
  const d = await ready(t),
    real = d.site.made.foreign;
  d.site.made.foreign = (e, x) => x.p.id === d.lamp || real(e, x);
  const job = await begin(d, `See [[card:${d.lamp}]] and ${d.link}`, [{ card: d.lamp }, { board: d.far }]);
  assert.equal(dataOf(job).named_elsewhere[0].name, undefined);
  assert.match((await d.use(job, 'card_read', { card: d.lamp })).problem, /from someone else/);
  const got = await d.use(job, 'card_read', { elsewhere: d.far });
  assert.ok(!JSON.stringify(got).includes('Lamp'));
});

test('after a read elsewhere, what it suggests for its board waits, also with Auto allow on', async (t) => {
  const d = await ready(t),
    cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } };
  d.box.agent.offers.allow(E, true);
  const job = await begin(d, `As on [[card:${d.lamp}]]`, [{ card: d.lamp }], d.own);
  await d.use(job, 'card_read', { card: d.lamp });
  await d.use(job, 'card_read');
  const got = await d.use(job, 'card_suggest', { board: [cut], why: 'As there.' });
  assert.ok(!got.applied && got.held, JSON.stringify(got));
});

test('the right goes along when the message moves to another card', async (t) => {
  const d = await ready(t),
    job = await begin(d, `Fade like [[card:${d.lamp}]]`, [{ card: d.lamp }]);
  assert.equal((await d.use(job, 'card_suggest', { move_to: d.two, found: 'It is there.' })).moved_to, d.two);
  assert.match((await d.use(job, 'card_read', { card: d.lamp })).code, /fade = 3/);
});

test('work for the other board goes there as a plan, with one press', async (t) => {
  const d = await ready(t),
    job = await begin(d, `Fade like [[card:${d.lamp}]]`, [{ card: d.lamp }], d.own);
  await d.use(job, 'card_read', { card: d.lamp });
  assert.match((await d.use(job, 'card_suggest', { plan: 'x', for_board: d.home })).problem, /named_elsewhere/);
  const got = await d.use(job, 'card_suggest', { plan: 'Lamp gives out its fade time.', for_board: d.far });
  assert.ok(got.waits, JSON.stringify(got));
  await d.say(job, { text: 'There.', new: true }, over);
  const [x] = (await d.api('/desk/api/talks')).plans;
  assert.deepEqual([x.card, x.to], [d.own, d.far]);
  assert.equal(d.jobs.length, 1);
  const r = await d.site.call('/desk/api/agent', {
    method: 'POST',
    body: { do: 'go', id: x.id },
    headers: { origin: d.site.base },
  });
  assert.equal(r.status, 200);
  const next = await d.next(1),
    data = dataOf(next);
  await d.say(next, { took: true });
  assert.equal(data.board, d.far);
  assert.equal(data.agreed_plan.plan, 'Lamp gives out its fade time.');
  assert.match(data.agreed_plan.from, /another board/);
  assert.equal(data.named_elsewhere, undefined, 'it’s its own board now');
  // The board it came from isn't open from there.
  assert.ok((await d.use(next, 'card_read', { card: d.one })).problem);
  assert.deepEqual((await d.api('/desk/api/talks')).plans, [{ id: x.id, card: d.own, went: chatOf(d.far) }]);
});

test('what was named goes with its message', async (t) => {
  const d = await ready(t);
  d.halt(1);
  await d.post(`See [[card:${d.lamp}]]`, [{ card: d.lamp }]);
  const { wish } = d.talks.said(E, d.one).at(-1) ?? {};
  const id = d.talks.said(E, d.one).findLast((m) => m.text !== undefined).id;
  assert.equal(d.agent.along.of(E, id, d.talks.at(E, d.one)).cards.length, 1, String(wish));
  await d.api('/desk/api/wishes', 'DELETE', { id });
  await d.api('/desk/api/talks', 'DELETE', { card: d.one, all: true });
  await until(() => d.agent.along.of(E, id, d.talks.at(E, d.one)).cards.length === 0);
});

const go = (d, x) => d.api('/desk/api/agent', 'POST', { do: 'go', id: x.id });
test('a plan takes along only what stands under it, and a later one no more than that', async (t) => {
  const d = await ready(t),
    third = d.site.made.tool(E, 'board_make', { name: 'Garden', author: 'claude' }).board.id,
    rose = d.site.made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Rose',
      code: 'let petals = 5;',
      board: third,
    }).card,
    shut = d.site.made.tool(E, 'artifact_make', {
      about: 'A card to test with',
      name: 'Diary',
      code: 'x',
      board: third,
    }).card,
    names = [{ card: d.lamp }, { card: rose }, { card: shut }];
  d.site.desk.locks.set(E, [shut], true);
  const job = await begin(d, names.map((x) => `[[card:${x.card}]]`).join(' '), names);
  await d.use(job, 'card_read', { card: d.lamp });
  assert.ok((await d.use(job, 'card_suggest', { plan: 'Lamp fades like Rose opens.', for_board: d.far })).waits);
  await d.say(job, { text: 'There.', new: true }, over);
  const [x] = (await d.api('/desk/api/talks')).plans;
  assert.deepEqual(x.may, [{ name: 'Rose', on: 'Garden' }], 'not the board it goes to, and nothing closed');
  d.site.desk.locks.set(E, [shut], false);
  assert.equal((await go(d, x)).error, undefined);
  const there = await d.next(1);
  await d.say(there, { took: true });
  assert.deepEqual(
    dataOf(there).named_elsewhere.map((n) => n.name),
    ['Rose'],
  );
  assert.match((await d.use(there, 'card_read', { card: rose })).code, /petals/);
  assert.ok((await d.use(there, 'card_read', { card: shut })).problem, 'it didn’t stand under the plan');
  // A plan that goes on from there takes no more along either.
  assert.ok((await d.use(there, 'card_suggest', { plan: 'Rose opens in 3 seconds.', for_board: third })).waits);
  await d.say(there, { text: 'And there.', new: true }, over);
  const y = (await d.api('/desk/api/talks')).plans.find((p) => p.to === third);
  assert.equal(y.may, undefined);
  assert.equal((await go(d, y)).error, undefined);
  const last = await d.next(2);
  await d.say(last, { took: true });
  assert.ok((await d.use(last, 'card_read', { card: d.lamp })).problem);
});

test('parts take along what the list says, and what they suggest says where it was read', async (t) => {
  const d = await ready(t),
    job = await begin(d, `Fade like [[card:${d.lamp}]]`, [{ card: d.lamp }], d.own),
    give = [
      { card: d.one, part: 'Fade.' },
      { card: d.two, part: 'Fade too.' },
    ];
  await d.use(job, 'card_read');
  await d.use(job, 'card_read', { card: d.lamp });
  assert.ok((await d.use(job, 'card_suggest', { give, why: 'x' })).suggested);
  await d.say(job, { text: 'Both.', new: true }, over);
  const [x] = (await d.api('/desk/api/talks')).shares;
  assert.deepEqual([x.may, x.from], [[{ name: 'Lamp', on: 'Studio plans' }], ['Studio plans']]);
  await d.api('/desk/api/agent', 'POST', { do: 'start', id: x.id, stamp: x.stamp });
  const part = await d.next(1);
  await d.say(part, { took: true });
  assert.match((await d.use(part, 'card_read', { card: d.lamp })).code, /fade = 3/);
  assert.ok((await d.use(part, 'card_read', { card: d.stairs })).problem);
  await d.use(part, 'card_read');
  await d.use(part, 'card_suggest', { edits: [{ old: 'one', new: 'fade' }], changes: 'It fades.' });
  const { offered } = await d.api('/desk/api/changes');
  assert.deepEqual(offered.find((o) => o.id === d.art).from, ['Studio plans']);
});

test('a suggestion says which board was read for it, for as long as it waits', async (t) => {
  const d = await ready(t),
    cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } },
    boards = async () => (await d.api('/desk/api/talks')).boards;
  let job = await begin(d, 'Unplug it', [], d.own);
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { board: [cut], why: 'x' });
  await d.say(job, { text: 'Yes.', new: true }, over);
  assert.equal((await boards())[0].from, undefined, 'nothing was read elsewhere');
  job = await begin(d, `As on [[card:${d.lamp}]]`, [{ card: d.lamp }], d.own, 1);
  await d.use(job, 'card_read', { card: d.lamp });
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { board: [cut], why: 'As there.' });
  await d.say(job, { text: 'Yes.', new: true }, over);
  assert.deepEqual((await boards())[0].from, ['Studio plans']);
  // Emptying the chat doesn't take that off a change that still waits.
  await d.api('/desk/api/talks', 'DELETE', { card: d.own, all: true });
  job = await begin(d, 'Hello', [], d.own, 2);
  await d.use(job, 'card_read');
  assert.deepEqual((await boards())[0]?.from, ['Studio plans']);
});

test('before it’s sent, the chat hears what of a message can’t be read, and why', async (t) => {
  const d = await ready(t),
    real = d.site.made.foreign,
    ask = async (...of) =>
      (await d.api(`/desk/api/talks/shut?card=${d.one}${of.map((x) => `&of=${x}`).join('')}`)).elsewhere;
  assert.deepEqual(
    await ask(`board.${d.far}`, `card.${d.lamp}`, `card.${d.two}`, `board.${d.home}`, 'card.gone', 'x'),
    [
      { of: `board.${d.far}`, why: '' },
      { of: `card.${d.lamp}`, why: '' },
    ],
  );
  d.site.desk.locks.set(E, [d.stairs], true);
  d.site.made.foreign = (e, x) => x.p.id === d.lamp || real(e, x);
  assert.deepEqual(await ask(`card.${d.stairs}`, `card.${d.lamp}`), [
    { of: `card.${d.stairs}`, why: 'closed' },
    { of: `card.${d.lamp}`, why: 'theirs' },
  ]);
});

test('with new versions going in at once, one that was written after a read elsewhere waits, and so does the next', async (t) => {
  const d = await ready(t),
    version = () => d.site.made.get(E, d.art).version,
    change = (job, old, now) => d.use(job, 'card_suggest', { edits: [{ old, new: now }], changes: `It says ${now}.` });
  d.site.undoing.set(E, true);
  let job = await begin(d, 'Say two', []);
  await d.use(job, 'card_read');
  assert.equal((await change(job, 'one', 'two')).version, 2, 'nothing was read elsewhere yet');
  await d.say(job, { text: 'Two.', new: true }, over);
  job = await begin(d, `Fade like [[card:${d.lamp}]]`, [{ card: d.lamp }], d.one, 1);
  await d.use(job, 'card_read');
  await d.use(job, 'card_read', { card: d.lamp });
  const got = await change(job, 'two', 'three');
  assert.ok(!got.used && !got.version, JSON.stringify(got));
  assert.equal(version(), 2);
  assert.ok(d.site.made.waitsOn(E, d.art));
  await d.say(job, { text: 'It waits.', new: true }, over);
  // The chat still knows what was read, so a later message without a name changes nothing in that.
  job = await begin(d, 'Say four instead', [], d.one, 2);
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { code: 'four', changes: 'It says four.' });
  assert.equal(version(), 2);
});
