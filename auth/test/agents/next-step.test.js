// The next step an agent offers at the end of an answer in a Work chat (src/agents/next-step.js), with a pretend Hetu client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemFor } from '../../src/agents/agent-words.js';
import { boot, until } from './agent-boot.js';

const OFFER = 'Shall I plug it into the Meter?';
const nexts = async (b) => (await b.api('/desk/api/talks')).nexts;
const last = async (b) => (await b.api('/desk/api/talks')).talks.find((x) => x.card === b.one).said.at(-1);
async function ready(t) {
  const b = await boot(t);
  await b.join();
  await b.offers();
  return b;
}
async function answered(b, job, words) {
  const n = (await b.chat(b.one)).length;
  await b.say(job, { took: true }, { text: words }, { done: true });
  await until(async () => (await b.chat(b.one)).length > n);
}

test('an offer ends the answer, stands under it, and goes with the next message', async (t) => {
  const b = await ready(t);
  await b.write('Why does the needle never move?');
  const job = await b.next(0);
  const got = await b.use(job, 'card_suggest', { offer: OFFER });
  assert.equal(got.kept, true, JSON.stringify(got));
  assert.deepEqual(await nexts(b), {}, 'nothing before the answer');
  await answered(b, job, 'Nothing is plugged into it.');
  const said = await last(b);
  assert.equal(said.words, `Nothing is plugged into it.\n\n${OFFER}`);
  assert.deepEqual(await nexts(b), { [b.one]: said.id });
  await b.write('Yes, do that.');
  const more = await b.next(1);
  assert.match(
    more.request.words,
    /^Fran wrote:\nYes, do that\.\n/,
    'as Fran’s own message, without the agent’s words',
  );
  assert.deepEqual(await nexts(b), {}, 'a later message ends it');
  await answered(b, more, 'Done.');
  assert.deepEqual(await nexts(b), {}, 'and it doesn’t come back');
});

test('an offer that the answer ends with already isn’t said twice, and a long answer leaves room for it', async (t) => {
  const b = await ready(t);
  await b.write('Is it plugged in?');
  let job = await b.next(0);
  await b.use(job, 'card_suggest', { offer: OFFER });
  await answered(b, job, `No.\n\n${OFFER}`);
  assert.equal((await last(b)).words, `No.\n\n${OFFER}`);
  await b.write('Tell me everything');
  job = await b.next(1);
  await b.use(job, 'card_suggest', { offer: OFFER });
  await answered(b, job, 'word '.repeat(1500));
  const { words } = await last(b);
  assert.ok(words.length <= 4000 && words.endsWith(`…\n\n${OFFER}`));
});

test('an offer is one short question by itself, and none is made beside a change that waits', async (t) => {
  const b = await ready(t);
  await b.write('Make it blue');
  const job = await b.next(0),
    no = async (a) => (await b.use(job, 'card_suggest', a)).problem;
  assert.match(await no({ offer: 'I could plug it in.' }), /one question/);
  assert.match(await no({ offer: '?' }), /one question/);
  assert.match(await no({ offer: 5 }), /one question/);
  assert.match(await no({ offer: `${'x'.repeat(400)}?` }), /300 characters/);
  assert.match(await no({ offer: OFFER, plan: 'x' }), /only offer/);
  assert.equal((await b.use(job, 'card_suggest', { offer: OFFER })).kept, true);
  await b.use(job, 'card_read');
  const got = await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'It says two' });
  assert.equal(got.suggested, true, JSON.stringify(got));
  assert.match(await no({ offer: OFFER }), /already waits/);
  await answered(b, job, 'It says two now.');
  assert.equal((await last(b)).words, 'It says two now.', 'the change comes first');
  assert.deepEqual(await nexts(b), {});
});

test('the chats of a card and of a board are told to offer, and runs that nobody asked for just now are not', () => {
  for (const board of [false, true]) assert.match(systemFor(board), /with only offer/);
  for (const [board, began] of [
    [false, 'job'],
    [false, 'part'],
    [true, 'part'],
  ])
    assert.doesNotMatch(systemFor(board, began), /with only offer/);
});
