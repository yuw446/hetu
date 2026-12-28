// Prompts on their way to the server, with answers that come late (desk/agents/ask-saves.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAskSaves } from '../../desk/agents/ask-saves.js';

function world() {
  const cards = new Map([['p-1', { card: 'p-1', ask: 'old', answer: 'An answer', state: 'idle' }]]),
    puts = [];
  let turn = 1;
  const saves = makeAskSaves({
    put: (id, ask) => new Promise((done) => puts.push({ ask, done })),
    cards,
    asked: () => turn,
  });
  return {
    ...saves,
    cards,
    puts,
    ask: () => ++turn,
    /** What a card's prompt is once the server, asked for the nth time, said it's this. */
    said: (ask, nth) => {
      const c = { card: 'p-1', ask };
      saves.newest(c, nth);
      return c.ask;
    },
  };
}
const soon = () => new Promise((r) => setImmediate(r));

test('an older prompt from the server never goes over one that’s being saved, or was saved since', async () => {
  const w = world(),
    early = w.ask(),
    saved = w.save('p-1', 'new');
  assert.equal(w.cards.get('p-1').ask, 'new');
  assert.equal(w.cards.get('p-1').answer, 'An answer');
  assert.equal(w.said('old', early), 'new');
  await soon();
  w.puts[0].done({ ok: true });
  assert.deepEqual(await saved, { ok: true });
  assert.equal(w.said('old', early), 'new'); // asked before it was saved, answered after
  assert.equal(w.said('an agent’s', w.ask()), 'an agent’s'); // asked since: another may have changed it
});

test('saves of one card go one after the other, and only the last counts', async () => {
  const w = world(),
    first = w.save('p-1', 'one'),
    last = w.save('p-1', 'two');
  await soon();
  assert.deepEqual(
    w.puts.map((x) => x.ask),
    ['one'],
  );
  w.puts[0].done({ ok: true });
  await first;
  assert.equal(w.cards.get('p-1').ask, 'two');
  assert.equal(w.said('one', w.ask()), 'two');
  await soon();
  w.puts[1].done({ ok: true });
  await last;
  assert.equal(w.said('two', w.ask()), 'two');
});

test('words that weren’t saved stay, unless they came from undo', async () => {
  const w = world(),
    typed = w.save('p-1', 'typed');
  await soon();
  w.puts[0].done({ ok: false });
  assert.equal((await typed).ok, false);
  assert.equal(w.said('old', w.ask()), 'typed');
  const undone = w.save('p-1', 'undone', { keep: false });
  await soon();
  w.puts[1].done({ ok: false });
  await undone;
  assert.equal(w.cards.get('p-1').ask, 'typed');
});
