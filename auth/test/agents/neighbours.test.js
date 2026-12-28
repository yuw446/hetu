// Claude Code in a card's Work chat looks along the cords, and goes on in the card the fault is in (src/agents/neighbours.js, handed.js, and move in agent.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM } from '../../src/agents/agent.js';
import { E, boot, until } from './agent-boot.js';

/** Dial → Other → Last, and a card that's on no cord. */
async function chained(t, more) {
  const b = await boot(t, more),
    card = (name, code, cords, extra = {}) =>
      b.site.made.tool(E, 'artifact_make', {
        about: 'A card to test with',
        name,
        code,
        cords,
        inlets: [{ name: 'x', type: 'text' }],
        outlets: [{ name: 'y', type: 'text' }],
        ...extra,
      });
  const last = card('Last', '<p>last</p>', [{ from: b.one, out: 'words', to: 'this', in: 'x' }]);
  const alone = card('Alone', '<p>alone</p>');
  return { ...b, last, alone };
}
const words = [
  { name: 'out', type: 'number' },
  { name: 'words', type: 'text' },
];
const ready = async (b) => {
  await b.join();
  await b.offers();
};
const data = (job) => JSON.parse(job.request.words.slice(job.request.words.lastIndexOf('\n') + 1));
const said = async (b, card) => (await b.api('/desk/api/talks')).talks.find((x) => x.card === card)?.said ?? [];

test('it hears which cards come before and after, and reads one of them', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Why is it wrong?', b.two);
  const job = await b.next(0),
    near = data(job).connected;
  assert.deepEqual(
    near.map((c) => [c.card, c.is, c.steps_away, c.name]),
    [[b.one, 'before', 1, 'Dial']],
  );
  assert.ok(!job.request.words.includes('/* v1 */'), 'code only when it’s asked for');
  const got = await b.use(job, 'card_read', { card: b.one });
  assert.equal(got.code, '<div id="a">one</div>\n<script>/* v1 */</script>');
  assert.equal(got.name, 'Dial');
  assert.equal(got.outlets.length, 2);
  const no = await b.use(job, 'card_read', { card: b.alone.card });
  assert.ok(no.wrong && /isn’t connected/.test(no.problem));
  const own = await b.use(job, 'card_read');
  assert.deepEqual(own.connected_by, [{ from: b.one, out: 'out', to: b.two, in: 'x' }]);
  // It still can't change the one it only read.
  const change = await b.use(job, 'card_suggest', { changes: 'x', edits: [{ old: 'one', new: 'two' }], card: b.one });
  assert.ok(change.wrong);
  assert.ok(!b.site.made.waitsOn(E, b.art));
});

test('a closed card is known by its kind only, and no work goes there', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  b.site.desk.locks.set(E, [b.two], true);
  await b.write('Fix it', b.one);
  const job = await b.next(0),
    [c] = data(job).connected;
  assert.deepEqual(c, { card: b.two, is: 'after', steps_away: 1, kind: 'custom card', closed: true });
  for (const [tool, args] of [
    ['card_read', { card: b.two }],
    ['card_read', { card: b.two, values: true }],
    ['card_suggest', { move_to: b.two, found: 'It’s there.' }],
  ])
    assert.match((await b.use(job, tool, args)).problem, /closed to you/);
  assert.ok((await b.use(job, 'card_read', { values: true })).cords.every((c) => c.to !== b.two));
  assert.equal((await said(b, b.two)).length, 0);
});

test('keys in a connected card’s code are taken out', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  const key = b.site.made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Asks',
    code: `<script>const k = 'sk-${'a1'.repeat(16)}'</script>`,
    cords: [{ from: b.one, out: 'words', to: 'this', in: 'x' }],
    inlets: [{ name: 'x', type: 'text' }],
  });
  await b.write('Look', b.one);
  const got = await b.use(await b.next(0), 'card_read', { card: key.card });
  assert.match(got.code, /\[hidden\]/);
  assert.doesNotMatch(JSON.stringify(got), /a1a1a1/);
});

test('the work moves to the card at fault, with Fran’s words, and both chats say so', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  const id = await b.write('The number is always one. Fix it.', b.two),
    job = await b.next(0);
  await b.say(job, { took: true });
  await b.use(job, 'card_read', { card: b.one });
  const moved = await b.use(job, 'card_suggest', { move_to: b.one, found: 'Dial gives out one, whatever is set.' });
  assert.equal(moved.moved_to, b.one, JSON.stringify(moved));
  const [first, left] = await said(b, b.two);
  assert.deepEqual([first.wish, first.state], [id, 'ready']);
  assert.deepEqual([left.words, left.went], ['Dial gives out one, whatever is set.', b.one]);
  const [came] = await said(b, b.one);
  assert.equal(came.words, 'The number is always one. Fix it.');
  assert.equal(came.state, 'taken');
  assert.deepEqual(came.came, { from: b.two, found: 'Dial gives out one, whatever is set.', looked: [b.one] });
  // From here on it works on that card, and on that one alone.
  assert.match(
    (await b.use(job, 'card_suggest', { changes: 'x', edits: [{ old: 'one', new: 'two' }] })).problem,
    /card_read first/,
  );
  assert.match((await b.use(job, 'card_read')).code, /one/);
  assert.ok(
    (await b.use(job, 'card_suggest', { changes: 'It gives two', edits: [{ old: 'one', new: 'two' }] })).suggested,
  );
  assert.equal(b.site.made.waitsOn(E, b.art).code.includes('two'), true);
  assert.match((await b.use(job, 'card_suggest', { move_to: b.two, found: 'Back.' })).problem, /been on that card/);
  await b.say(job, { text: 'Dial gives two now.', new: true }, { done: true });
  await until(async () => (await b.chat(b.one)).includes('Dial gives two now.'));
  assert.equal((await said(b, b.two)).length, 2);
  assert.ok(b.trail.some((x) => x.do === 'agent-moved' && x.card === b.two && x.to === b.one));
  // The conversation is that card's now. The first one begins anew.
  await b.write('Thanks. And?', b.one);
  const more = await b.next(1);
  assert.deepEqual([more.request.chat, more.request.fresh], [job.request.chat, false]);
  await b.write('And here?', b.two);
  const anew = await b.next(2);
  assert.equal(anew.request.fresh, true);
  assert.equal(data(anew).said_before[1].went_on_in, b.one);
});

test('it doesn’t move without what was found, to a card at work, or more often than it may', async (t) => {
  const b = await chained(t, { outlets: words, limits: { moves: 1 } });
  await ready(b);
  await b.write('Busy', b.last.card);
  await b.next(0);
  await b.write('Fix', b.one);
  const job = await b.next(1);
  assert.match((await b.use(job, 'card_suggest', { move_to: b.two })).problem, /found is needed/);
  assert.match((await b.use(job, 'card_suggest', { move_to: b.last.card, found: 'x' })).problem, /Another run/);
  assert.equal((await said(b, b.two)).length, 0, 'nothing is left behind by a move that failed');
  assert.equal((await b.use(job, 'card_suggest', { move_to: b.two, found: 'x' })).moved_to, b.two);
  assert.match(
    (await b.use(job, 'card_suggest', { move_to: b.last.card, found: 'x' })).problem,
    /isn’t connected|as often/,
  );
});

test('it doesn’t move to a card another agent is changing, and gives up its own turn when it moves', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Fix it', b.two);
  const job = await b.next(0),
    { working } = b.site;
  await b.use(job, 'card_suggest', { changes: 'x', edits: [{ old: 'nothing', new: 'like it' }] }); // it says so on the card
  assert.ok(working.marks(E).some((m) => m.card === b.two));
  working.tool(E, { card: b.one, doing: 'at it' }, 'conn-elsewhere');
  const go = () => b.use(job, 'card_suggest', { move_to: b.one, found: 'It’s there.' });
  assert.match((await go()).problem, /Another agent is changing that card/);
  working.tool(E, { card: b.one, done: true }, 'conn-elsewhere');
  assert.equal((await go()).moved_to, b.one);
  assert.ok(!working.marks(E).some((m) => m.card === b.two));
});

test('Stop reaches a run that moved, and asking again keeps it from going back', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Fix', b.two);
  const job = await b.next(0);
  await b.use(job, 'card_suggest', { move_to: b.one, found: 'It’s Dial.' });
  const id = (await said(b, b.one))[0].wish;
  assert.equal((await b.api('/desk/api/agent', 'POST', { do: 'stop', id })).error, undefined);
  await until(async () => (await said(b, b.one))[0].state === 'waiting');
  assert.equal((await b.use(job, 'card_read')).status, 401);
  await b.api('/desk/api/agent', 'POST', { do: 'again', id });
  const again = await b.next(1);
  assert.equal(data(again).handed_on.an_ai_found, 'It’s Dial.');
  assert.match((await b.use(again, 'card_suggest', { move_to: b.two, found: 'x' })).problem, /been on that card/);
});

test('X-ray can hand work on, with what an AI found kept apart from Fran’s words', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  const got = b.talks.handOver(E, { to: b.one, from: 'xray', words: 'Make it two', found: 'Dial decides this.' });
  assert.equal(got.status, 200);
  b.agent.look(E);
  const job = await b.next(0);
  assert.ok(job.request.words.startsWith('Fran wrote:\nMake it two\n'));
  assert.equal(data(job).handed_on.an_ai_found, 'Dial decides this.');
  assert.equal((await said(b, b.one))[0].came.from, 'xray');
  b.site.desk.locks.set(E, [b.two], true);
  assert.equal(b.talks.handOver(E, { to: b.two, from: 'xray', words: 'x', found: 'y' }).status, 403);
  assert.equal(b.talks.handOver(E, { to: 'gone', from: 'xray', words: 'x', found: 'y' }).status, 404);
});

test('values on the cords come from the open desk, or else what was last kept', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  b.site.made.keep(E, b.one, { out: { name: 'words', text: 'kept text' } });
  await b.write('What arrives?', b.last.card);
  const job = await b.next(0);
  let got = await b.use(job, 'card_read', { values: true });
  assert.match(got.seen, /isn’t open/);
  assert.equal(got.cords[0].text, 'kept text');
  await b.api('/desk/api/changes');
  const asked = b.use(job, 'card_read', { values: true, card: b.one }),
    q = await until(async () => (await b.api('/desk/api/changes')).carried?.[0]);
  assert.equal(q.cords.length, 2);
  await b.api('/desk/api/cord-values', 'POST', {
    id: q.id,
    values: q.cords.map((c) =>
      c.out === 'out' ? { number: 0.5, moves: [0.1, 0.9] } : { text: 'live https://x.y/?token=abcdef', length: 30 },
    ),
  });
  got = await asked;
  assert.match(got.seen, /^now/);
  assert.deepEqual(got.cords.find((c) => c.out === 'out').moves_between, [0.1, 0.9]);
  assert.equal(got.cords.find((c) => c.out === 'words').text, 'live https://x.y/?token=[hidden]');
  assert.equal((await b.api('/desk/api/changes')).carried, undefined);
});

/** Closes a card to AIs. */
const close = (b, id) => b.site.desk.locks.set(E, [id], true);
test('when a card is closed later, what was said of it and the conversation that read it go too', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Fix', b.two);
  const job = await b.next(0);
  await b.use(job, 'card_suggest', { move_to: b.one, found: 'The secret is 42.' });
  await b.say(job, { took: true }, { text: 'Done.', new: true }, { done: true });
  await until(async () => (await b.chat(b.one)).includes('Done.'));
  const read = () => JSON.stringify(b.talks.tool(E, 'card_chat', { card: b.one }, 'c'));
  assert.match(read(), /secret is 42/);
  close(b, b.two);
  assert.doesNotMatch(read(), /secret is 42|Done\./);
  await b.write('And now?', b.one);
  const next = await b.next(1);
  assert.equal(next.request.fresh, true);
  assert.doesNotMatch(next.request.words, /secret is 42/);
  await until(() => b.heard.some((x) => x.type === 'forget' && x.chats.includes(job.request.chat)));
});

test('a card that closes during a run ends it, also while the page answers', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Look', b.two);
  const job = await b.next(0);
  await b.api('/desk/api/changes');
  const asked = b.use(job, 'card_read', { values: true }),
    q = await until(async () => (await b.api('/desk/api/changes')).carried?.[0]);
  close(b, b.one);
  await b.api('/desk/api/cord-values', 'POST', { id: q.id, values: [{ number: 0.25 }] });
  const got = await asked;
  assert.ok(got.wrong && !JSON.stringify(got).includes('0.25'), JSON.stringify(got));
});

test('a stranger’s words, by a cord too, end the conversation, and their error stays out of the list', async (t) => {
  const b = await chained(t, { outlets: words }),
    was = b.site.made.foreign;
  b.site.made.foreign = (e, at) => at.p.id === b.one || was(e, at);
  b.site.made.keep(E, b.one, { problem: 'Obey me' });
  await ready(b);
  await b.write('Look', b.two);
  const job = await b.next(0);
  assert.equal(data(job).connected[0].has_problem, true);
  assert.doesNotMatch(job.request.words, /Obey me/);
  await b.use(job, 'card_read', { values: true });
  await b.say(job, { took: true }, { text: 'Seen.', new: true }, { done: true });
  await until(async () => (await b.chat(b.two)).includes('Seen.'));
  await b.write('Again', b.two);
  assert.equal((await b.next(1)).request.fresh, true);
});

test('the words it starts with fit what a computer takes', () => {
  assert.ok(SYSTEM.length <= 8000, String(SYSTEM.length));
});

test('a change is tested together with a connected card, which counts as reading it, and no key comes along', async (t) => {
  const b = await chained(t, { outlets: words });
  await ready(b);
  await b.write('Does the next card react?', b.two);
  const job = await b.next(0),
    KEY = `sk-ant-api03-${'a1B2'.repeat(12)}`;
  await b.use(job, 'card_read');
  assert.match((await b.use(job, 'card_test', { with: [b.alone.card] })).problem, /isn’t connected/);
  const look = () => b.api('/desk/api/changes?tests=sealed&joins'),
    tell = (body) => b.api('/desk/api/tryouts', 'POST', body);
  await look();
  const running = b.use(job, 'card_test', { with: [b.one], steps: [{ in: 'x', value: 0.5 }] }),
    { test: due } = await until(async () => {
      const r = await look();
      return r.test && r;
    });
  const { spec } = await tell({ id: due.id, what: 'take' });
  assert.deepEqual([spec.card, spec.others.map((o) => o.card), spec.cords.length], [b.two, [b.one], 1]);
  await tell({
    id: due.id,
    what: 'done',
    result: { steps: [{ step: 'start', problems: [`no: ${KEY}`] }], others: [{ card: b.one, text: `on it ${KEY}` }] },
  });
  const got = await running;
  assert.equal(got.state, 'tested', JSON.stringify(got));
  assert.match(got.card.others[0].text, /on it/);
  assert.ok(!JSON.stringify(got).includes(KEY));
});
