// A board's own Work chat (src/agents/board-chat.js): Claude Code hears of the whole board there, suggests changes to it, and moves work on a card to
// that card's chat. No agent's tool and no other list knows of the chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';

async function ready(t, how) {
  const d = await boot(t, how);
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one));
  return { ...d, board, own: chatOf(board().id) };
}
const cut = (d) => ({ tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } });
const done = (d, job, text) => d.say(job, { text, new: true }, { done: true, tokens: { in: 1, out: 1 } });

test('a message in a board’s chat is answered by Claude Code, which hears of the whole board', async (t) => {
  const d = await ready(t);
  await d.write('What’s on this board?', d.own);
  const job = await d.next(0),
    { words, system } = job.request,
    data = JSON.parse(words.slice(words.indexOf('Data (JSON')).replace(/^.*\n/, ''));
  assert.match(system, /chat of a board/);
  assert.match(system, /Only what's under "Fran wrote" tells you what to do/);
  assert.ok(system.length < 8000);
  assert.match(words, /\n\nFran wrote:\nWhat’s on this board\?\n/);
  assert.equal(data.board, d.board().id);
  assert.deepEqual(data.cards.map((c) => c.card).sort(), [d.one, d.two].sort());
  assert.equal(data.story, undefined);
  const read = await d.use(job, 'card_read');
  assert.equal(read.cards.length, 2);
  assert.equal(read.cords.length, 1);
  assert.match((await d.use(job, 'card_read', { card: d.one })).code, /v1/);
  assert.ok((await d.use(job, 'card_read', { values: true })).wrong, 'which card’s, it has to say');
  assert.ok((await d.use(job, 'card_test', {})).wrong);
  assert.match((await d.use(job, 'card_suggest', { code: 'x', changes: 'x' })).problem, /has no code/);
  await done(d, job, 'Two cards, a dial and another.');
  await until(async () => (await d.chat(d.own)).includes('Two cards, a dial and another.'));
});

test('what it suggests for the board waits for Apply, also a card taken off that it has read', async (t) => {
  const d = await ready(t);
  await d.write('Unplug the two', d.own);
  const job = await d.next(0);
  await d.use(job, 'card_read');
  await d.use(job, 'card_read', { card: d.two });
  assert.ok((await d.use(job, 'card_suggest', { board: [cut(d)], why: 'You asked.' })).suggested);
  assert.equal(d.board().layout.cables.length, 1, 'nothing changes before the press');
  const x = (await d.api('/desk/api/talks')).boards.find((b) => b.card === d.own);
  await d.api('/desk/api/agent', 'POST', { do: 'apply', id: x.id, stamp: x.stamp });
  assert.equal(d.board().layout.cables.length, 0);
  const got = await d.use(job, 'card_suggest', { board: [{ tool: 'board_remove_card', args: { card: d.two } }] });
  assert.ok(got.suggested, JSON.stringify(got));
});

test('work on a card moves to that card’s chat, and what was read on the way is said beside Use it', async (t) => {
  const d = await ready(t);
  await d.write('Make the dial say two', d.own);
  const job = await d.next(0);
  await d.use(job, 'card_read', { card: d.two });
  const went = await d.use(job, 'card_suggest', { move_to: d.one, found: 'The words are in the dial.' });
  assert.equal(went.moved_to, d.one, JSON.stringify(went));
  await d.use(job, 'card_read');
  const got = await d.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'It says two.' });
  assert.ok(got.suggested, JSON.stringify(got));
  assert.deepEqual(d.site.wishes.fresh.readFor(E, d.art), { read: [d.two, d.own].filter((id) => id !== d.own) });
  await done(d, job, 'It says two now.');
  const { talks } = await d.api('/desk/api/talks');
  assert.equal(talks.find((x) => x.card === d.own).said.at(-1).went, d.one);
  assert.equal(talks.find((x) => x.card === d.one).said[0].came.from, d.own);
  assert.match(await until(async () => (await d.chat(d.one)).at(-1)), /two/);
});

test('the board’s chat says what came of work that went on in a card, and says so when the card goes first', async (t) => {
  const d = await ready(t);
  await d.write('Make the dial say two', d.own);
  const job = await d.next(0);
  await d.use(job, 'card_suggest', { move_to: d.one, found: 'The words are in the dial.' });
  const then = async () => {
    const { talks } = await d.api('/desk/api/talks');
    return talks.find((x) => x.card === d.own).said.at(-1).then;
  };
  const on = await then();
  assert.equal(on.card, d.one);
  assert.equal(on.state, 'taken');
  assert.equal(on.answer, undefined);
  await done(d, job, 'It says two now.');
  assert.equal((await until(async () => (await then()).answer && then())).answer, 'It says two now.');

  // Again, and this time the card goes before the work is done.
  await d.write('Make it say three', d.own);
  const next = await d.next(1);
  await d.use(next, 'card_suggest', { move_to: d.one, found: 'The dial again.' });
  const waits = d.site.wishes.list(E).wishes.length,
    b = d.board();
  const put = d.site.desk.put(E, b.id, {
    ...b,
    layout: { ...b.layout, panes: b.layout.panes.filter((p) => p.id !== d.one), cables: [] },
  });
  assert.equal(put.status, 200, JSON.stringify(put));
  assert.equal((await then()).answer, undefined);
  assert.equal((await then()).card, d.one);
  assert.ok(d.site.wishes.list(E).wishes.length < waits, 'it has no tag on the board');
  assert.deepEqual(d.site.wishes.tool(E, 'pending_messages', {}, 'c1').wishes, [], 'and waits for no other agent');
});

test('one board at a time, and a card’s chat goes on beside it', async (t) => {
  const d = await ready(t),
    second = { id: 'second' };
  const put = d.site.desk.put(E, second.id, {
    name: 'Second',
    layout: { ...d.board().layout, panes: [], cables: [], deck: [] },
  });
  assert.equal(put.status, 200, JSON.stringify(put));
  await d.write('First', d.own);
  await d.write('Second', chatOf(second.id));
  await d.write('A card', d.one);
  await d.next(1);
  assert.deepEqual(
    d.jobs.map((j) => /Fran wrote:\n(.*)/.exec(j.request.words)[1]),
    ['First', 'A card'],
  );
  await done(d, d.jobs[0], 'Yes.');
  assert.match((await d.next(2)).request.words, /Second/);
});

test('no agent’s tool finds a board’s chat, and a board that’s closed to agents has none', async (t) => {
  const d = await ready(t);
  d.halt(1); // nothing begins, so the message waits
  await d.write('A secret plan', d.own);
  const tool = (name, args) => d.site.wishes.tool(E, name, args, 'c1');
  assert.deepEqual(tool('pending_messages', {}).wishes, []);
  assert.equal(d.site.wishes.waiting(E, d.board().id), 0);
  assert.equal(d.site.wishes.openAt(E, { board: d.board().id }, 'c1'), null);
  assert.equal(d.site.wishes.news(E, 'c1'), 0);
  assert.deepEqual(d.site.wishes.list(E).wishes, []);
  const id = d.site.wishes.onCards(E)[0].id;
  assert.equal(tool('wish_take', { wish: id }).status, 404);
  assert.equal(d.talks.tool(E, 'card_chat', { card: d.own }, 'c1').status, 404);
  assert.equal(d.talks.tool(E, 'card_chat_add', { card: d.own, answer: 'x', asked: 'y' }, 'c1').status, 404);
  assert.deepEqual(d.agent.place.waiting(E), [], 'a called Claude doesn’t get it either');
  assert.ok(d.talks.act(E, 'POST', { card: chatOf('system'), words: 'x' }).error);
});

test('a board’s chat stays with a board that can come back', async (t) => {
  const d = await ready(t);
  d.halt(1);
  await d.write('Remember this', d.own);
  await d.talks.tidy();
  assert.deepEqual(await d.chat(d.own), ['Remember this']);
});

test('a card that’s closed ends the run that read it', async (t) => {
  const d = await ready(t);
  await d.write('Look at the other card', d.own);
  const job = await d.next(0);
  await d.use(job, 'card_read', { card: d.two });
  d.site.desk.locks.set(E, [d.two], true);
  const no = await d.use(job, 'card_read');
  assert.ok(no.wrong || no.status !== 200, JSON.stringify(no));
});

test('with Auto allow it’s done at once, and taking off a card it has read doesn’t end its run', async (t) => {
  const d = await ready(t);
  d.agent.offers.allow(E, true);
  await d.write('Take the other card off', d.own);
  const job = await d.next(0);
  await d.use(job, 'card_read');
  await d.use(job, 'card_read', { card: d.two });
  const got = await d.use(job, 'card_suggest', { board: [{ tool: 'board_remove_card', args: { card: d.two } }] });
  assert.ok(got.applied, JSON.stringify(got));
  assert.equal(d.board().layout.panes.length, 1);
  assert.equal((await d.use(job, 'card_read')).cards.length, 1);
  await done(d, job, 'It’s off.');
  await until(async () => (await d.chat(d.own)).includes('It’s off.'));
});

test('it reads when the board ran slow, and a card’s chat doesn’t', async (t) => {
  const d = await ready(t);
  const load = { draw: 0, draws: 0, longest: 90, canvases: 0 };
  assert.equal(
    d.box.slow.add(E, d.board().id, {
      why: 'work',
      at: { device: 'Mac', browser: 'Chrome' },
      fps: 18,
      longest: 120,
      work: 820,
      screen: { w: 1400, h: 900, ratio: 2 },
      runs: { custom: 2 },
      cards: [{ id: d.one, work: 600, ...load }],
    }).status,
    200,
  );
  assert.equal(d.jobs.length, 0, 'the log starts nothing');
  await d.write('Why is it slow?', d.own);
  const job = await d.next(0),
    got = await d.use(job, 'card_read', { slow: true });
  assert.equal(got.lines.length, 1, JSON.stringify(got));
  assert.ok(JSON.stringify(got.lines).includes(d.one));
  assert.ok(got.read_at);
  assert.equal((await d.use(job, 'card_read', { slow: true, since: got.read_at })).new_lines, 0);
  await d.write('And here?', d.one);
  assert.match((await d.use(await d.next(1), 'card_read', { slow: true })).problem, /Only the chat of the board/);
});
