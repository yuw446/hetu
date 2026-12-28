// An update waits for the cards at work, and begins none (src/agents/good-end.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { update } from '../../src/agents/halt.js';
import { goodEnd } from '../../src/agents/good-end.js';

const E = 'fran@example.com',
  until = async (f) => {
    for (let i = 0; i < 400; i++) {
      if (f()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail('it never happened');
  };
const answer = (text) =>
  new Response(
    [
      { type: 'message_start', message: { usage: { input_tokens: 9 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
    ]
      .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
      .join(''),
  );

test('the card at work ends and is paid for once; the next one waits for the new server', async (t) => {
  t.after(() => {
    update.coming = false;
  });
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    asked = [];
  let finish;
  desk.list(E);
  const pane = (id, x) => ({ id, app: 'ai', x, y: 0, w: 360, h: 360 });
  desk.put(E, 'desk', {
    name: 'Desk',
    version: desk.list(E)[0].version,
    layout: { panes: [pane('a', 0), pane('b', 500)], cables: [{ from: 'a', out: 'text', to: 'b', in: 'text' }] },
  });
  const start = () =>
    makeAi({
      db,
      desk,
      keyFor: () => 'k',
      pause: async () => {},
      fetchImpl: async () => {
        asked.push(asked.length);
        if (asked.length === 1)
          await new Promise((r) => {
            finish = r;
          });
        return answer(`answer ${asked.length}`);
      },
    });
  const old = start(),
    end = goodEnd({ ai: old });
  for (const id of ['a', 'b']) old.save(E, id, { ask: `do ${id}` });
  assert.equal(old.run(E, 'desk', 'a').status, 200);
  await until(() => finish);
  end.ending();
  assert.equal(end.busy(), true);
  finish();
  await until(() => !end.busy());
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(asked.length, 1, 'the next card doesn’t begin');

  update.coming = false; // the new server is a program of its own
  const now = start();
  await now.tick();
  await until(() => asked.length === 2 && now.state(E, 'desk').cards.every((c) => c.state === 'idle'));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(asked.length, 2, 'and the first one isn’t paid for again');
});

test('Claude Code at work on a message is waited for too', () => {
  const wish = { state: 'taken', conn: 'agent' },
    wishes = { people: () => [E], onCards: () => [wish] },
    { busy } = goodEnd({ ai: null, wishes });
  assert.equal(busy(), true);
  wish.conn = 'c-0123456789abcdef';
  assert.equal(busy(), false, 'an outside AI may hold a wish for days');
  assert.equal(goodEnd({ ai: null, wishes: null }).busy(), false);
});
