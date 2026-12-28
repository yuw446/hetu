// One Apply for the new code of several cards, their cords and their settings (src/agents/board-codes.js): all of it or nothing, one Undo, and only code that gains nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatOf } from '../../src/agents/board-chat.js';
import { E, boot, until } from './agent-boot.js';

const ROOM = '<p id="r"></p><script>hetu.save({ from: 18, to: 23 })</script>',
  ROOM2 = '<p id="r"></p><script>hetu.on("hour", () => {}); hetu.save({ seen: 1 })</script>',
  TIMES = '<p></p><script>hetu.ready.then((k) => show(k.start, k.end)); hetu.save({ start: 1, end: 2 })</script>',
  TIMES2 = TIMES.replace('show(', 'hetu.send("hour", k.start); show(');

/** A board where a room's times go to a card of their own: the work was handed out, both have new code waiting, and the cords and settings were suggested. more: what the room's change also has. how: { before(b), last(b) } to change things on the way. */
async function divided(t, { more = {}, before = () => {}, clockHas = {} } = {}) {
  const b = await boot(t),
    { made, desk } = b.site,
    make = (name, code, has = {}) => made.tool(E, 'artifact_make', { about: name, name, code, ...has }),
    room = make('Room', ROOM),
    clock = make('Evening times', TIMES, clockHas),
    keep = (card, state, version = 1, turn = made.turns(E)[card]) =>
      made.keep(E, card, { state: JSON.stringify(state), version, by: 'you', turn }),
    has = (card) => made.card(E, card).state,
    code = (card) => made.get(E, made.onCard(E, card).id),
    board = desk.list(E).find((x) => x.layout.panes.some((p) => p.id === room.card)).id,
    own = chatOf(board),
    end = (job, text) => b.say(job, { text, new: true }, { done: true, tokens: { in: 1, out: 1 } }),
    press = async (body) => {
      const r = await b.site.call('/desk/api/agent', { method: 'POST', body, headers: { origin: b.site.base } });
      return { status: r.status, ...(await r.json()) };
    },
    list = async () => (await b.api('/desk/api/talks')).boards.find((x) => x.card === own),
    cords = () => desk.list(E).find((x) => x.id === board).layout.cables;
  assert.equal(keep(room.card, { from: 19, to: 22 }).status, 200);
  assert.equal(keep(clock.card, { start: 8, end: 21 }).status, 200);
  const c = { ...b, made, desk, room: room.card, clock: clock.card, keep, has, code, board, own, press, list, cords };
  await b.join();
  await b.offers();
  await b.write('Let the room follow the evening times', own);
  const first = await b.next(0);
  await b.use(first, 'card_read');
  const gave = await b.use(first, 'card_suggest', {
    give: [
      { card: room.card, part: 'Follow the hour that comes in.' },
      { card: clock.card, part: 'Give out the hour.' },
    ],
    why: 'One place for the times.',
  });
  assert.ok(gave.suggested, JSON.stringify(gave));
  await end(first, 'Two cards would change.');
  const share = await until(async () => (await b.api('/desk/api/talks')).shares.find((x) => x.stamp));
  assert.deepEqual(await b.api('/desk/api/agent', 'POST', { do: 'start', id: share.id, stamp: share.stamp }), {});
  for (const job of [await b.next(1), await b.next(2)]) {
    const mine = job.request.words.includes('Follow the hour');
    await b.use(job, 'card_read');
    const r = await b.use(job, 'card_suggest', {
      code: mine ? ROOM2 : TIMES2,
      ...(mine
        ? { inlets: [{ name: 'hour', type: 'number' }], changes: 'It follows the hour.', ...more }
        : { outlets: [{ name: 'hour', type: 'number' }], changes: 'It gives out the hour.', ...clockHas }),
    });
    assert.ok(r.suggested, JSON.stringify(r));
    await end(job, 'Done.');
  }
  await before(c);
  const job = await b.next(3);
  await b.use(job, 'card_read');
  const got = await b.use(job, 'card_suggest', {
    board: [{ tool: 'board_cords', args: { plug: [{ from: clock.card, out: 'hour', to: room.card, in: 'hour' }] } }],
    settings: [{ from: room.card, to: clock.card, names: { from: 'start', to: 'end' } }],
    why: 'So the room follows it.',
  });
  assert.ok(got.suggested, JSON.stringify(got));
  await end(job, 'It’s all ready.');
  return { ...c, got };
}

test('one Apply uses both cards’ code, plugs the cord and moves the settings, and one Undo takes it all back', async (t) => {
  const b = await divided(t),
    x = await b.list();
  assert.deepEqual(
    x.lines.map((l) => l.do),
    ['code', 'code', 'plug', 'give'],
    JSON.stringify(x),
  );
  const mine = x.lines.find((l) => l.card === b.room);
  assert.equal(mine.what, 'It follows the hour.');
  assert.ok(mine.says.length, 'and Hetu’s own words for it');
  assert.ok(x.stamp && !x.after);
  assert.equal(b.code(b.room).version, 1, 'nothing before Apply');
  const old = b.made.turns(E)[b.room] ?? 0; // what the open page of the card goes by
  assert.deepEqual(await b.press({ do: 'apply', id: x.id, stamp: x.stamp }), { status: 200 });
  assert.equal(b.code(b.room).code, ROOM2);
  assert.equal(b.code(b.clock).code, TIMES2);
  assert.equal(b.cords().length, 2, 'the one there was, and the new one');
  assert.deepEqual(b.has(b.clock), { start: 19, end: 22 });
  const told = async (card) => (await b.api('/desk/api/talks')).story[b.code(card).id];
  for (const [card, what] of [
    [b.room, 'It follows the hour.'],
    [b.clock, 'It gives out the hour.'],
  ]) {
    const s = await told(card);
    assert.ok(!s.next && s.kept.some((k) => k.what === what && k.version === 2), 'its Story has it');
  }
  assert.equal(b.trail.filter((e) => e.do === 'code-allowed' && e.phase === 'begin').length, 2);
  assert.notEqual(b.keep(b.room, { from: 1 }, 1, old).status, 200, 'a page with the old code saves nothing over it');
  assert.equal(b.keep(b.room, { seen: 1 }, 2).status, 200);
  const done = await b.list();
  assert.ok(done.undo, JSON.stringify(done));
  assert.deepEqual(await b.press({ do: 'undo', id: done.id }), { status: 200 });
  assert.equal(b.code(b.room).code, ROOM);
  assert.equal(b.code(b.clock).code, TIMES);
  assert.equal(b.cords().length, 1);
  assert.deepEqual(b.has(b.clock), { start: 8, end: 21 });
  assert.deepEqual(b.has(b.room), { from: 19, to: 22 }, 'what it had before the new code');
  assert.ok((await told(b.room)).kept.some((k) => k.version === 3));
  assert.equal((await b.press({ do: 'undo', id: done.id })).status, 409, 'once');
});

test('code that gains a site keeps its own “Use it”, and Apply waits for that one only', async (t) => {
  const b = await divided(t, { more: { hosts: ['api.example.com'], reasons: { 'api.example.com': 'Gets the hour' } } });
  let x = await b.list();
  assert.ok(x.after && !x.stamp);
  assert.deepEqual(
    x.its.map((c) => c.card),
    [b.room],
  );
  assert.ok((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).error);
  assert.equal(b.code(b.clock).version, 1);
  const o = b.made.offered(E).find((y) => y.id === b.code(b.room).id);
  assert.equal((await b.made.takeOffer(E, o.id, { offer: o.offer, reach: o.reach })).status, 200);
  x = await b.list();
  assert.deepEqual(
    x.lines.map((l) => l.do),
    ['code', 'plug', 'give'],
  );
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
  assert.equal(b.code(b.clock).version, 2);
});

test('a change that isn’t the one from the handed-out work isn’t taken, nor one that was changed after it was shown', async (t) => {
  const b = await divided(t),
    x = await b.list(),
    a = b.code(b.room);
  const again = await b.made.suggest(
    E,
    {
      artifact: a.id,
      from_version: 1,
      code: ROOM2 + '<!-- more -->',
      changes: 'More.',
      inlets: [{ name: 'hour', type: 'number' }],
    },
    'claude-code',
  );
  assert.equal(again.status, 200, again.message);
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.equal(b.code(b.clock).version, 1, 'nothing of it');
  assert.equal(b.cords().length, 1);
  const y = await b.list();
  assert.deepEqual(
    y.its.map((c) => c.card),
    [b.room],
  );
});

test('when one part can’t be done, no code is used either', async (t) => {
  const b = await divided(t),
    x = await b.list(),
    { takeNow } = b.made;
  let n = 0;
  b.made.takeNow = (...a) => (n++ ? { status: 409, error: 'No.' } : takeNow(...a));
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.equal(n, 2);
  for (const card of [b.room, b.clock]) assert.equal(b.code(card).version, 1);
  assert.deepEqual(b.has(b.clock), { start: 8, end: 21 });
  b.made.takeNow = takeNow;
  const y = await b.list();
  assert.equal((await b.press({ do: 'apply', id: y.id, stamp: y.stamp })).status, 200, 'and it can be tried again');
});

test('two presses at once do it once, and a code changed since leaves no Undo', async (t) => {
  const b = await divided(t),
    x = await b.list(),
    press = () => b.press({ do: 'apply', id: x.id, stamp: x.stamp });
  const all = await Promise.all([press(), press()]);
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 409]);
  assert.equal(b.code(b.room).version, 2);
  const a = b.code(b.room);
  b.made.tool(E, 'artifact_update', { artifact: a.id, code: '<p>else</p>', from_version: 2 });
  const done = await b.list();
  assert.equal(done.undo, false);
  assert.equal((await b.press({ do: 'undo', id: done.id })).status, 409);
});

test('once a card of that work has read text from outside, each code keeps its own “Use it”', async (t) => {
  const b = await divided(t, {
    clockHas: { hosts: ['api.example.com'], reasons: { 'api.example.com': 'Gets the hour' } },
  }); // what it asks there gives it words of others
  const x = await b.list();
  assert.ok(x.after && !x.stamp);
  assert.equal(x.its.length, 2);
});

test('Auto allow never uses code, and says so by leaving Apply', async (t) => {
  const b = await divided(t, {
    before: (c) => c.agent.offers.allow(E, true),
  });
  const x = await b.list();
  assert.ok(x.stamp && !x.done, JSON.stringify(x));
  b.agent.offers.used(E, b.code(b.room).id);
  assert.equal(b.code(b.room).version, 1);
  assert.equal((await b.list()).id, x.id);
});
