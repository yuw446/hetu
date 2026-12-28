// Settings that go from one custom card to another with a suggestion for the board (src/custom/made-moves.js, src/agents/board-offers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatOf } from '../../src/agents/board-chat.js';
import { E, boot } from './agent-boot.js';

const OLD = '<p id="r"></p><script>hetu.save({ from: 18, to: 23, colour: "vermilion" })</script>',
  NEW = '<p id="r"></p><script>/* only draws */</script>',
  TIMES = '<p></p><script>hetu.ready.then((k) => show(k.start, k.end)); hetu.save({ start: 1, end: 2 })</script>';

async function chat(t) {
  const b = await boot(t),
    make = (name, code) => b.site.made.tool(E, 'artifact_make', { about: 'A card to test with', name, code }),
    room = make('Room', OLD),
    times = make('Evening times', TIMES),
    // As the open page of the card does it.
    keep = (card, state, version = 1) =>
      assert.equal(
        b.site.made.keep(E, card, {
          state: JSON.stringify(state),
          version,
          by: 'you',
          turn: b.site.made.turns(E)[card],
        }).status,
        200,
      ),
    has = (card) => b.site.made.card(E, card).state;
  keep(room.card, { from: 19, to: 22, colour: 'vermilion' });
  keep(times.card, { start: 8, end: 22 });
  await b.join();
  await b.offers();
  await b.write('Keep the times in one card');
  const job = await b.next(0),
    ask = (settings, more = {}) => b.use(job, 'card_suggest', { settings, why: 'One place for them.', ...more }),
    list = async () => (await b.api('/desk/api/talks')).boards,
    press = async (body) => {
      const r = await b.site.call('/desk/api/agent', { method: 'POST', body, headers: { origin: b.site.base } });
      return { status: r.status, ...(await r.json()) };
    },
    all = [{ from: room.card, to: times.card, names: { from: 'start', to: 'end' } }];
  const read = await b.use(job, 'card_read', { board: true });
  return { ...b, room, times, keep, has, job, ask, list, press, all, read };
}

test('settings move with Apply, shown beside what is there, and Undo puts them back', async (t) => {
  const b = await chat(t);
  assert.deepEqual(b.read.cards.find((c) => c.card === b.room.card).settings_it_keeps, ['from', 'to', 'colour']);
  assert.doesNotMatch(JSON.stringify(b.read), /vermilion/, 'names, and no values');
  const got = await b.ask(b.all);
  assert.deepEqual(got.it_would, [{ give: { from: 'start', to: 'end' } }]);
  assert.doesNotMatch(JSON.stringify(got), /19/);
  assert.deepEqual(b.has(b.times.card), { start: 8, end: 22 }, 'nothing before Apply');
  const [x] = await b.list();
  assert.deepEqual(x.lines[0].rows, [
    { name: 'from', as: 'start', text: '19', was: '8' },
    { name: 'to', as: 'end', text: '22', same: true },
  ]);
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
  assert.deepEqual(b.has(b.times.card), { start: 19, end: 22 });
  assert.deepEqual(b.has(b.room.card), { from: 19, to: 22, colour: 'vermilion' }, 'the old card keeps its own');
  const [done] = await b.list();
  assert.equal((await b.press({ do: 'undo', id: done.id })).status, 200);
  assert.deepEqual(b.has(b.times.card), { start: 8, end: 22 });
});

test('a value that changed since is never moved unseen', async (t) => {
  const b = await chat(t);
  await b.ask(b.all);
  const [x] = await b.list();
  b.keep(b.room.card, { from: 20, to: 22, colour: 'vermilion' });
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.deepEqual(b.has(b.times.card), { start: 8, end: 22 });
  const [y] = await b.list();
  assert.equal(y.lines[0].rows[0].text, '20');
  assert.equal((await b.press({ do: 'apply', id: y.id, stamp: y.stamp })).status, 200);
  b.keep(b.times.card, { start: 5, end: 22 });
  const undo = await b.press({ do: 'undo', id: y.id });
  assert.equal(undo.status, 409, 'a setting changed after it moved stays');
  assert.equal(b.has(b.times.card).start, 5);
});

test('they are found again after the new code saved over them, and what has no place is told', async (t) => {
  const b = await chat(t),
    { made } = b.site,
    a = made.onCard(E, b.room.card);
  const offer = await made.suggest(
    E,
    { artifact: a.id, from_version: 1, code: NEW, changes: 'Only draws.' },
    'claude-code',
  );
  assert.equal(offer.status, 200, offer.message);
  // In the chat of the board, where the code of any of its cards counts.
  const board = b.site.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === b.room.card)).id,
    { offers } = b.agent;
  await b.write('Now the settings', chatOf(board));
  const job = await b.next(1),
    read = await b.use(job, 'card_read');
  assert.deepEqual(read.cards.find((c) => c.card === b.room.card).its_new_code_drops, ['from', 'to', 'colour']);
  const got = await b.use(job, 'card_suggest', { settings: b.all });
  assert.deepEqual(got.without_a_place, [{ card: b.room.card, names: ['colour'] }], JSON.stringify(got));
  assert.match(got.next, /goes with the new code of /);
  const o = made.offered(E).find((x) => x.id === a.id);
  assert.equal((await made.takeOffer(E, a.id, { offer: o.offer, reach: o.reach })).status, 200);
  b.keep(b.room.card, { seen: true }, 2);
  const x = offers.list(E).find((y) => !y.done);
  assert.ok(x.stamp, JSON.stringify(x));
  assert.deepEqual(x.lines[0].rows[0], { name: 'from', as: 'start', text: '19', was: '8' });
  assert.equal(x.lines[0].had, true, 'it says that they’re from before the new code');
  assert.deepEqual(x.left[0].rows, [{ name: 'colour', text: '“vermilion”' }]);
  assert.equal(offers.answer(E, { do: 'apply', id: x.id, stamp: x.stamp }).status, 200);
  assert.deepEqual(b.has(b.times.card), { start: 19, end: 22 });
});

test('what can’t move is refused, and nothing moves by itself', async (t) => {
  const b = await chat(t),
    no = async (settings, why) => assert.match(JSON.stringify(await b.ask(settings)), why);
  const to = (names, more = {}) => [{ from: b.room.card, to: b.times.card, names, ...more }];
  await no(to({ from: 'begin' }), /has no “begin”/);
  await no(to({ size: 'start' }), /saved nothing by the name “size”/);
  await no(to({ colour: 'start' }), /another kind/);
  await no(to({ from: 'id' }), /tells one card from another/);
  await no(to({ from: 'start', to: 'start' }), /two go to “start”/);
  await no(to({ from: 'start' }, { value: 3 }), /reads the values itself/);
  b.site.desk.locks.set(E, [b.times.card], true);
  const at = b.talks.at(E, b.one),
    computer = b.computer;
  assert.match(
    b.agent.offers.suggest(E, at, { settings: to({ from: 'start' }) }, computer).problem,
    /sensitive|closed/,
  );
  b.site.desk.locks.set(E, [b.times.card], false);
  b.agent.offers.allow(E, true, {});
  const got = b.agent.offers.suggest(E, at, { settings: b.all }, computer);
  assert.equal(got.problem, undefined);
  assert.equal(got.applied, undefined, 'Auto allow doesn’t cover what a card saved');
  assert.deepEqual(b.has(b.times.card), { start: 8, end: 22 });
});

test('a value is whole to read, and the line says where it could go', async (t) => {
  const b = await chat(t),
    days = Array.from({ length: 30 }, (_, i) => i),
    { made, desk } = b.site;
  b.keep(b.room.card, { from: days, to: 22, colour: 'x'.repeat(21_000) });
  b.keep(b.times.card, { start: [1], end: 22, colour: '' });
  const siren = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Siren',
    code: '<p></p>',
    hosts: ['api.example.com'],
    inlets: [{ name: 'go', type: 'text' }],
  });
  assert.equal(siren.status, 200, siren.message);
  await b.ask(b.all);
  let [x] = await b.list();
  const { text, whole } = x.lines[0].rows[0];
  assert.equal(text, 'a list of 30');
  assert.deepEqual(JSON.parse(whole), days);
  assert.equal(x.lines[0].out, undefined);
  // The other card has another list of the same length: the words are the same, and the yes isn't.
  b.keep(b.times.card, { start: [2], end: 22, colour: '' });
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.match(
    JSON.stringify(await b.ask([{ from: b.room.card, to: b.times.card, names: { colour: 'colour' } }])),
    /too large/,
  );
  // To the card that asks a site itself, and to one that feeds it.
  b.keep(siren.card, { start: 1 });
  await b.ask([{ from: b.times.card, to: siren.card, names: { end: 'start' } }]);
  [x] = await b.list();
  assert.deepEqual(x.lines[0].out, { sites: ['api.example.com'], cards: [], more: 0 });
  const board = desk.list(E).find((y) => y.layout.panes.some((p) => p.id === b.times.card));
  assert.equal(
    desk.change(E, board.id, (at) => {
      at.panes.find((p) => p.id === b.times.card).ports = { in: [], out: [{ name: 'on', type: 'text' }] };
      at.cables.push({ from: b.times.card, out: 'on', to: siren.card, in: 'go' });
    }).status,
    200,
  );
  await b.ask([{ from: b.room.card, to: b.times.card, names: { to: 'end' } }]);
  [x] = await b.list();
  assert.equal(x.lines[0].out?.cards[0].card, siren.card, JSON.stringify(x));
});

test('a value found only in an older save says of when', async (t) => {
  const b = await chat(t);
  b.site.made.replace(E, b.room.card, { to: 22 }); // what it had is an older save now
  await b.ask(b.all);
  const [x] = await b.list();
  assert.equal(x.lines[0].rows[0].text, '19');
  assert.ok(x.lines[0].rows[0].at > 0);
  assert.equal(x.lines[0].rows[1].at, undefined);
});

test('a card that is Live or somebody else’s gives and gets nothing', async (t) => {
  const b = await chat(t),
    { desk } = b.site,
    at = b.talks.at(E, b.one),
    ask = () => b.agent.offers.suggest(E, at, { settings: b.all }, b.computer).problem;
  desk.locks.setLive(E, [b.times.card], true);
  assert.match(ask(), /is Live/);
  desk.locks.setLive(E, [b.times.card], false);
  assert.equal(ask(), undefined);
  const [x] = await b.list();
  desk.markGiven(E, [b.times.card]);
  assert.match(ask(), /someone else/);
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409);
  assert.deepEqual(b.has(b.times.card), { start: 8, end: 22 });
});

test('a card that came to the front since is no change', async (t) => {
  const b = await chat(t);
  await b.ask(b.all);
  const [x] = await b.list(),
    { desk } = b.site,
    board = desk.list(E).find((y) => y.layout.panes.some((p) => p.id === b.room.card));
  const moved = desk.change(E, board.id, (at) => {
    at.panes.push(
      ...at.panes.splice(
        at.panes.findIndex((p) => p.id === b.room.card),
        1,
      ),
    );
  });
  assert.equal(moved.status, 200);
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
});

test('one suggestion carries no more values than can be read before a yes', async (t) => {
  const b = await chat(t),
    big = 'x'.repeat(19_000);
  b.keep(b.room.card, { a: big, b: big, c: big, d: big });
  b.keep(b.times.card, { a: '', b: '', c: '', d: '' });
  const ask = (names) =>
    b.ask([{ from: b.room.card, to: b.times.card, names: Object.fromEntries(names.map((n) => [n, n])) }]);
  assert.match((await ask(['a', 'b', 'c', 'd'])).problem, /too much to show/);
  assert.ok((await ask(['a', 'b', 'c'])).suggested);
});
