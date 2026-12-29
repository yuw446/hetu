// A Work chat's long conversation, summed up by Claude Code: by itself, or since its owner asked (src/agents/agent-sums.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENOUGH } from '../../src/agents/agent-sums.js';
import { boot, until } from './agent-boot.js';

const LONG = 180_000;
async function start(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  let n = 0;
  /** A message and its whole run: before and after are what the computer says before its answer and with its end. */
  b.ask = async (words, { before = [], end = {}, answer = `Heard: ${words}` } = {}) => {
    await b.write(words);
    const job = await b.next(n++);
    await b.say(job, { took: true }, ...before, { text: answer, new: true }, { done: true, ...end });
    await until(async () => (await b.chat()).at(-1) === answer);
    return job.request;
  };
  b.held = async () => (await b.api('/desk/api/talks')).agent.held;
  b.sum = (on = true) => b.api('/desk/api/agent', 'POST', { do: 'sum', card: b.one, on });
  b.steps = async () =>
    (await b.api('/desk/api/talks')).talks
      .find((x) => x.card === b.one)
      .said.at(-1)
      .steps?.filter((s) => s.do === 'sum') ?? [];
  return b;
}
const SUMMED = [{ sums: 'begins' }, { sums: 'done', from: LONG, to: 9000 }];

test('it can be asked for once the conversation is long, and takes effect with the next message, which brings the chat again', async (t) => {
  const b = await start(t);
  await b.ask('Keep it blue, always', { end: { held: ENOUGH - 1 } });
  assert.deepEqual(await b.held(), {});
  assert.match((await b.sum()).error, /long enough/);
  await b.ask('And round', { end: { held: LONG } });
  assert.deepEqual(await b.held(), { [b.one]: { held: LONG, asked: false } });
  await b.sum();
  assert.equal((await b.held())[b.one].asked, true);
  await b.sum(false);
  assert.equal((await b.held())[b.one].asked, false);
  await b.sum();
  const r = await b.ask('Go on', { before: SUMMED, end: { held: 12_000 } });
  assert.deepEqual([r.sum, r.fresh], [true, false]);
  assert.match(r.words, /Keep it blue, always/);
  const [s, ...more] = await b.steps();
  assert.deepEqual([s.from, s.to, s.bad, more.length], [LONG, 9000, undefined, 0]);
  assert.deepEqual(await b.held(), {}, 'it’s short again');
  const next = await b.ask('And now?', { end: { held: 13_000 } });
  assert.equal(next.sum, undefined);
  assert.doesNotMatch(next.words, /Keep it blue/, 'the summary kept that message whole');
  assert.equal((await b.chat()).length, 8, 'the chat stays as it is');
});

test('after one that came by itself the next message brings the chat again, once', async (t) => {
  const b = await start(t);
  await b.ask('Keep it blue, always');
  const during = await b.ask('Go on', {
    before: [{ text: 'I’ll look.', new: true }, ...SUMMED],
    end: { held: 12_000 },
  });
  assert.doesNotMatch(during.words, /Keep it blue/);
  assert.equal((await b.steps()).length, 1);
  assert.match((await b.ask('And now?', { end: { held: 13_000 } })).words, /Keep it blue, always/);
  assert.doesNotMatch((await b.ask('More')).words, /Keep it blue/);
});

test('a later summary in a run that brought it all makes the next one bring it again', async (t) => {
  const b = await start(t);
  await b.ask('Keep it blue, always', { end: { held: LONG } });
  await b.sum();
  await b.ask('Go on', { before: [...SUMMED, { text: 'I’ll look.', new: true }, ...SUMMED], end: { held: 12_000 } });
  assert.equal((await b.steps()).length, 2);
  assert.match((await b.ask('And now?')).words, /Keep it blue, always/);
});

test('one that failed says so, and it goes on with the whole conversation', async (t) => {
  const b = await start(t);
  await b.ask('Keep it blue', { end: { held: LONG } });
  await b.sum();
  await b.ask('Go on', { before: [{ sums: 'begins' }, { sums: 'failed' }], end: { held: LONG } });
  assert.equal((await b.steps())[0].bad, true);
  assert.deepEqual(await b.held(), { [b.one]: { held: LONG, asked: false } });
});

test('odd words from a computer are nothing, and an app that doesn’t say how long it is can’t be asked', async (t) => {
  const b = await start(t);
  await b.ask('One', { before: [{ sums: 'x' }, { sums: 'done', from: -1, to: 'y' }], end: { held: 'many' } });
  const [s] = await b.steps();
  assert.deepEqual([s.from, s.to], [0, 0]);
  assert.deepEqual(await b.held(), {});
  assert.match((await b.sum()).error, /long enough/);
});

test('“Start fresh” ends the wish for one too', async (t) => {
  const b = await start(t);
  await b.ask('One', { end: { held: LONG } });
  await b.sum();
  await b.api('/desk/api/agent', 'POST', { do: 'fresh', card: b.one });
  const r = await b.ask('Two');
  assert.deepEqual([r.sum, r.fresh], [undefined, true]);
});
