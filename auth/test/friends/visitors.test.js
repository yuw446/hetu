// What a friend wrote in a note, once it's there (src/friends/visitors.js): nothing starts to work with it before its owner presses that very card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeVisitors } from '../../src/friends/visitors.js';

const E = 'fran@example.com',
  FRIEND = 'mira@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more }),
  cord = (from, to, out = 'text', into = 'text') => ({ from, out, to, in: into });
const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');

/** note → a → b, and a Trigger that starts a. */
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clock = { at: Date.UTC(2026, 11, 28, 12) },
    now = () => clock.at++,
    sent = [];
  let told = 0;
  desk.list(E);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: desk.list(E)[0].version,
    layout: {
      panes: [
        pane('n', 'note', { piece: 'note1', title: 'Alicia' }),
        pane('t', 'trigger'),
        pane('a', 'ai', { title: 'one' }),
        pane('b', 'ai', { title: 'two' }),
        pane('far', 'ai', { title: 'three' }),
      ],
      cables: [cord('n', 'a'), cord('t', 'a', 'trigger', 'run'), cord('a', 'b')],
    },
  });
  const visitors = makeVisitors({ db, desk, now, told: () => told++ }),
    ai = makeAi({
      db,
      desk,
      now,
      keyFor: () => 'k',
      pause: async () => {},
      readNote: async () => ({ title: 'Alicia', body: 'hello' }),
      friendsWords: visitors.stop,
      fetchImpl: async (url, o) => {
        sent.push(JSON.parse(o.body).messages[0].content);
        return new Response(sse('done'));
      },
    });
  for (const id of ['a', 'b', 'far']) ai.save(E, id, { ask: `do ${id}` });
  const settle = async () => {
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  const card = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  return { db, desk, visitors, ai, sent, settle, card, told: () => told };
}

test('a friend’s words start nothing: the card waits until it’s pressed itself, and so does the next', async () => {
  const b = boot();
  assert.equal(b.ai.run(E, 'desk', 't').status, 200);
  await b.settle();
  assert.equal(b.sent.length, 2); // as always, before anyone wrote
  b.visitors.wrote(E, 'note1', FRIEND, 1, 2);
  b.ai.run(E, 'desk', 't'); // their own press, but on another card
  await b.settle();
  assert.equal(b.sent.length, 2);
  assert.match(b.card('a').problem, /A friend wrote in “Alicia”/);
  assert.ok(!b.card('a').problem.includes('mira'));
  assert.deepEqual(b.visitors.state(E).stopped, { a: 'n' });
  b.ai.run(E, 'desk', 'a', 'agent');
  await b.settle();
  assert.equal(b.sent.length, 2); // nobody else's press counts
  b.ai.run(E, 'desk', 'a');
  await b.settle();
  assert.equal(b.sent.length, 3); // a ran, and b waits for a press of its own
  assert.deepEqual(b.visitors.state(E).stopped, { b: 'n' });
  b.ai.run(E, 'desk', 't');
  await b.settle();
  assert.equal(b.sent.length, 4); // answered for a, until they write again
  b.visitors.wrote(E, 'note1', FRIEND, 2, 3);
  b.ai.run(E, 'desk', 't');
  await b.settle();
  assert.equal(b.sent.length, 4);
});

test('a card their words don’t reach isn’t stopped, and going back lets go of the rest', () => {
  const { visitors: v } = boot();
  v.wrote(E, 'note1', FRIEND, 4, 5);
  v.wrote(E, 'note1', FRIEND, 5, 6);
  assert.equal(v.stop(E, 'far'), '');
  assert.ok(v.stop(E, 'b'));
  assert.deepEqual(v.onNote(E, 'note1').who, [FRIEND]);
  assert.deepEqual([v.onNote(E, 'note1').first, v.onNote(E, 'note1').last], [4, 6]);
  v.saw(E, 'note1', 4);
  assert.equal(v.state(E), null);
  assert.equal(v.stop(E, 'b'), '');
  // Going back from the second time only: the first is still there, and still waits.
  v.wrote(E, 'note1', FRIEND, 7, 8);
  v.saw(E, 'note1');
  v.wrote(E, 'note1', FRIEND, 9, 10);
  v.saw(E, 'note1', 9);
  assert.ok(v.stop(E, 'b'));
  assert.ok(v.marked(E, 'note1')); // it still counts as text from outside
});

test('reading the line doesn’t answer for the cards; each owner has their own', () => {
  const { visitors: v } = boot();
  v.wrote(E, 'note1', FRIEND, 1, 2);
  v.saw(E, 'note1');
  assert.ok(v.stop(E, 'a'));
  assert.equal(v.marked('other@example.com', 'note1'), false);
  assert.notEqual(v.idOf(E, FRIEND), v.idOf('other@example.com', FRIEND));
  assert.match(v.idOf(E, FRIEND), /^[0-9a-f]{12}$/);
  assert.equal(v.nameOf('other@example.com', v.idOf(E, FRIEND)), 'A visitor');
});
