// The next step an agent offers at the end of an answer in a Work chat (src/agents/next-step.js), with a pretend Hetu client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeNextSteps } from '../../src/agents/next-step.js';
import { systemFor } from '../../src/agents/agent-words.js';
import { E, boot, until } from './agent-boot.js';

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
  assert.deepEqual(await nexts(b), { [b.one]: { answer: said.id } });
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

test('for a wish that one of Hetu’s own open cards can’t meet, the offer makes it Fran’s own', async (t) => {
  const b = await ready(t),
    add = (kind) => b.site.made.tool(E, 'board_add_card', { kind }).card;
  const slider = add('slider'),
    scope = add('scope');
  await b.write('Can this be a dial?', slider);
  const job = await b.next(0);
  assert.match(job.request.words, /can_be_made_yours/);
  const no = async (a) => (await b.use(job, 'card_suggest', a)).problem;
  assert.match(await no({ changes: 'A dial', code: '<p>x</p>' }), /make_yours: "/, 'its code asks for the offer');
  const ask = 'Shall I make this slider yours and draw it as a dial?';
  assert.match(await no({ offer: ask, make_yours: 'nowhere' }), /on this board/);
  assert.match(await no({ offer: ask, make_yours: scope }), /can’t be made/);
  assert.match(await no({ offer: ask, make_yours: b.one }), /can change already/);
  assert.match(await no({ offer: ask, make_yours: slider, lacks: {} }), /own/);
  const got = await b.use(job, 'card_suggest', { offer: ask, make_yours: slider });
  assert.equal(got.kept, true, JSON.stringify(got));
  await b.say(job, { took: true }, { text: 'Its settings can’t do that.' }, { done: true });
  const is = await until(async () => (await nexts(b))[slider]);
  assert.equal(is.make, slider);
  assert.equal(is.words, ask, 'the yes says what was agreed to');
  // It's for the card as it was: moving it or its value changes nothing, its settings do.
  const change = (to) =>
    b.site.desk.change(E, b.site.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === slider)).id, (l) =>
      Object.assign(
        l.panes.find((p) => p.id === slider),
        to,
      ),
    );
  assert.equal(change({ value: 0.9, x: 4000 }).status, 200);
  assert.equal((await nexts(b))[slider]?.make, slider);
  assert.equal(change({ low: -5 }).status, 200);
  assert.deepEqual(await nexts(b), {});
});

test('an AI connected from outside hears that a card can be made Fran’s own, and only of the open kinds', async (t) => {
  const b = await boot(t),
    how = (kind) => b.site.made.tool(E, 'card_howto', { kind }).can_be_made_yours;
  assert.match(how('slider'), /Make it yours/);
  assert.equal(how('scope'), undefined);
});

test('no offer to make a card theirs once the chat read from outside, or for a sensitive card', async (t) => {
  const b = await ready(t),
    slider = b.site.made.tool(E, 'board_add_card', { kind: 'slider' }).card,
    { No } = b.site.made,
    { layout } = b.site.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === slider)),
    at = { b: { layout } },
    offers = (more, made = {}) =>
      makeNextSteps({
        db: new DatabaseSync(':memory:'),
        talks: { at: () => ({ closed: false, p: layout.panes.find((p) => p.id === slider) }) },
        made: { sensitive() {}, foreign: () => false, ...made },
        No,
        ...more,
      }),
    ask = { offer: 'Shall I make this slider yours?', make_yours: slider },
    run = (more) => ({ email: E, card: slider, wish: 'w', ...more });
  assert.equal(offers().take(run(), ask, at).kept, true);
  assert.throws(() => offers({ outside: () => true }).take(run(), ask, at), /outside this board/);
  assert.throws(() => offers().take(run({ readFrom: ['other'] }), ask, at), /outside this board/);
  assert.throws(() => offers({}, { foreign: () => true }).take(run(), ask, at), /someone else/);
  const sensitive = () => {
    throw new No('It’s sensitive.');
  };
  assert.throws(() => offers({}, { sensitive }).take(run(), ask, at), /sensitive/);
  // What was read after the offer counts too.
  let far = false;
  const late = offers({ outside: () => far }),
    r = run();
  late.take(r, ask, at);
  far = true;
  assert.equal(late.ends(r, 'Its code can.', 500), 'Its code can.');
});
