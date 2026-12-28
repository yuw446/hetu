// A Switch that an AI decides: its question, its many options, and Not sure, Choice and Sure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';

const E = 'fran@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const cord = (from, out, to) => ({ from, out, to, in: 'text' });
const says = (text) =>
  new Response(
    [
      { type: 'message_start', message: { usage: { input_tokens: 9 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join(''),
  );
/** Card a's answer goes into Switch s, and from each of these outlets into a card called after it. pick(): what the stand-in decides, [choice, chance], or a text for an AI that writes. */
function boot(more, outlets, pick) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    asked = [],
    read = {},
    [b] = desk.list(E);
  const put = desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: {
      panes: [
        pane('a', 'ai'),
        pane('s', 'route', { by: 'model', who: 'openai', ...more }),
        ...outlets.map((o) => pane(o, 'ai')),
      ],
      cables: [cord('a', 'text', 's'), ...outlets.map((o) => cord('s', o, o))],
    },
  });
  assert.equal(put.status, 200);
  const ai = makeAi({
    db,
    desk,
    hasKey: () => true,
    keyFor: () => 'k',
    pause: async () => {},
    readNote: async () => null,
    fetchImpl: async (url, o) => {
      const body = JSON.parse(o.body);
      if (url.endsWith('/decisions')) {
        asked.push(body.questions);
        const [value, probability, right = 0.9] = pick();
        return new Response(
          JSON.stringify({
            model: 'gpt-6-luna',
            answers: body.questions.map(({ type, name }) =>
              type === 'choice'
                ? { type, name, choice: value, probabilities: [{ value, probability }] }
                : { type, name, probability: right },
            ),
            usage: { input_tokens: 10 },
          }),
        );
      }
      const p = body.messages[0].content;
      if (/Answer with the number alone/.test(p)) {
        asked.push(p);
        return says(pick());
      }
      const name = /Instruction: (.*)$/s.exec(p)[1];
      read[name] = /<incoming[^>]*>\n([\s\S]*?)\n<\/incoming/.exec(p)?.[1];
      return says(name === 'a' ? 'came in' : 'ok');
    },
  });
  for (const id of ['a', ...outlets]) ai.save(E, id, { ask: id });
  const go = async () => {
    for (const k of Object.keys(read)) delete read[k];
    ai.run(E, 'desk', 'a');
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 2));
      const { cards } = ai.state(E, 'desk');
      if (cards.every((c) => c.state === 'idle')) {
        const { a: _, ...rest } = read,
          s = cards.find((c) => c.card === 's');
        return { read: { ...rest }, way: s.way, sure: s.sure, problem: s.problem, by: s.by };
      }
    }
    throw new Error('never settled');
  };
  return { go, asked, ai };
}

test('the choice goes on beside what came in, and how sure it was is kept', async () => {
  let pick = ['high', 0.95];
  const b = boot({ ways: ['low', 'high'], question: 'How urgent is it?' }, ['r1', 'r2', 'else', 'choice'], () => pick);
  let got = await b.go();
  assert.deepEqual(got.read, { r2: 'came in', choice: 'high' });
  assert.deepEqual([got.way, got.sure], ['r2', 0.95]);
  assert.match(b.asked[0][0].instructions, /How urgent is it\?/);
  assert.match(b.asked[0][0].instructions, /best answer.*If none of them really answers it/);
  assert.doesNotMatch(JSON.stringify(b.asked[0]), /listed first|way_1/);
  assert.deepEqual(
    b.asked[0][0].choices.map((c) => c.value),
    ['low', 'high', 'None of these'],
  );
  assert.equal(b.ai.state(E, 'desk').cards.find((c) => c.card === 's').chose, 'How urgent is it?\n1. low\n2. high');
  pick = ['None of these', 0.97];
  got = await b.go();
  assert.deepEqual(got.read, { else: 'came in', choice: 'Otherwise' });
});

test('one that isn’t sure enough goes out by Not sure, or as before when nothing is plugged in there', async () => {
  const pick = () => ['low', 0.6],
    ways = ['low', 'high'];
  const a = await boot({ ways }, ['r1', 'else', 'unsure', 'choice'], pick).go();
  assert.deepEqual([a.read, a.way, a.sure], [{ unsure: 'came in' }, 'unsure', 0.6]);
  const b = await boot({ ways }, ['r1', 'else'], pick).go();
  assert.deepEqual([b.read, b.way], [{ else: 'came in' }, 'else']);
  assert.equal(b.by, 'OpenAI, 60% sure of way 1, too little');
});

test('a yes or no needs only a question, and Sure is the chance of yes', async () => {
  let pick = ['', 0, 0.98];
  const b = boot({ ways: [''], question: 'Is someone about to sit down?' }, ['r1', 'else'], () => pick);
  let got = await b.go();
  assert.deepEqual([got.read, got.sure], [{ r1: 'came in' }, 0.98]);
  assert.deepEqual(
    b.asked[0].map((q) => q.type),
    ['predicate'],
  );
  pick = ['', 0, 0.25];
  got = await b.go();
  assert.deepEqual([got.read, got.sure], [{ else: 'came in' }, 0.25]);
});

test('an option past the fifth goes on by Choice, also when an AI that writes picks it', async () => {
  const ways = Array.from({ length: 24 }, (_, i) => `option ${i + 1}`),
    outlets = ['r1', 'r2', 'else', 'choice'];
  const a = await boot({ ways }, outlets, () => ['option 24', 0.99]).go();
  assert.deepEqual([a.read, a.way], [{ choice: 'option 24' }, 'r24']);
  assert.match((await boot({ ways }, outlets, () => ['option 25', 0.99]).go()).problem, /didn’t pick/);
  const w = { ways, by: 'claude', who: undefined, question: 'Which?' };
  const b = boot(w, outlets, () => '12');
  const got = await b.go();
  assert.deepEqual([got.read, got.way, got.sure], [{ choice: 'option 12' }, 'r12', undefined]);
  assert.match(b.asked[0], /Which\?/);
  assert.match((await boot(w, outlets, () => '25').go()).problem, /didn’t pick/);
});

test('why it hasn’t run: a Switch goes by its lines and not by a prompt', async () => {
  const step = async (more) => {
    const { steps } = boot(more, [], () => ['low', 0.9]).ai.check(E, 'desk', 's');
    return steps.find((x) => x.id === 'ask').is;
  };
  assert.equal(await step({ ways: ['low', 'high'] }), 'ok');
  assert.equal(await step({ ways: [''], question: 'Is it late?' }), 'ok');
  assert.equal(await step({ ways: ['', ''] }), 'no');
});

test('the best of the answers isn’t taken when it isn’t a right one', async () => {
  const more = { ways: ['Jumbo juice', 'Can wait'], question: 'How urgent is it?' };
  const none = await boot(more, ['r1', 'else', 'unsure'], () => ['Jumbo juice', 0.91, 0.04]).go();
  assert.deepEqual([none.read, none.way, none.sure], [{ else: 'came in' }, 'else', 0.96]);
  const maybe = await boot(more, ['r1', 'else', 'unsure'], () => ['Jumbo juice', 0.91, 0.4]).go();
  assert.deepEqual([maybe.read, maybe.by], [{ unsure: 'came in' }, 'OpenAI, 60% sure of none, too little']);
});
