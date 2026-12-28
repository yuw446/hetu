// Work that a board's Claude Code hands to several cards (src/agents/shares.js): nothing begins before Start, each card gets one run for its part, and the board's chat hears what came of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';

const HOUR = 3_600_000;
async function ready(t, how) {
  const d = await boot(t, how);
  await d.join();
  await d.offers();
  const own = chatOf(d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one)).id),
    list = async () => (await d.api('/desk/api/talks')).shares.find((x) => x.card === own),
    press = (what, x) => d.api('/desk/api/agent', 'POST', { do: what, id: x.id, stamp: x.stamp }),
    give = [
      { card: d.one, part: 'Give out the hour.' },
      { card: d.two, part: 'Show the hour.' },
    ],
    end = (job, text) => d.say(job, { text, new: true }, { done: true, tokens: { in: 1, out: 1 } });
  /** Fran asks in the board's chat, and the agent hands it out. */
  async function handed(more = give, n = d.jobs.length) {
    const wish = await d.write('Let the dial show the hour in the other card', own),
      job = await d.next(n);
    await d.use(job, 'card_read');
    const got = await d.use(job, 'card_suggest', { give: more, why: 'Both need new code.' });
    return { job, got, wish };
  }
  return { ...d, own, list, press, give, end, handed };
}
const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));

test('each part has a note for Fran beside it, which goes along to the card’s chat, but not to its run', async (t) => {
  const d = await ready(t),
    { got, job } = await d.handed([
      { ...d.give[0], note: ' The hour goes\nout. ', part: 'Give out the hour.\nAs a number.' },
      d.give[1],
    ]);
  assert.ok(got.suggested, JSON.stringify(got));
  await d.end(job, 'Two cards would get a part.');
  const [one, two] = (await d.list()).parts;
  assert.deepEqual([one.note, one.part], ['The hour goes out.', 'Give out the hour.\nAs a number.']);
  assert.equal('note' in two, false);
  await until(async () => (await d.chat(d.own)).includes('Two cards would get a part.'));
  assert.deepEqual(await d.press('start', await d.list()), {});
  const a = await d.next(1);
  assert.equal(dataOf(a).your_part, one.part);
  assert.doesNotMatch(a.request.words, /The hour goes out/);
  const { talks } = await d.api('/desk/api/talks');
  assert.equal(talks.find((x) => x.card === d.one).said.find((m) => m.came).came.note, 'The hour goes out.');
});

test('nothing begins before Start, then each card has its run, and the board’s chat hears of all of them', async (t) => {
  const d = await ready(t),
    { job, got } = await d.handed();
  assert.ok(got.suggested, JSON.stringify(got));
  await d.end(job, 'Two cards would get a part.');
  await until(async () => (await d.chat(d.own)).includes('Two cards would get a part.'));
  let x = await d.list();
  assert.equal(x.state, 'waits');
  assert.equal(x.runs, 3);
  assert.equal(x.today, 1);
  assert.deepEqual(
    x.parts.map((p) => [p.card, p.part, p.state]),
    d.give.map((p) => [p.card, p.part, 'waits']),
  );
  assert.equal(d.jobs.length, 1);
  assert.deepEqual(await d.press('start', x), {});
  const [a, b] = [await d.next(1), await d.next(2)];
  for (const [j, p] of [
    [a, d.give[0]],
    [b, d.give[1]],
  ]) {
    assert.match(j.request.system, /shared the work out/);
    assert.match(j.request.words, /Fran wrote:\nLet the dial show the hour in the other card\n/);
    assert.equal(dataOf(j).your_part, p.part);
    assert.equal(dataOf(j).card, p.card);
  }
  // Its card is all that such a run has.
  assert.match((await d.use(a, 'card_suggest', { move_to: d.two, found: 'There.' })).problem, /can’t move/);
  await d.use(a, 'card_read', { board: true });
  assert.ok((await d.use(a, 'card_suggest', { give: d.give, why: 'x' })).wrong);
  assert.ok(
    (await d.use(a, 'card_suggest', { board: [{ tool: 'board_remove_card', args: { card: d.two } }], why: 'x' })).wrong,
  );
  await d.use(a, 'card_read');
  const change = await d.use(a, 'card_suggest', {
    edits: [{ old: 'one', new: 'hour' }],
    changes: 'It gives the hour.',
  });
  assert.ok(change.suggested, JSON.stringify(change));
  assert.match(d.site.made.get(E, d.art).code, /one/, 'it waits for Use it');
  await d.end(a, 'It gives out the hour now.');
  await until(async () => (await d.list()).parts[0].state === 'done');
  assert.equal(d.jobs.length, 3, 'the other one is still at it');
  await d.end(b, 'It shows the hour.');
  const last = await d.next(3);
  assert.match(last.request.system, /The work that you handed out/);
  assert.deepEqual(
    dataOf(last).what_came_of_it.map((p) => [p.card, p.how, p.an_ai_wrote]),
    [
      [d.one, 'done', 'It gives out the hour now.'],
      [d.two, 'done', 'It shows the hour.'],
    ],
  );
  await d.end(last, 'Use the dial first, then the other.');
  await until(async () => (await d.list()).state === 'done');
  assert.equal((await d.chat(d.own)).at(-1), 'Use the dial first, then the other.');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(d.jobs.length, 4);
  x = await d.list();
  assert.ok((await d.press('start', x)).error, 'it starts once');
});

test('a list that isn’t as it was read doesn’t start, and one with a closed card can’t', async (t) => {
  const d = await ready(t);
  const { job } = await d.handed();
  await d.end(job, 'Here.');
  const x = await d.list();
  assert.ok((await d.press('start', { id: x.id, stamp: 'other' })).error);
  d.site.made.tool(E, 'artifact_update', { artifact: d.art, code: '<p>new</p>', from_version: 1 });
  assert.match((await d.press('start', x)).error, /changed since/);
  const y = await d.list();
  assert.ok(y.stamp && y.stamp !== x.stamp);
  d.site.desk.locks.set(E, [d.two], true);
  assert.equal((await d.list()).stamp, '');
  assert.ok((await d.press('start', y)).error);
  assert.equal(d.jobs.length, 1);
});

test('what can’t be handed out: one card, a copy, too much, a closed card, or from a card’s own chat', async (t) => {
  const d = await ready(t);
  const no = async (give) =>
    assert.ok(!(await d.use(job, 'card_suggest', { give, why: 'x' })).suggested, JSON.stringify(give));
  await d.write('Hand it out', d.own);
  const job = await d.next(0);
  assert.match((await d.use(job, 'card_suggest', { give: d.give, why: 'x' })).problem, /Read the board first/);
  await d.use(job, 'card_read');
  await no([d.give[0]]);
  await no([d.give[0], d.give[0]]);
  await no([d.give[0], { card: d.two, part: ' ' }]);
  await no([d.give[0], { card: d.two, part: 'x'.repeat(1501) }]);
  await no([d.give[0], { card: 'nowhere', part: 'x' }]);
  assert.ok((await d.use(job, 'card_suggest', { give: d.give, move_to: d.one, why: 'x' })).wrong);
  d.site.desk.locks.set(E, [d.two], true);
  await no(d.give);
  d.site.desk.locks.set(E, [d.two], false);
  await d.write('And you?', d.one);
  const other = await d.next(1);
  assert.ok((await d.use(other, 'card_suggest', { give: d.give, why: 'x' })).wrong);
  assert.equal(await d.list(), undefined);
});

test('Stop on the list ends all of it, and so does a card that’s closed, or stopping everything', async (t) => {
  for (const how of ['stop', 'close', 'all']) {
    const d = await ready(t, { limits: { atOnce: 1 } }),
      { job } = await d.handed();
    await d.end(job, 'Here.');
    await until(async () => (await d.chat(d.own)).includes('Here.'));
    await until(() => !d.agent.goesOn({ id: d.computer }, job.job));
    await d.press('start', await d.list());
    const first = await d.next(1);
    assert.equal((await d.list()).parts[1].state, 'waits', 'one after the other');
    if (how === 'stop') await d.press('drop', await d.list());
    if (how === 'close') {
      d.site.desk.locks.set(E, [d.two], true);
      d.agent.tick();
    }
    if (how === 'all') {
      d.halt(1);
      d.agent.stopAll(E);
    }
    await until(() => !d.agent.goesOn({ id: d.computer }, first.job));
    await new Promise((r) => setTimeout(r, 60));
    d.agent.tick();
    const x = await d.list();
    assert.equal(x.state, 'stopped', how);
    assert.deepEqual(
      x.parts.map((p) => p.state),
      ['stopped', 'stopped'],
      how,
    );
    assert.equal(d.jobs.length, 2, how);
    assert.deepEqual(await d.chat(d.two), [], 'nothing waits in the other chat');
    assert.deepEqual(d.agent.place.waiting(E), []);
  }
});

test('text from outside goes along there and back, so that Auto allow waits', async (t) => {
  const d = await ready(t);
  d.agent.offers.allow(E, true);
  const { job } = await d.handed();
  await d.end(job, 'Here.');
  await until(async () => (await d.chat(d.own)).includes('Here.'));
  await d.press('start', await d.list());
  const [a, b] = [await d.next(1), await d.next(2)];
  d.agent.offers.heard.read({ email: E, card: d.one, wish: 'x', begins: false }, [], true); // a site's text reached that card's chat
  d.box.uses.outsideOf = () => new Set([d.one]);
  await d.use(a, 'card_read');
  await d.end(a, 'Done.');
  await d.end(b, 'Done too.');
  const last = await d.next(3);
  assert.ok((await d.use(last, 'card_read')).steps, 'it hears how each step goes, since it may suggest some');
  const got = await d.use(last, 'card_suggest', {
    board: [{ tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } }],
    why: 'x',
  });
  assert.ok(got.suggested && !got.applied, JSON.stringify(got));
});

test('three starts for one message at most, and none for one from the day before', async (t) => {
  const d = await ready(t),
    { job } = await d.handed();
  await d.end(job, 'Here.');
  for (let n = 1; n <= 3; n++) {
    await until(async () => (await d.list()).state === 'waits');
    await until(() => !d.agent.goesOn({ id: d.computer }, d.jobs.at(-1).job));
    const from = d.jobs.length;
    assert.deepEqual(await d.press('start', await d.list()), {});
    await d.end(await d.next(from), 'Done.');
    await d.end(await d.next(from + 1), 'Done.');
    const last = await d.next(from + 2);
    await d.use(last, 'card_read');
    const again = await d.use(last, 'card_suggest', { give: d.give, why: 'More.' });
    assert.equal(!!again.suggested, n < 3, JSON.stringify(again));
    await d.end(last, `Round ${n}.`);
    await until(async () => (await d.chat(d.own)).includes(`Round ${n}.`));
  }
  const second = await d.handed();
  assert.ok(second.got.suggested);
  await d.end(second.job, 'Again.');
  d.clock.add = 25 * HOUR;
  assert.equal(await d.list(), undefined);
});
