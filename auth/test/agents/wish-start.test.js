// "Make it" at a planted wish (src/agents/wish-card.js): a new card, its chat, and what Claude Code hears and may read there. Planting itself is in wish-plant.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E, until } from './agent-boot.js';
import { flowing } from '../../desk/boards/layers.js';
import { EMPTY } from '../../src/agents/new-card.js';

const CODE = '<p id="x">sunset</p>';
async function ready(t, how) {
  const d = await boot(t, how);
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one));
  let n = 0;
  const press = (body) =>
    d.api('/desk/api/wishes/start', 'POST', { board: board().id, press: `press-000${n++}`, ...body });
  /** The new card for a wish: planted, asked for by Claude Code, which ends its run there, and made with the owner's press. job: the run in the card's chat. */
  const start = async (body, making = {}) => {
    const i = d.jobs.length,
      { chat, ...no } = await press(body);
    if (!chat) return no;
    const job = await d.next(i);
    await d.use(job, 'card_read');
    const asked = await d.use(job, 'card_suggest', {
      new_card: { name: 'Something new', why: 'Nothing that is there does this.' },
    });
    assert.ok(asked.suggested, JSON.stringify(asked));
    await d.say(job, { text: 'It takes a new card.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
    await until(async () => (await d.chat(chat)).length === 2);
    const { spots } = await d.api('/desk/api/wishes'),
      r = await press({ spot: chat, do: 'make', wants: spots.find((s) => s.id === chat).wants.id, ...making });
    return { ...r, chat, job: r.card ? await d.next(i + 1) : null };
  };
  const pane = (id) => board().layout.panes.find((p) => p.id === id);
  return { ...d, board, press, start, pane };
}

test('a wish in an empty place starts Claude Code in a new card’s chat, and what it makes waits for Use it', async (t) => {
  const d = await ready(t),
    before = structuredClone(d.board().layout),
    r = await d.start({ place: { x: 2000, y: 1000 }, text: 'A card that dims at sunset' });
  assert.ok(r.card, JSON.stringify(r));
  assert.deepEqual(
    r.wishes.filter((w) => !w.place.card),
    [],
  );
  const p = d.pane(r.card);
  assert.equal(p.app, 'made');
  assert.ok(Math.abs(p.x + p.w / 2 - 2000) < 300 && Math.abs(p.y + p.h / 2 - 1000) < 300);
  assert.deepEqual(d.board().layout.cables, before.cables, 'no cord is touched');
  assert.equal(d.site.made.get(E, p.made).code, EMPTY);
  assert.deepEqual(await d.chat(r.card), ['A card that dims at sunset']);
  const { job } = r,
    { words, system } = job.request;
  assert.match(words, /^Fran wrote:\nA card that dims at sunset\n/);
  assert.match(words, /"new_card":\{"wished_for_in":"an empty place"\}/);
  assert.match(system, /new_card in the data/);
  assert.ok(system.length < 8000);
  // The rest of the board can be read, though nothing is plugged in.
  const read = await d.use(job, 'card_read');
  assert.deepEqual(
    read.connected.map((c) => [c.card, c.is]).sort(),
    [
      [d.one, 'on the same board'],
      [d.two, 'on the same board'],
    ].sort(),
  );
  assert.match((await d.use(job, 'card_read', { card: d.one })).code, /v1/);
  assert.equal((await d.use(job, 'card_read', { docs: 'start' })).title, 'Your first card');
  assert.ok((await d.use(job, 'card_read', { docs: '' })).pages.length > 20);
  assert.ok((await d.use(job, 'card_suggest', { move_to: d.one, found: 'There.' })).wrong, 'the work stays here');
  const got = await d.use(job, 'card_suggest', {
    code: CODE,
    name: 'Sunset',
    about: 'Dims at sunset',
    outlets: [{ name: 'light', type: 'number' }],
    changes: 'It dims at sunset.',
  });
  assert.ok(got.suggested, JSON.stringify(got));
  assert.equal(d.site.made.get(E, p.made).code, EMPTY, 'nothing changes before the press');
  const offer = d.site.made.offered(E).find((o) => o.id === p.made);
  const took = await d.site.made.takeOffer(E, p.made, { offer: offer.offer, reach: offer.reach });
  assert.equal(took.status, 200, JSON.stringify(took));
  assert.equal(d.site.made.get(E, p.made).name, 'Sunset');
  // From now on it's a card like any other.
  const later = await d.use(job, 'card_read');
  assert.equal(later.new_card, undefined);
  assert.equal(later.connected, undefined);
});

test('a wish on a cord says which, lands between its cards, and one that waited goes', async (t) => {
  const d = await ready(t),
    cord = { from: d.one, out: 'out', to: d.two, in: 'x' },
    left = await d.api('/desk/api/wishes', 'POST', {
      board: d.board().id,
      place: { x: 0, y: 0, cord },
      text: 'Slower',
    });
  assert.deepEqual(left.maker, { on: 'Fran’s Mac', there: 'on' });
  const [w] = left.wishes;
  assert.match((await d.start({ id: w.id, stamp: 'x' })).error, /changed meanwhile/);
  assert.match((await d.start({ id: w.id, stamp: w.stamp, board: 'other' })).error, /changed meanwhile/);
  const r = await d.start({ id: w.id, stamp: w.stamp, text: 'Something else' });
  assert.ok(r.card, JSON.stringify(r));
  assert.deepEqual(
    r.wishes.filter((w) => !w.place.card),
    [],
  );
  assert.deepEqual(await d.chat(r.card), ['Slower'], 'the words that were kept, not those sent along');
  const { job } = r,
    data = JSON.parse(job.request.words.split('follow):\n')[1]);
  const { about, ...said } = data.new_card.in_a_cord;
  assert.deepEqual(said, { type: 'number', from: d.one, its_outlet: 'out', to: d.two, its_inlet: 'x' });
  assert.match(about, /plugged in there already, by "in" and "out"/);
  assert.deepEqual(
    data.connected.slice(0, 2).map((c) => c.card),
    [d.one, d.two],
  );
  assert.deepEqual(d.board().layout.cables, [
    { from: d.one, out: 'out', to: r.card, in: 'in' },
    { from: r.card, out: 'out', to: d.two, in: 'x' },
  ]);
  assert.equal(d.pane(r.card).off, true);
  assert.deepEqual(
    flowing(d.board().layout).cables.filter((c) => c.to === d.two),
    [cord],
    'what the cord carried goes straight on',
  );
});

/** A wish on the cord between the two cards, made now: { card, made, job, suggest(sockets), use(), cables() }. */
async function onCord(t, before = () => {}) {
  const d = await ready(t),
    cord = { from: d.one, out: 'out', to: d.two, in: 'x' };
  await before(d);
  const r = await d.start({ place: { x: 0, y: 0, cord }, text: 'Slower' }),
    { card, error } = r;
  assert.ok(card, error);
  const { made } = d.pane(card),
    { job } = r;
  await d.use(job, 'card_read');
  return {
    ...{ ...d, d, cord, card, made, job },
    cables: () =>
      d
        .board()
        .layout.cables.map((c) => `${c.from}.${c.out} ${c.to}.${c.in}`)
        .sort(),
    suggest: (sockets) => d.use(job, 'card_suggest', { code: CODE, changes: 'It slows it down.', ...sockets }),
    use: async () => {
      const o = d.site.made.offered(E).find((x) => x.id === made),
        r = await d.site.made.takeOffer(E, made, { offer: o.offer, reach: o.reach });
      assert.equal(r.status, 200, JSON.stringify(r));
      return o;
    },
  };
}
const num = (name) => ({ name, type: 'number' });

test('its first code takes over the cords, whatever its sockets are called, and going back passes it by again', async (t) => {
  const d = await onCord(t),
    was = d.cables();
  const got = await d.suggest({ inlets: [num('depth'), num('speed')], outlets: [num('slow')] });
  assert.match(got.its_cord, /Hetu plugs it into the cord/);
  assert.match(got.next, /nothing is plugged into: speed\./, 'only what Hetu doesn’t plug in');
  assert.deepEqual(d.cables(), was, 'nothing before the press');
  const o = await d.use();
  assert.ok(!o.says.some((x) => /come out/.test(x)), o.says.join());
  assert.deepEqual(d.cables(), [`${d.one}.out ${d.card}.depth`, `${d.card}.slow ${d.two}.x`].sort());
  assert.equal(d.pane(d.card).off, undefined, 'it’s no longer passed by');
  const back = await d.site.made.backTo(E, d.made, 1, 2);
  assert.equal(back.status, 200, JSON.stringify(back));
  assert.deepEqual(d.cables(), was);
  assert.equal(d.pane(d.card).off, true);
});

test('code that only takes in listens along, and code that doesn’t fit leaves the old cord whole', async (t) => {
  await t.test('listens', async (t) => {
    const d = await onCord(t);
    assert.match((await d.suggest({ inlets: [num('level')], outlets: [] })).its_cord, /the cord itself stays whole/);
    await d.use();
    assert.deepEqual(d.cables(), [`${d.one}.out ${d.card}.level`, `${d.one}.out ${d.two}.x`].sort());
  });
  await t.test('beside', async (t) => {
    const d = await onCord(t),
      text = { name: 'words', type: 'text' };
    assert.match((await d.suggest({ inlets: [text], outlets: [text] })).its_cord, /stands beside it/);
    await d.use();
    assert.deepEqual(d.cables(), [`${d.one}.out ${d.two}.x`]);
    assert.equal(d.pane(d.card).off, undefined);
  });
});

test('a cord that nothing can go past stays whole until there’s code, and then waits for Start as an agent’s does', async (t) => {
  const text = (name) => ({ name, type: 'text' });
  const d = await onCord(t, (d) => {
    const b = d.board(),
      layout = structuredClone(b.layout);
    layout.panes.push({ id: 'ask', app: 'ai', x: 0, y: 1500, w: 320, h: 320 });
    layout.deck.push('ask');
    assert.equal(d.site.desk.put(E, b.id, { ...b, layout }).status, 200);
    const up = d.site.made.tool(E, 'artifact_update', {
      ...{ artifact: d.pane(d.one).made, from_version: 1, outlets: [num('out'), text('words')] },
    });
    assert.equal(up.status, 200, up.message);
    const r = d.site.made.tool(E, 'board_cords', {
      board: b.id,
      plug: [{ from: d.one, out: 'words', to: 'ask', in: 'text' }],
    });
    assert.equal(r.status, 200, r.message);
  });
  assert.equal(d.pane(d.card).off, true, 'the number cord is as before');
  const cord = { from: d.one, out: 'words', to: 'ask', in: 'text' },
    r = await d.start({ place: { x: 0, y: 0, cord }, text: 'Shorter' });
  assert.ok(r.card, r.error);
  assert.ok(d.cables().includes(`${d.one}.words ask.text`), 'the AI goes on getting its words');
  assert.equal(d.site.made.get(E, d.pane(r.card).made).code, EMPTY);
  const id = d.pane(r.card).made,
    up = d.site.made.tool(E, 'artifact_update', {
      ...{ artifact: id, from_version: 1, code: CODE, inlets: [text('in')], outlets: [text('short')] },
    });
  assert.equal(up.status, 200, up.message);
  assert.ok(!d.cables().includes(`${d.one}.words ask.text`));
  assert.ok(d.cables().includes(`${d.one}.words ${r.card}.in`) && d.cables().includes(`${r.card}.short ask.text`));
  assert.equal(d.pane('ask').wait, true);
});

test('when the chat can’t begin, the cord is as it was', async (t) => {
  const d = await ready(t),
    was = structuredClone(d.board().layout.cables),
    act = d.talks.act;
  d.talks.act = () => ({ status: 400, error: 'The chat is full.' });
  const r = await d.press({ place: { x: 0, y: 0, cord: was[0] }, text: 'x' });
  d.talks.act = act;
  assert.match(r.error, /chat is full/);
  assert.deepEqual(d.board().layout.cables, was);
});

test('what can’t begin leaves the board, the wish and the artifacts as they were', async (t) => {
  const d = await ready(t),
    had = d.site.made.list(E).length,
    cards = d.board().layout.panes.length;
  const none = async (r, why) => {
    assert.match(r.error || '', why);
    assert.equal(d.board().layout.panes.length, cards);
    assert.equal(d.site.made.list(E).length, had);
  };
  await none(await d.press({ place: { x: 0, y: 0 }, text: ' ' }), /Write what/);
  await none(await d.press({ place: { x: 0, y: 0, card: d.one }, text: 'x' }), /that card’s chat/);
  await none(await d.press({ board: 'nope', place: { x: 0, y: 0 }, text: 'x' }), /isn’t there/);
  await none(await d.press({ id: 'wish-000000000000' }), /isn’t there/);
  const act = d.talks.act;
  d.talks.act = () => ({ status: 400, error: 'The chat is full.' });
  await none(await d.press({ place: { x: 0, y: 0 }, text: 'x' }), /chat is full/);
  d.talks.act = act;
  const { wishes } = await d.api('/desk/api/wishes', 'POST', { board: d.board().id, place: { x: 0, y: 0 }, text: 'x' }),
    { id, stamp } = wishes[0];
  const two = await Promise.all([1, 2].map(() => d.press({ id, stamp })));
  assert.equal(two.filter((r) => r.chat).length, 1, 'a wish that’s pressed twice is planted once');
});

test('a closed card on the board stays closed, and so do its sockets', async (t) => {
  const d = await ready(t),
    cord = { from: d.one, out: 'out', to: d.two, in: 'x' };
  d.site.desk.locks.set(E, [d.two], true);
  const r = await d.start({ place: { x: 0, y: 0, cord }, text: 'x' });
  assert.ok(r.card, JSON.stringify(r));
  const { job } = r,
    shut = (await d.use(job, 'card_read')).connected.find((c) => c.card === d.two);
  assert.equal(shut.closed, true);
  assert.equal(shut.name, undefined);
  assert.ok((await d.use(job, 'card_read', { card: d.two })).wrong);
  assert.doesNotMatch(job.request.words, /"in":"x"/, 'nor what its socket is called');
  assert.deepEqual(d.board().layout.cables, [cord], 'a marked card’s cords change only after a check');
});

test('without Claude Code on a computer there’s nothing to press', async (t) => {
  const d = await boot(t);
  assert.equal((await d.api('/desk/api/wishes')).maker, undefined);
  const b = d.site.desk.list(E)[0];
  assert.match(
    (
      await d.api('/desk/api/wishes/start', 'POST', {
        board: b.id,
        place: { x: 0, y: 0 },
        text: 'x',
        press: 'press-0000',
      })
    ).error,
    /switched on/,
  );
});

test('the same press makes one card, and a locked board or a page in Safe mode none', async (t) => {
  const d = await ready(t),
    a = { place: { x: 0, y: 0 }, text: 'x' },
    cards = () => d.board().layout.panes.length,
    had = cards(),
    one = await d.start(a, { press: 'the-same-one' });
  assert.equal((await d.press({ spot: one.chat, do: 'make', press: 'the-same-one' })).card, one.card);
  assert.equal(cards(), had + 1);
  assert.match((await d.press({ ...a, press: '' })).error, /Press again/);
  assert.match((await d.press({ ...a, safe: true })).error, /Safe mode/);
  assert.match((await d.start(a, { safe: true })).error, /Safe mode/);
  const settings = d.site.desk.settings;
  d.site.desk.settings = (e) => ({ ...settings(e), locked: [d.board().id] });
  assert.match((await d.press(a)).error, /locked/);
  assert.equal(cards(), had + 1);
});

test('which cards it read is kept, and said with its change and its code', async (t) => {
  const d = await ready(t),
    { card, job } = await d.start({ place: { x: 0, y: 0 }, text: 'x' }),
    { made } = d.pane(card);
  const offer = async () => (await d.api('/desk/api/changes')).offered.find((o) => o.id === made);
  await d.use(job, 'card_read');
  await d.use(job, 'card_suggest', { code: CODE, changes: 'x' });
  assert.equal((await offer()).read, undefined, 'the list of names alone isn’t reading them');
  await d.use(job, 'card_read', { card: d.one });
  await d.use(job, 'card_suggest', { code: `${CODE} `, changes: 'x' });
  const o = await offer();
  assert.deepEqual(o.read, [d.one]);
  await d.site.made.takeOffer(E, made, { offer: o.offer, reach: o.reach });
  assert.deepEqual((await d.api(`/desk/api/made/${made}`)).read, [d.one]);
  assert.ok((await d.use(job, 'card_read', { card: d.two })).wrong, 'the rest of the board is shut from now on');
  const back = await d.site.made.use(
    E,
    'artifact_update',
    { artifact: made, restore_version: 1, from_version: 2 },
    'you',
  );
  assert.equal(back.status, 200, JSON.stringify(back));
  assert.equal(d.site.made.get(E, made).code, EMPTY);
  assert.ok((await d.use(job, 'card_read', { card: d.two })).wrong, 'going back to the empty code doesn’t open it');
});

test('on another board, or once it’s closed, the reading is over for good', async (t) => {
  const { DatabaseSync } = await import('node:sqlite'),
    { makeNewCards } = await import('../../src/agents/new-card.js');
  const own = { id: 'm', version: 1, code: EMPTY },
    now = { board: 'b', closed: false, own };
  for (const other of [{ board: 'c' }, { closed: true }, { own: { ...own, version: 3 } }, { own: null }]) {
    const fresh = makeNewCards(new DatabaseSync(':memory:'));
    fresh.put(E, 'p', { board: 'b', made: 'm', place: { x: 1, y: 2 } });
    assert.deepEqual(fresh.of(E, 'p', now), { x: 1, y: 2 });
    fresh.looked(E, 'p', ['q', 'p']);
    assert.equal(fresh.of(E, 'p', { ...now, ...other }), null);
    assert.equal(fresh.of(E, 'p', now), null, JSON.stringify(other));
    assert.deepEqual(fresh.readFor(E, 'm'), { read: ['q'] }, 'what it read is still said');
  }
});

test('on a board from someone else’s file nothing goes on from a run', async (t) => {
  const d = await ready(t),
    after = async (n) => {
      const i = d.jobs.length,
        { card, job } = await d.start({ place: { x: 0, y: n * 2000 }, text: 'x' });
      await d.say(job, { text: 'Hello' }, { done: true, tokens: { in: 1, out: 1 } });
      await d.write('And now?', card);
      return (await d.next(i + 2)).request.fresh;
    };
  assert.equal(await after(0), false, 'on a board of one’s own the talk goes on');
  d.site.db.prepare('INSERT INTO desk_given (email, id) VALUES (?, ?)').run(E, d.board().id);
  assert.equal(await after(1), true);
});

test('with Auto allow too, a new card’s first code waits for Use it, and its chat changes nothing on the board', async (t) => {
  const d = await ready(t);
  d.agent.offers.allow(E, true);
  const r = await d.start({ place: { x: 2000, y: 1000 }, text: 'A card that dims at sunset' }),
    { job } = r,
    was = structuredClone(d.board().layout.cables);
  await d.use(job, 'card_read', { board: true });
  const cut = { tool: 'board_cords', args: { unplug: [{ from: d.one, out: 'out', to: d.two, in: 'x' }] } };
  assert.match((await d.use(job, 'card_suggest', { board: [cut] })).problem, /new and still empty/);
  assert.deepEqual(d.board().layout.cables, was);
  await d.use(job, 'card_read');
  assert.ok((await d.use(job, 'card_suggest', { code: CODE, changes: 'It dims.' })).suggested);
  assert.equal(d.site.made.get(E, d.pane(r.card).made).code, EMPTY, 'the code waits all the same');
  // From then on a change to the board can go with that code, and waits for it.
  const got = await d.use(job, 'card_suggest', { board: [cut] });
  assert.match(got.next ?? got.problem, /goes with the new code of /);
  assert.deepEqual(d.board().layout.cables, was);
});
