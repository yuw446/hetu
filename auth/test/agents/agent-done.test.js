// Before a message in a Work chat counts as answered, Hetu looks whether its work is done (src/agents/agent-done.js), and sends the run on once if it isn't.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANEW, CUT, makeDone } from '../../src/agents/agent-done.js';
import { E, boot, until } from './agent-boot.js';

const EDIT = { edits: [{ old: 'one', new: 'two' }] },
  TIRED = 'The chest is too big. I’ll fix it.';
/** A run that tried a change and then only said what it was about to do. */
async function half(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const id = await b.write('Say two instead'),
    job = await b.next(0);
  await b.say(job, { took: true }, { text: 'I’ll look.', new: true });
  await b.use(job, 'card_read');
  await b.use(job, 'card_test', EDIT);
  return { b, id, job };
}
const stands = async (b, id) => (await b.api('/desk/api/talks')).agent.all[id];

test('a change that was tried and never suggested isn’t done: the same conversation goes on once, and its answer is the one that stands', async (t) => {
  const { b, id, job } = await half(t);
  await b.say(job, { text: TIRED, new: true }, { done: true });
  const on = await b.next(1);
  assert.deepEqual([on.request.chat, on.request.fresh], [job.request.chat, false]);
  assert.notEqual(on.request.pass, job.request.pass);
  assert.match(on.request.words, /^Hetu’s check, not words of Fran’s: you tried a change/);
  assert.match(on.request.words, /\n\nFran wrote \(the same message, not a new one\):\nSay two instead$/);
  assert.deepEqual(await b.chat(), ['Say two instead'], 'what it was about to do is no answer');
  assert.equal((await stands(b, id)).how, 'on');
  assert.equal((await b.use(job, 'card_read')).status, 401, 'the first run’s pass is over');
  // It has read the code already, so it can go straight on.
  await b.say(on, { took: true }, { text: 'Now the fix.', new: true });
  assert.equal((await b.use(on, 'card_suggest', { ...EDIT, changes: 'It says two.' })).suggested, true);
  await b.say(on, { text: 'It says two now.', new: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  assert.equal((await b.chat())[1], 'It says two now.');
  const said = (await b.api('/desk/api/talks')).talks.find((x) => x.card === b.one).said.at(-1),
    steps = JSON.stringify(said.steps);
  assert.ok(steps.includes(TIRED) && steps.includes('"goes"') && steps.includes('"suggest"'), steps);
  assert.deepEqual(
    b.trail.filter((x) => x.do === 'agent-run').map((x) => x.ended ?? x.phase),
    ['begin', 'goes-on', 'begin', 'done'],
  );
});

test('it’s sent on once and no more: what it says then stands', async (t) => {
  const { b, job } = await half(t);
  await b.say(job, { text: TIRED, new: true }, { done: true });
  const on = await b.next(1);
  await b.use(on, 'card_test', EDIT);
  await b.say(on, { took: true }, { text: 'It can’t be done, because of x.', new: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.jobs.length, 2);
});

test('nothing more is asked when the work came to something, or no change was tried', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  for (const [i, uses] of [
    [['card_read', {}]],
    [
      ['card_read', {}],
      ['card_test', {}],
    ],
    [
      ['card_read', {}],
      ['card_test', EDIT],
      ['card_suggest', { offer: 'Shall I make it say two?' }],
    ],
    [
      ['card_read', {}],
      ['card_test', EDIT],
      ['card_suggest', { ...EDIT, changes: 'It says two.' }],
      ['card_suggest', { note: { tried: 'Two.' } }],
    ],
  ].entries()) {
    await b.write(`Number ${i}`);
    const job = await b.next(i);
    for (const [name, a] of uses) assert.ok(!(await b.use(job, name, a)).wrong, `${i} ${name}`);
    await b.say(job, { took: true }, { text: `Answer ${i}`, new: true }, { done: true });
    await until(async () => (await b.chat()).some((x) => x.startsWith(`Answer ${i}`)));
    assert.equal(b.jobs.length, i + 1);
  }
});

test('an answer that was cut off goes on, and one cut off again isn’t an answer: the message waits for Ask again', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  const id = await b.write('What is it?'),
    job = await b.next(0);
  await b.say(job, { took: true }, { text: 'It is', new: true }, { done: true, cut: true });
  const on = await b.next(1);
  assert.match(on.request.words, /cut off before its end/);
  await b.say(on, { took: true }, { text: 'It', new: true }, { done: true, cut: true });
  await until(async () => (await stands(b, id))?.how === 'failed');
  assert.equal((await stands(b, id)).why, CUT);
  assert.deepEqual(await b.chat(), ['What is it?']);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.jobs.length, 2);
});

test('it doesn’t go on when the day’s answers are used up, when Fran stopped everything, or after Stop', async (t) => {
  await t.test('used up', async (t) => {
    const { b, job } = await half(t);
    await b.offers({ day: { card: [5, 5], look: [0, 5] } }); // as the computer says once this one counted
    await b.say(job, { text: TIRED, new: true }, { done: true });
    await until(async () => (await b.chat()).length === 2);
    assert.equal(b.jobs.length, 1);
  });
  await t.test('stopped everything', async (t) => {
    const { b, job } = await half(t);
    b.halt(true);
    await b.say(job, { text: TIRED, new: true }, { done: true });
    await until(async () => (await b.chat()).length === 2);
    assert.equal(b.jobs.length, 1);
  });
  await t.test('Stop, while it goes on', async (t) => {
    const { b, id, job } = await half(t);
    await b.say(job, { text: TIRED, new: true }, { done: true });
    await b.next(1);
    await b.api('/desk/api/agent', 'POST', { do: 'stop', id });
    await until(async () => (await stands(b, id))?.how === 'stopped');
    assert.ok(JSON.stringify((await stands(b, id)).steps).includes(TIRED), 'with what both did');
    assert.equal(b.jobs.length, 2);
    assert.equal(b.site.made.waitsOn(E, b.art), null);
  });
});

test('a saved conversation that ends without a word is stuck: the message goes to a new one, once', async (t) => {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('What is it?');
  const first = await b.next(0);
  await b.say(first, { took: true }, { text: 'It is one.', new: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  const id = await b.write('continue'),
    stuck = await b.next(1);
  assert.deepEqual([stuck.request.chat, stuck.request.fresh], [first.request.chat, false]);
  await b.say(stuck, { took: true }, { done: true, cut: true });
  const anew = await b.next(2);
  assert.equal(anew.request.fresh, true);
  assert.notEqual(anew.request.chat, first.request.chat);
  assert.match(anew.request.words, /^Fran wrote:\ncontinue\n[^]*said_before[^]*It is one\./);
  await b.say(anew, { took: true }, { done: true });
  await until(async () => (await stands(b, id))?.how === 'failed');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(b.jobs.length, 3);
});

test('an older app cuts a full conversation off twice: Ask again begins a new one', async (t) => {
  const { b, id, job } = await half(t);
  await b.say(job, { text: TIRED, new: true }, { done: true, cut: true });
  const on = await b.next(1);
  await b.say(on, { took: true }, { done: true, cut: true });
  await until(async () => (await stands(b, id))?.how === 'failed');
  assert.equal((await stands(b, id)).why, ANEW);
  assert.equal(b.jobs.length, 2);
  await b.api('/desk/api/agent', 'POST', { do: 'again', id });
  const anew = await b.next(2);
  assert.equal(anew.request.fresh, true);
  assert.notEqual(anew.request.chat, job.request.chat);
});

/** A message on a card that has a saved conversation, and the run that goes on with it. */
async function later(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  await b.write('What is it?');
  await b.say(await b.next(0), { took: true }, { text: 'It is one.', new: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  return { b, id: await b.write('Say two instead'), job: await b.next(1) };
}
const runs = (b) => b.trail.filter((x) => x.do === 'agent-run').map((x) => x.ended ?? x.phase);

test('a run that’s begun anew is the one extra: cut off, or with a change left open, it isn’t sent on', async (t) => {
  await t.test('cut off', async (t) => {
    const { b, id, job } = await later(t);
    await b.say(job, { took: true }, { done: true });
    await b.say(await b.next(2), { took: true }, { text: 'It', new: true }, { done: true, cut: true });
    await until(async () => (await stands(b, id))?.how === 'failed');
    assert.equal((await stands(b, id)).why, CUT);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(runs(b), ['begin', 'done', 'begin', 'lost', 'begin', 'failed']);
  });
  await t.test('a change left open', async (t) => {
    const { b, job } = await later(t);
    await b.say(job, { took: true }, { done: true });
    const anew = await b.next(2);
    await b.say(anew, { took: true });
    await b.use(anew, 'card_read');
    await b.use(anew, 'card_test', EDIT);
    await b.say(anew, { text: TIRED, new: true }, { done: true });
    await until(async () => (await b.chat()).length === 4);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(b.jobs.length, 3);
  });
});

test('a conversation that got lost used nothing, so the run after it may be sent on, once. Lost while it was sent on, the next is the last', async (t) => {
  await t.test('lost first', async (t) => {
    const { b, id, job } = await later(t);
    await b.say(job, { took: true }, { lost: true });
    await b.say(await b.next(2), { took: true }, { text: 'It', new: true }, { done: true, cut: true });
    await b.say(await b.next(3), { took: true }, { text: 'It', new: true }, { done: true, cut: true });
    await until(async () => (await stands(b, id))?.how === 'failed');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(b.jobs.length, 4);
  });
  await t.test('lost when it’s sent on', async (t) => {
    const { b, id, job } = await later(t);
    await b.say(job, { took: true }, { text: 'It', new: true }, { done: true, cut: true });
    await b.say(await b.next(2), { took: true }, { lost: true });
    await b.say(await b.next(3), { took: true }, { text: 'It', new: true }, { done: true, cut: true });
    await until(async () => (await stands(b, id))?.how === 'failed');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(b.jobs.length, 4);
  });
});

test('what was read of other cards, and what was taken off the board, goes along', () => {
  const { along } = makeDone({}),
    off = new Set(['p-1']);
  const r = { ...along({ card: 'p-2', steps: [], room: 12, off, calls: 3 }, 5, false) };
  assert.deepEqual([r.room, r.off, r.calls, r.spent], [12, off, 3, false]);
});

test('one that asked Fran to let it read older content waits for that, and isn’t sent on', () => {
  const { did, left } = makeDone({}),
    r = {};
  did(r, 'card_test', EDIT);
  did(r, 'card_read', { saved: true });
  assert.equal(left(r, false), 'tried');
  did(r, 'card_read', { saved: true, ask: true });
  assert.equal(left(r, false), '');
  assert.equal(left(r, true), 'cut');
});
