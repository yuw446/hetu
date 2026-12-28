// What Hetu itself lacks, passed on from a Work chat as a ticket (src/agents/pass-on.js), with a pretend Hetu client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, SYSTEM, systemFor } from '../../src/agents/agent-words.js';
import { E, boot, until } from './agent-boot.js';

const LACKS = {
  title: 'Dial: give its pictures out',
  missing: 'The card has no outlet for pictures. A cord can’t do it.',
};
const talks = (b) => b.api('/desk/api/talks');
const passed = async (b) => Object.values((await talks(b)).passed);
const press = async (b, body) => {
  const r = await b.site.call('/desk/api/agent', { method: 'POST', body, headers: { origin: b.site.base } });
  return { status: r.status, ...(await r.json()) };
};
async function answered(b, job, card = b.one) {
  const n = (await b.chat(card)).length;
  await b.say(job, { took: true }, { text: 'Hetu can’t do that yet.' }, { done: true });
  await until(async () => (await b.chat(card)).length > n);
}
async function ready(t, how) {
  const b = await boot(t, how);
  await b.join();
  await b.offers();
  return b;
}
/** One run that passes something on. */
async function passes(b, words = 'Give this card an outlet for its pictures', lacks = LACKS, before = () => {}) {
  const wish = await b.write(words),
    job = await b.next();
  await before(job);
  const got = await b.use(job, 'card_suggest', { lacks });
  return { wish, job, got };
}

test('a wish that Hetu can’t meet becomes a ticket once it’s answered, with Fran’s message first', async (t) => {
  const b = await ready(t),
    { wish, job, got } = await passes(b);
  assert.equal(got.passed_on, true, JSON.stringify(got));
  assert.equal(b.box.feedback.list(E).length, 0, 'not before the answer');
  await answered(b, job);
  const [ticket] = b.box.feedback.list(E);
  assert.deepEqual(ticket.text.split('\n\n'), [
    LACKS.title,
    'Fran wrote in the Work chat of a custom card:\nGive this card an outlet for its pictures',
    `What’s missing, as Claude Code there put it:\n${LACKS.missing}`,
  ]);
  assert.equal(ticket.state, 'new');
  assert.deepEqual((await talks(b)).passed, { [wish]: { title: LACKS.title, state: 'new' } });
  assert.equal(b.box.feedback.sentToday(E).n, 1, 'it counts among those that agents send');
  assert.equal(b.box.feedback.forAgent(E, 'feedback_get', { ticket: ticket.id }).sent_by, 'an agent');
});

test('the line follows the ticket, and Take back takes out one that’s new', async (t) => {
  const b = await ready(t),
    { wish, job } = await passes(b);
  await answered(b, job);
  const [{ id }] = b.box.feedback.list(E),
    rev = b.agent.rev(E);
  b.box.feedback.move(E, id, 'doing');
  assert.notEqual(b.agent.rev(E), rev, 'an open page hears of it');
  assert.equal((await passed(b))[0].state, 'doing');
  assert.equal((await press(b, { do: 'take-back', id: wish })).status, 409);
  b.box.feedback.move(E, id, 'new');
  assert.equal((await press(b, { do: 'take-back', id: wish })).status, 200);
  assert.equal(b.box.feedback.list(E).length, 0);
  assert.deepEqual(await passed(b), []);
  assert.equal((await press(b, { do: 'take-back', id: wish })).status, 404);
});

test('nothing goes for a run that failed, or twice for one message, or with more in the call', async (t) => {
  const b = await ready(t),
    { job } = await passes(b);
  assert.match((await b.use(job, 'card_suggest', { lacks: LACKS })).problem, /One thing for each message/);
  await b.say(job, { took: true }, { error: 'It broke.', done: true });
  await until(async () => Object.values((await talks(b)).agent.all).some((x) => x.how === 'failed'));
  assert.equal(b.box.feedback.list(E).length, 0);
  const next = await (async () => {
    await b.write('Again');
    return b.next();
  })();
  for (const [args, no] of [
    [{ lacks: LACKS, why: 'x' }, /call of its own/],
    [{ lacks: 'an outlet' }, /lacks is/],
    [{ lacks: { title: 'x' } }, /both needed/],
    [{ lacks: { ...LACKS, title: 'x'.repeat(101) } }, /100/],
    [{ lacks: { ...LACKS, missing: 'x'.repeat(601) } }, /600/],
    [{ lacks: { ...LACKS, kind: 'order' } }, /kind is one of/],
  ])
    assert.match((await b.use(next, 'card_suggest', args)).problem, no);
});

test('a card that’s closed isn’t named, and nothing goes once one that was read is closed', async (t) => {
  const b = await ready(t);
  const { job } = await passes(b, 'An outlet, like [[card:nowhere]] has', {
    ...LACKS,
    missing: 'Unlike [[card:nowhere]], and beside [[card:' + b.two + ']].',
  });
  await answered(b, job);
  const [{ text }] = b.box.feedback.list(E);
  assert.match(text, /An outlet, like a card that’s closed has/);
  assert.match(text, /beside “Other”/);
  const two = await passes(b, 'And another', LACKS, (j) => b.use(j, 'card_read', { card: b.two }));
  assert.equal(two.got.passed_on, true);
  const shut = b.talks.closedAny;
  b.talks.closedAny = (e, ids) => ids.includes(b.two) || shut(e, ids);
  await b.say(two.job, { took: true }, { text: 'Hetu can’t do that yet.' }, { done: true });
  await until(async () => (await talks(b)).agent.all[two.wish]?.how !== 'working');
  await new Promise((r) => setTimeout(r, 100));
  b.talks.closedAny = shut;
  assert.equal(b.box.feedback.list(E).length, 1);
});

test('after text from outside it waits for a press, with all that would be sent', async (t) => {
  const b = await ready(t);
  b.box.uses = { outsideOf: () => new Set([b.one]) };
  const { wish, job, got } = await passes(b);
  assert.match(got.next, /can send it/);
  await answered(b, job);
  assert.equal(b.box.feedback.list(E).length, 0);
  const [x] = await passed(b);
  assert.equal(x.state, 'outside');
  assert.match(x.text, /Fran wrote in the Work chat[^]*What’s missing/);
  assert.equal((await press(b, { do: 'send-on', id: wish })).status, 200);
  assert.equal(b.box.feedback.list(E)[0].text, x.text);
  assert.deepEqual(await passed(b), [{ title: LACKS.title, state: 'new' }]);
  assert.equal((await press(b, { do: 'send-on', id: wish })).status, 409);
});

test('once the day’s tickets are used up it waits too, and can be left out', async (t) => {
  const b = await ready(t);
  for (let i = 0; i < 10; i++) b.box.feedback.forAgent(E, 'feedback_send', { kind: 'idea', text: `n ${i}` });
  const { wish, job } = await passes(b);
  await answered(b, job);
  assert.equal((await passed(b))[0].state, 'full');
  assert.equal((await press(b, { do: 'take-back', id: wish })).status, 200);
  assert.deepEqual(await passed(b), []);
  assert.equal(b.box.feedback.list(E).length, 10);
});

test('the line goes with its message, and the ticket stays', async (t) => {
  const b = await ready(t),
    { wish, job } = await passes(b);
  await answered(b, job);
  await b.api('/desk/api/wishes', 'DELETE', { id: wish });
  b.agent.look(E);
  assert.deepEqual(await passed(b), []);
  assert.equal(b.box.feedback.list(E).length, 1);
});

test('only a run that Fran’s own message began hears of it', () => {
  for (const s of [SYSTEM, BOARD]) assert.match(s, /only lacks/);
  for (const a of [
    [false, 'job'],
    [false, 'part'],
    [true, 'part'],
  ])
    assert.doesNotMatch(systemFor(...a), /only lacks/);
});
