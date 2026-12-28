// A plan that Claude Code leaves in a card's Work chat for the chat of the board (src/agents/plans.js), and cords there that go with new code in several cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';

const PLAN = 'Both keep the times.\n\nBefore: each its own.\nAfter: only the first.';
async function ready(t, how) {
  const d = await boot(t, how);
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one));
  return {
    ...d,
    board,
    own: chatOf(board().id),
    plans: async () => (await d.api('/desk/api/talks')).plans,
    press: (what, x) =>
      d.site.call('/desk/api/agent', { method: 'POST', body: { do: what, ...x }, headers: { origin: d.site.base } }),
  };
}
const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));
async function planned(d, more = {}) {
  await d.write('Set the times in one place', d.one);
  const job = await d.next(0);
  await d.say(job, { took: true });
  await d.use(job, 'card_read', { card: d.two });
  const got = await d.use(job, 'card_suggest', { plan: PLAN, ...more });
  return { job, got };
}

test('one press takes the plan to the board’s chat, with Fran’s own words and the plan apart from them', async (t) => {
  const d = await ready(t),
    { job, got } = await planned(d);
  assert.ok(got.waits, JSON.stringify(got));
  await d.say(job, { text: 'The plan is there.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const [x] = await d.plans();
  assert.deepEqual([x.card, x.plan], [d.one, PLAN]);
  assert.equal(d.jobs.length, 1, 'nothing begins before the press');
  assert.equal((await d.press('go', { id: x.id })).status, 200);
  const next = await d.next(1),
    data = dataOf(next);
  await d.say(next, { took: true });
  assert.match(next.request.system, /chat of a board/);
  assert.match(next.request.words, /Fran wrote:\nSet the times in one place\n/);
  assert.equal(data.agreed_plan.plan, PLAN);
  assert.ok(data.agreed_plan.cards_read_for_it.includes(d.two));
  assert.deepEqual(await d.plans(), [{ id: x.id, card: d.one, went: d.own }]);
  assert.equal((await d.press('go', { id: x.id })).status, 409, 'a press counts once');
  // The work may come back to the card the plan is from.
  const moved = await d.use(next, 'card_suggest', { move_to: d.one, found: 'It keeps the times.' });
  assert.equal(moved.moved_to, d.one, JSON.stringify(moved));
  assert.ok(d.trail.some((e) => e.do === 'agent-plan-went' && e.card === d.one));
});

test('Auto allow presses no plan, and what was read from outside goes along with it', async (t) => {
  const d = await ready(t);
  const { box } = d;
  box.agent.offers.allow(E, true);
  const { job } = await planned(d);
  assert.equal(d.jobs.length, 1);
  box.agent.offers.heard.mark(E, d.one); // as after a card that a site reaches
  await d.say(job, { text: 'There.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const [x] = await d.plans();
  await d.press('go', { id: x.id });
  const next = await d.next(1);
  await d.say(next, { took: true });
  await d.use(next, 'card_read');
  const cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } },
    got = await d.use(next, 'card_suggest', { board: [cut], why: 'As planned.' });
  assert.ok(!got.applied && got.held, JSON.stringify(got));
  assert.equal(d.board().layout.cables.length, 1);
});

test('a plan goes when it’s left, with its message, with a card it was read from, and when everything stops', async (t) => {
  for (const end of [
    async (d, x) => assert.equal((await d.press('leave', { id: x.id })).status, 200),
    (d) => d.api('/desk/api/talks', 'DELETE', { card: d.one, all: true }),
    (d) => d.site.made.tool(E, 'board_remove_card', { board: d.board().id, card: d.two, author: 'claude' }),
    (d) => d.box.agent.offers.drop(E),
  ]) {
    const d = await ready(t);
    await planned(d);
    const [x] = await d.plans();
    await end(d, x);
    assert.deepEqual(await d.plans(), []);
    assert.equal((await d.press('go', { id: x.id })).status, 409);
  }
});

test('a plan is only words, shows what can’t be seen, and none comes from the board’s own chat', async (t) => {
  const d = await ready(t),
    { job, got } = await planned(d, { why: 'x' });
  assert.match(got.problem, /only plan/);
  assert.match((await d.use(job, 'card_suggest', { plan: ' ' })).problem, /plan is needed/);
  assert.match((await d.use(job, 'card_suggest', { plan: 'x'.repeat(1501) })).problem, /1,500/);
  await d.use(job, 'card_suggest', { plan: 'Do\u200b it' });
  assert.equal((await d.plans())[0].plan, 'Do[U+200B] it');
  await d.write('Look', d.own);
  const own = await d.next(1);
  assert.match((await d.use(own, 'card_suggest', { plan: PLAN })).problem, /chat of the board already/);
});

test('in a board’s chat, a cord between the new sockets of two cards waits until both codes are used', async (t) => {
  const d = await ready(t);
  const waiting = async (card, args) => {
    const { artifact } = d.site.made
      .tool(E, 'board_get', { board: d.board().id })
      .board.cards.find((c) => c.id === card);
    const r = await d.site.made.suggest(E, { artifact, from_version: 1, ...args }, 'agent');
    assert.equal(r.status, 200, r.message);
    return { id: r.offer, card, artifact };
  };
  const a = await waiting(d.one, { code: '<b>two</b>', outlets: [{ name: 'eve', type: 'number' }] }),
    b = await waiting(d.two, { code: 'more', inlets: [{ name: 'eve', type: 'number' }] });
  const take = async (x) => {
    const { offer, reach } = d.site.made.offered(E).find((o) => o.offer === x.id);
    const r = await d.site.made.takeOffer(E, x.artifact, { offer, reach });
    assert.equal(r.status ?? 200, 200, r.error);
  };
  await d.write('Plug them together', d.own);
  const job = await d.next(0);
  await d.say(job, { took: true });
  const read = await d.use(job, 'card_read');
  assert.equal(read.cards.find((c) => c.card === d.one).once_its_new_code_is_used.outlets[0].name, 'eve');
  const cord = { from: d.one, out: 'eve', to: d.two, in: 'eve' },
    got = await d.use(job, 'card_suggest', {
      board: [{ tool: 'board_cords', args: { plug: [cord] } }],
      why: 'So it follows.',
    });
  assert.ok(got.suggested, JSON.stringify(got));
  const now = async () => (await d.api('/desk/api/talks')).boards.find((x) => x.card === d.own);
  let x = await now();
  assert.deepEqual(x.its.map((c) => c.card).sort(), [d.one, d.two].sort());
  assert.equal(x.stamp, undefined);
  await take(a);
  x = await now();
  assert.deepEqual(
    x.its.map((c) => c.card),
    [d.two],
    'one is used, one still waits',
  );
  await take(b);
  x = await now();
  assert.ok(x.stamp && !x.after, JSON.stringify(x));
  await d.press('apply', { id: x.id, stamp: x.stamp });
  await until(() => d.board().layout.cables.some((c) => c.out === 'eve' && c.in === 'eve'));
});
