// New code of several cards that belongs together (src/agents/together.js): one suggestion of the board's chat, also when nothing else on the board changes, and what each card says until then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatOf } from '../../src/agents/board-chat.js';
import { goesSay } from '../../desk/custom/goes-with.js';
import { E, boot, until } from './agent-boot.js';

const code = (words) => `<p>${words}</p>`;

/** Two cards whose parts were handed out and started. part(card, x): its run ends, with a change (x) or without one (null). last(): the run in the board's chat ends. */
async function handed(t) {
  const b = await boot(t),
    { made, desk } = b.site,
    make = (name) => made.tool(E, 'artifact_make', { about: name, name, code: code('old') }).card,
    one = make('Channels'),
    two = make('Lamplight screen'),
    board = desk.list(E).find((x) => x.layout.panes.some((p) => p.id === one)).id,
    own = chatOf(board),
    now = (card) => made.get(E, made.onCard(E, card).id),
    end = (job, text) => b.say(job, { text, new: true }, { done: true, tokens: { in: 1, out: 1 } }),
    press = async (body) => {
      const r = await b.site.call('/desk/api/agent', { method: 'POST', body, headers: { origin: b.site.base } });
      return { status: r.status, ...(await r.json()) };
    },
    talks = () => b.api('/desk/api/talks'),
    list = async () => (await talks()).boards.find((x) => x.card === own),
    goes = async (card) => (await b.api('/desk/api/changes')).offered.find((o) => o.id === now(card).id)?.goes;
  await b.join();
  await b.offers();
  await b.write('Show the mouse’s wave on the screen', own);
  const first = await b.next(0);
  await b.use(first, 'card_read');
  await b.use(first, 'card_suggest', {
    give: [
      { card: one, part: 'Give out the wave.' },
      { card: two, part: 'Draw it.' },
    ],
    why: 'Both need new code.',
  });
  await end(first, 'Two cards would change.');
  const share = await until(async () => (await talks()).shares.find((x) => x.stamp));
  await press({ do: 'start', id: share.id, stamp: share.stamp });
  const jobs = [await b.next(1), await b.next(2)],
    jobOf = (card) => jobs.find((j) => j.request.words.includes(card === one ? 'Give out the wave' : 'Draw it'));
  const part = async (card, x) => {
    const job = jobOf(card);
    await b.use(job, 'card_read');
    if (x) {
      const r = await b.use(job, 'card_suggest', { code: code('new'), changes: 'New.', ...x });
      assert.ok(r.suggested, JSON.stringify(r));
    }
    await end(job, 'Done.');
  };
  const last = async (does = async () => {}) => {
    const job = await b.next(3);
    await b.use(job, 'card_read');
    await does(job);
    await end(job, 'All ready.');
  };
  return { ...b, made, one, two, board, own, now, end, press, list, goes, part, last, jobOf };
}

test('with no cord to change, both codes are still one suggestion, used and undone as one', async (t) => {
  const b = await handed(t);
  await b.part(b.one, {});
  let g = await until(() => b.goes(b.one));
  assert.deepEqual(
    g.with.map((x) => [x.name, x.is]),
    [['Lamplight screen', 'making']],
  );
  assert.ok(!g.all && !(await b.list()), 'nothing to apply while a part is being made');
  await b.part(b.two, {});
  await b.next(3);
  g = await b.goes(b.one);
  assert.ok(g.look && !g.all, 'nor while the board’s agent looks at how they fit');
  await b.last();
  const x = await until(() => b.list());
  assert.deepEqual(
    x.lines.map((l) => [l.do, l.name]),
    [
      ['code', 'Channels'],
      ['code', 'Lamplight screen'],
    ],
  );
  g = await b.goes(b.two);
  assert.equal(g.all.stamp, x.stamp, 'a card’s “Use both” stands for the same');
  assert.equal(goesSay(g).use, 'Use both');
  assert.equal((await b.press({ do: 'apply', id: g.all.id, stamp: g.all.stamp })).status, 200);
  for (const card of [b.one, b.two]) assert.equal(b.now(card).version, 2);
  assert.ok(!(await b.goes(b.one)));
  assert.equal((await b.press({ do: 'undo', id: x.id })).status, 200);
  for (const card of [b.one, b.two]) assert.equal(b.now(card).code, code('old'));
});

test('Cancel leaves all of it, so no card goes on asking', async (t) => {
  const b = await handed(t);
  await b.part(b.one, {});
  await b.part(b.two, {});
  await b.last();
  const x = await until(() => b.list());
  assert.equal((await b.press({ do: 'cancel', id: x.id })).status, 200);
  assert.deepEqual(b.made.offered(E), []);
  assert.equal(b.now(b.one).version, 1);
  assert.ok(!(await b.list()));
});

test('one that’s used by itself says so on the other, and one that’s left ends the suggestion', async (t) => {
  for (const [does, is, waits] of [
    ['takeOffer', 'used', true],
    ['leaveOffer', 'left', false],
  ]) {
    const b = await handed(t);
    await b.part(b.one, {});
    await b.part(b.two, {});
    await b.last();
    await until(() => b.list());
    const o = b.made.offered(E).find((x) => x.id === b.now(b.one).id);
    assert.equal((await b.made[does](E, o.id, { offer: o.offer, reach: o.reach })).status, 200);
    const g = await b.goes(b.two);
    assert.deepEqual(
      g.with.map((x) => x.is),
      [is],
    );
    assert.ok(!g.all);
    assert.equal(!!(await b.list()), waits);
  }
});

test('a part that failed: no suggestion for the rest, and the card says that it may not work by itself', async (t) => {
  const b = await handed(t);
  await b.part(b.one, {});
  await b.say(b.jobOf(b.two), null, { done: true, error: 'failed' });
  await b.last();
  const g = await until(async () => ((x) => (x && !x.look ? x : null))(await b.goes(b.one)));
  assert.equal(g.with[0].is, 'failed');
  assert.match(goesSay(g).says.join(' '), /“Lamplight screen”, wasn’t finished, so this may not work by itself/);
  assert.ok(!(await b.list()));
});

test('a part that needed no new code: the other is a change like any', async (t) => {
  const b = await handed(t);
  await b.part(b.one, {});
  await b.part(b.two, null);
  await b.last();
  await until(async () => !(await b.goes(b.one)));
  assert.ok(!(await b.list()));
  assert.equal(b.made.offered(E).length, 1);
});

test('code that asks a new site is used by itself first, and the rest waits for it', async (t) => {
  const b = await handed(t);
  await b.part(b.one, { hosts: ['api.example.com'], reasons: { 'api.example.com': 'Gets the wave' } });
  await b.part(b.two, {});
  await b.last();
  const x = await until(() => b.list());
  assert.ok(x.after && !x.stamp);
  assert.deepEqual(
    x.its.map((c) => c.card),
    [b.one],
  );
  const g = await b.goes(b.two);
  assert.ok(!g.all.stamp);
  assert.ok(!goesSay(g).use);
});

test('a part that joins Hetu’s changes with the owner’s is only taken in its own window, never with the others', async (t) => {
  const b = await handed(t),
    check = b.made.own.joinCheck;
  b.made.own.joinCheck = (e, id, next) => (id === b.two ? { joins: 'mine hetus' } : check(e, id, next));
  await b.part(b.one, {});
  await b.part(b.two, {});
  await b.last();
  const g = await until(async () => ((x) => (x && !x.look ? x : null))(await b.goes(b.one)));
  assert.equal(g.with[0].is, 'ready');
  assert.ok(!g.all && !goesSay(g).use);
  assert.ok(!(await b.list()));
});

test('what the board’s agent suggests brings along the code of both, also when it names neither', async (t) => {
  const b = await handed(t);
  await b.part(b.one, { outlets: [{ name: 'wave', type: 'number' }] });
  await b.part(b.two, {});
  await b.last(async (job) => {
    const r = await b.use(job, 'card_suggest', {
      board: [{ tool: 'board_add_card', args: { kind: 'slider' } }],
      why: 'It sets how high the wave is.',
    });
    assert.ok(r.suggested, JSON.stringify(r));
  });
  const x = await until(() => b.list());
  assert.deepEqual(
    x.lines.map((l) => l.do),
    ['code', 'code', 'add'],
  );
  assert.ok((await b.goes(b.two)).all.more);
  assert.equal((await b.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
  for (const card of [b.one, b.two]) assert.equal(b.now(card).version, 2);
});

/** A card's own chat: its run changes that card, moves on along the cord, and changes the next. cord: whether there is one still when it ends. */
async function moved(t, { hosts = null, cut = false, second = true, fails = false } = {}) {
  const b = await boot(t),
    { made, desk } = b.site,
    tool = (name, args) => made.tool(E, name, args),
    one = tool('artifact_make', {
      ...{ about: 'c', name: 'Channels', code: code('old') },
      outlets: [{ name: 'wave', type: 'number' }],
    }).card,
    two = tool('artifact_make', {
      ...{ about: 's', name: 'Lamplight screen', code: code('old') },
      inlets: [{ name: 'wave', type: 'number' }],
    }).card,
    board = desk.list(E).find((x) => x.layout.panes.some((p) => p.id === one)).id,
    cord = { from: one, out: 'wave', to: two, in: 'wave' },
    plug = tool('board_cords', { board, plug: [cord] }),
    now = (card) => made.get(E, made.onCard(E, card).id),
    goes = (card) => b.api('/desk/api/changes').then((x) => x.offered.find((o) => o.id === now(card).id)?.goes),
    list = () => b.api('/desk/api/talks').then((x) => x.boards.find((y) => y.card === two)),
    press = async (body) =>
      (await b.site.call('/desk/api/agent', { method: 'POST', body, headers: { origin: b.site.base } })).status;
  assert.equal(plug.status, 200, plug.message);
  await b.join();
  await b.offers();
  await b.write('Let the wave show on the screen', one);
  const job = await b.next(0);
  await b.use(job, 'card_read');
  const first = await b.use(job, 'card_suggest', {
    code: code('new'),
    changes: 'New.',
    ...(hosts ? { hosts, reasons: { [hosts[0]]: 'Gets it' } } : {}),
  });
  assert.ok(first.suggested, JSON.stringify(first));
  assert.ok(!(await goes(one)), 'nothing is known of another part yet');
  const went = await b.use(job, 'card_suggest', { move_to: two, found: 'It has to draw it too.' });
  assert.equal(went.moved_to, two, JSON.stringify(went));
  assert.equal((await goes(one)).with[0].is, 'making');
  if (second) {
    await b.use(job, 'card_read');
    const r = await b.use(job, 'card_suggest', { code: code('new'), changes: 'New.' });
    assert.ok(r.suggested, JSON.stringify(r));
  }
  if (cut) tool('board_cords', { board, unplug: [cord] });
  if (fails) await b.say(job, null, { done: true, error: 'failed' });
  else await b.say(job, { text: 'Both.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  await until(async () => !b.site.made.offered(E).length || (await goes(one))?.with[0].is !== 'making');
  return { ...b, made, one, two, now, goes, list, press };
}

test('from a card’s own chat: what one message changed on two joined cards is one press, and one Undo', async (t) => {
  const b = await moved(t),
    x = await until(() => b.list()),
    g = await b.goes(b.one);
  assert.equal(x.lines.length, 2);
  assert.deepEqual([g.all.id, g.all.stamp, g.all.card], [x.id, x.stamp, b.two]);
  assert.equal(await b.press({ do: 'apply', id: x.id, stamp: x.stamp }), 200);
  for (const card of [b.one, b.two]) assert.equal(b.now(card).version, 2);
  assert.equal(await b.press({ do: 'undo', id: x.id }), 200);
  for (const card of [b.one, b.two]) assert.equal(b.now(card).code, code('old'));
});

test('each keeps its own press when the cards aren’t joined any more, and still says that they go together', async (t) => {
  const b = await moved(t, { cut: true }),
    g = await b.goes(b.one);
  assert.ok(!(await b.list()));
  assert.equal(g.with[0].is, 'ready');
  assert.ok(!g.all);
});

test('a part that asks a new site is used by itself first, also from a card’s own chat', async (t) => {
  const b = await moved(t, { hosts: ['api.example.com'] }),
    x = await b.list();
  assert.ok(!x?.stamp);
});

test('the next card needed nothing: a change like any. Its run failed: the first says what’s missing', async (t) => {
  const none = await moved(t, { second: false });
  assert.ok(!(await none.goes(none.one)) && !(await none.list()));
  const b = await moved(t, { second: false, fails: true });
  assert.equal((await b.goes(b.one)).with[0].is, 'failed');
});
