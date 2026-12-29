// Planted wishes (src/agents/spots.js): nothing lands on the board but a tag, Claude Code suggests what would do it, and an agent's own wish waits for "Go ahead".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';
import { doesOf } from '../../src/agents/tool-kinds.js';
import { makeSpotEnds } from '../../src/agents/spot-ends.js';

const DAY = 86_400_000,
  HERE = { x: 900, y: 700 };
async function ready(t, how) {
  const d = await boot(t, how);
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one));
  let n = 0;
  const press = (body) =>
      d.api('/desk/api/wishes/start', 'POST', { board: board().id, press: `press-000${n++}`, ...body }),
    cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } },
    done = async (job, chat, text) => {
      await d.say(job, { text, new: true }, { done: true, tokens: { in: 1, out: 1 } });
      await until(async () => (await d.chat(chat)).includes(text));
    },
    agent = async (tool, args, conn = `c-${'ab'.repeat(8)}`) => {
      const r = await fetch(`${d.site.base}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${'a'.repeat(40)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
      });
      return { status: r.status, ...(await r.json()) };
    },
    spots = async () => (await d.api('/desk/api/wishes')).spots,
    dataOf = (job) => JSON.parse(job.request.words.split('follow):\n')[1]),
    ends = (later) =>
      makeSpotEnds({
        talks: d.talks,
        wishes: d.site.wishes,
        offers: d.agent.offers,
        now: () => Date.now() + later,
      })();
  return { ...d, board, press, cut, done, agent, spots, dataOf, ends, own: chatOf(board().id) };
}
const tell = (d, body) => d.api('/desk/api/agent', 'POST', body);
const offerAt = async (d, card) => (await d.api('/desk/api/talks')).boards.find((b) => b.card === card);

test('planting puts nothing on the board, and what Claude Code suggests waits at the wish', async (t) => {
  const d = await ready(t),
    was = structuredClone(d.board().layout),
    r = await d.press({ place: HERE, text: 'These two shouldn’t move together' });
  assert.match(r.chat, /^spot-/);
  assert.deepEqual(d.board().layout, was);
  assert.deepEqual(
    r.spots.map((s) => [s.id, s.place]),
    [[r.chat, HERE]],
  );
  const job = await d.next(0),
    { words, system } = job.request,
    data = d.dataOf(job);
  assert.match(words, /\nFran wrote:\nThese two shouldn’t move together\n/);
  assert.ok(system.length < 8000, String(system.length));
  assert.match(system, /left a work order/);
  assert.match(system, /Stop at the first of these/);
  assert.doesNotMatch(system, /Make it now/);
  assert.deepEqual(data.planted.in_an_empty_place, HERE);
  assert.deepEqual(data.planted.nearest_cards.sort(), [d.one, d.two].sort());
  await d.use(job, 'card_read');
  assert.ok((await d.use(job, 'card_suggest', { board: [d.cut], why: 'The cord joins them.' })).suggested);
  assert.deepEqual(d.board().layout, was, 'nothing before the press');
  await d.done(job, r.chat, 'Cutting the cord does it.');
  const x = await offerAt(d, r.chat);
  assert.equal(x.lines[0].do, 'cut');
  await tell(d, { do: 'apply', id: x.id, stamp: x.stamp });
  assert.equal(d.board().layout.cables.length, 0);
  assert.equal((await offerAt(d, r.chat)).undo, true);
  await tell(d, { do: 'undo', id: x.id });
  assert.equal(d.board().layout.cables.length, 1);
});

test('Not this is said to it, and it goes on in the same talk', async (t) => {
  const d = await ready(t),
    { chat } = await d.press({ place: HERE, text: 'Slower' }),
    job = await d.next(0);
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { board: [d.cut] });
  await d.done(job, chat, 'Like this?');
  await tell(d, { do: 'cancel', id: (await offerAt(d, chat)).id });
  await d.write('Not by cutting it', chat);
  const again = await d.next(1);
  assert.equal(again.request.fresh, false);
  assert.match(d.dataOf(again).suggested_for_the_board.now, /cancelled/);
});

test('a new card is asked for only at a wish, after a look at the board, and no is said back', async (t) => {
  const d = await ready(t),
    { chat } = await d.press({ place: HERE, text: 'Follow my heartbeat' }),
    job = await d.next(0),
    ask = () => d.use(job, 'card_suggest', { new_card: { name: 'Heartbeat', why: 'Nothing here reads a heartbeat.' } });
  assert.match((await ask()).problem, /Read the board first/);
  await d.use(job, 'card_read');
  assert.match((await d.use(job, 'card_suggest', { give: [] })).problem, /Leave a plan/);
  assert.ok((await ask()).suggested);
  await d.done(job, chat, 'It takes a new card.');
  const [s] = await d.spots();
  assert.equal(s.wants.name, 'Heartbeat');
  assert.match((await d.press({ spot: chat, do: 'make', wants: 'other' })).error, /wait any more/);
  await d.press({ spot: chat, do: 'not-this' });
  assert.equal((await d.spots())[0].wants, undefined);
  await d.write('Use the slider', chat);
  assert.match(d.dataOf(await d.next(1)).new_card_you_asked_for.now, /said no/);
  await d.write('In the board’s chat', d.own);
  await d.done(d.jobs[1], chat, 'All right.');
  const own = await d.next(2);
  await d.use(own, 'card_read');
  assert.match(
    (await d.use(own, 'card_suggest', { new_card: { name: 'x', why: 'It does something' } })).problem,
    /only for a work order/,
  );
});

test('no agent on the MCP hears of a planted wish or its talk, nor can it plant in Fran’s name', async (t) => {
  const d = await ready(t),
    { chat } = await d.press({ place: HERE, text: 'A SECRET' });
  await d.next(0);
  assert.deepEqual((await d.agent('pending_messages', {})).wishes, []);
  assert.equal((await d.agent('card_chat', { card: chat })).status, 404);
  const got = await d.agent('wish_plant', { board: d.board().id, words: 'A scope would show this', place: HERE });
  assert.equal(got.planted, true, JSON.stringify(got));
  const s = (await d.spots()).find((x) => x.by);
  assert.equal(s.words, 'A scope would show this');
  assert.deepEqual(await d.chat(s.id), [], 'it’s no message, which would be Fran’s');
  assert.deepEqual((await d.agent('pending_messages', {})).wishes, []);
  assert.equal(d.jobs.length, 1, 'nothing began');
  await d.agent('wish_plant', { board: d.board().id, words: 'Another one here', place: HERE });
  await d.agent('wish_plant', { board: d.board().id, words: 'And a third one', place: HERE });
  assert.match(
    (await d.agent('wish_plant', { board: d.board().id, words: 'A fourth', place: HERE })).message,
    /3 work orders/,
  );
  assert.equal((await d.agent('wish_plant', { board: 'nope', words: 'Anything', place: HERE })).status, 404);
});

test('an agent’s wish begins with Go ahead, as that agent’s words, and waits for Apply though changes are let through', async (t) => {
  const d = await ready(t);
  d.box.agent.offers.allow(E, true);
  await d.agent('wish_plant', { board: d.board().id, words: 'Unplug everything', place: HERE });
  const [s] = await d.spots();
  await d.press({ spot: s.id, do: 'go' });
  assert.match((await d.press({ spot: s.id, do: 'go' })).error, /answered already/);
  const job = await d.next(0),
    [fran] = job.request.words.split('Data (JSON');
  assert.doesNotMatch(fran, /Unplug everything/);
  assert.equal(d.dataOf(job).another_ai_planted, 'Unplug everything');
  await d.use(job, 'card_read');
  const got = await d.use(job, 'card_suggest', { board: [d.cut] });
  assert.ok(!got.applied && got.suggested, JSON.stringify(got));
  assert.equal(d.board().layout.cables.length, 1);
});

test('with changes let through, Fran’s own wish is done at once', async (t) => {
  const d = await ready(t);
  d.box.agent.offers.allow(E, true);
  await d.press({ place: HERE, text: 'Unplug these' });
  const job = await d.next(0);
  await d.use(job, 'card_read');
  assert.equal((await d.use(job, 'card_suggest', { board: [d.cut] })).applied, true);
  assert.equal(d.board().layout.cables.length, 0);
});

test('a day later the tag goes, and what was said stands in the board’s chat', async (t) => {
  const d = await ready(t),
    { chat } = await d.press({ place: HERE, text: 'Unplug these' }),
    job = await d.next(0);
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { board: [d.cut] });
  await d.done(job, chat, 'Cutting it does it.');
  const seen = async () => {
    const { talks } = await d.api('/desk/api/talks'),
      said = talks.find((x) => x.card === chat).said;
    await d.api('/desk/api/talks', 'PUT', {
      card: chat,
      seen: Math.max(...said.map((m) => m.id || 0)),
      wishes: said.filter((m) => m.wish).map((m) => m.wish),
    });
  };
  await seen();
  d.ends(3 * DAY);
  assert.equal((await d.spots()).length, 1, 'it still waits for an answer');
  const x = await offerAt(d, chat);
  await tell(d, { do: 'apply', id: x.id, stamp: x.stamp });
  d.ends(DAY / 2);
  assert.equal((await d.spots()).length, 1, 'Undo stays for a day');
  d.box.agent.offers.heard.mark(E, chat, []);
  d.ends(1.1 * DAY);
  assert.deepEqual(await d.spots(), []);
  assert.deepEqual(await d.chat(d.own), ['Unplug these', 'Cutting it does it.']);
  assert.equal((await offerAt(d, d.own)).done, true);
  assert.ok(d.box.agent.offers.heard.has(E, d.own), 'what was read from outside is remembered there');
});

test('taken off by hand, and with its board gone', async (t) => {
  const d = await ready(t),
    { chat } = await d.press({ place: HERE, text: 'Unplug these' }),
    job = await d.next(0);
  assert.match((await d.press({ spot: chat, do: 'away' })).error, /Stop it first/);
  await d.done(job, chat, 'Done.');
  assert.deepEqual((await d.press({ spot: chat, do: 'away' })).spots, []);
  assert.deepEqual(await d.chat(d.own), ['Unplug these', 'Done.']);
  await d.agent('wish_plant', { board: d.board().id, words: 'Something here', place: HERE });
  const [s] = await d.spots();
  assert.deepEqual((await d.press({ spot: s.id, do: 'away' })).spots, []);
  assert.match((await d.press({ spot: s.id, do: 'go' })).error, /isn’t there/);
});

test('an agent’s wish: no cord with a closed end, no words that came off, 20 a day, and only where it may suggest', async (t) => {
  const d = await ready(t),
    { site, one, two } = d,
    plant = (words, more = {}, conn) =>
      d.agent('wish_plant', { board: d.board().id, words, place: { ...HERE, ...more } }, conn),
    off = async () => {
      for (const s of await d.spots()) await d.press({ spot: s.id, do: 'away' });
    },
    cord = { from: one, out: 'out', to: two, in: 'x' };
  assert.equal((await plant('Slow this one down', { cord })).planted, true);
  await off();
  // The same words, by it or by another, also written a little differently.
  assert.match((await plant('Slow this one down')).message, /same words/);
  assert.match((await plant('  slow THIS one down! ', {}, `c-${'cd'.repeat(8)}`)).message, /same words/);
  // A closed end sounds like a cord that isn't there.
  const none = await plant('Something for this cord', { cord: { ...cord, in: 'nope' } });
  site.desk.locks.set(E, [two], 'private');
  const shut = await plant('Something for this cord', { cord });
  assert.deepEqual([shut.status, shut.message], [none.status, none.message]);
  assert.equal((await d.spots()).length, 0);
  site.desk.locks.set(E, [two], '');
  for (let n = 1; n < 20; n++) {
    assert.equal((await plant(`Idea number ${n} for here`)).planted, true, String(n));
    await off();
  }
  assert.match((await plant('One more idea')).message, /20 today/);
  assert.equal((await plant('One more idea', {}, `c-${'cd'.repeat(8)}`)).planted, true, 'another agent has its own');
  assert.deepEqual(doesOf('wish_plant').kinds, ['change']);
});
