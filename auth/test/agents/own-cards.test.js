// A change that Hetu couldn't put in at once isn't told as lost, and a chat takes off the cards it added (src/agents/own-cards.js, board-offers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeEars } from '../../src/boards/ears.js';
import { makeOwnCards } from '../../src/agents/own-cards.js';
import { E, boot } from './agent-boot.js';

const step = (tool, args) => ({ tool, args });
/** A chat whose suggestions go through by themselves. */
async function chat(t, more = {}) {
  const b = await boot(t, more);
  await b.join();
  await b.offers();
  b.agent.offers.allow(E, true);
  await b.write('Add a slider');
  const job = await b.next(0),
    { desk, made } = b.site,
    room = () => desk.list(E).find((x) => x.layout.panes.some((p) => p.id === b.one)),
    panes = (app) => room().layout.panes.filter((p) => p.app === app),
    suggest = (...board) => b.use(job, 'card_suggest', { board, why: 'You asked for it.' }),
    add = async (kind = 'slider', args = {}) => {
      const had = new Set(room().layout.panes.map((p) => p.id)),
        r = await suggest(step('board_add_card', { kind, ...args }));
      assert.ok(r.applied, r.problem);
      return room().layout.panes.find((p) => !had.has(p.id)).id;
    },
    off = (card) => suggest(step('board_remove_card', { card })),
    here = (card) => room().layout.panes.some((p) => p.id === card),
    change = (fn) => desk.change(E, room().id, fn);
  await b.use(job, 'card_read', { board: true });
  return { ...b, job, desk, made, room, panes, suggest, add, off, here, change };
}
const NOT = /a built-in card that you added in this chat, as long as Fran hasn’t changed it/;

test('a change that finds Hetu busy is tried again, and goes in once', async (t) => {
  // The trying out goes fast and the first putting in slowly.
  let n = 0;
  const b = await chat(t, { slow: () => (++n === 3 ? -1 : 60_000) });
  const r = await b.suggest(step('board_add_card', { kind: 'slider' }));
  assert.equal(r.problem, undefined);
  assert.equal(r.applied, true);
  assert.equal(b.panes('slider').length, 1);
  assert.ok(n > 3, 'it was busy once');
});

test('one that stays busy waits for Fran, and the agent hears that instead of “nothing was done”', async (t) => {
  let n = 0;
  const b = await chat(t, { slow: () => (++n > 2 ? -1 : 60_000) });
  const r = await b.suggest(step('board_add_card', { kind: 'slider' }));
  assert.equal(r.problem, undefined);
  assert.equal(r.suggested, true);
  assert.match(r.held, /waits for Fran’s Apply.*don’t suggest it again/);
  assert.equal(b.panes('slider').length, 0);
  const [waits] = (await b.api('/desk/api/talks')).boards;
  assert.deepEqual(waits.asks, { why: 'busy' });
});

test('what hears a save can go wrong without the save being called failed', () => {
  const heard = [],
    said = console.error;
  console.error = () => {};
  try {
    const ears = makeEars({ db: { exec() {} }, rules() {}, forget() {} });
    ears.onChange(() => {
      throw new Error('no');
    }, 'acts');
    ears.onChange((e) => heard.push(e), 'acts');
    assert.equal(
      ears.asOne(E, () => 7),
      7,
    );
    assert.deepEqual(heard, [E]);
  } finally {
    console.error = said;
  }
});

test('a chat takes off a card it added, and Undo brings it back', async (t) => {
  const b = await chat(t),
    card = await b.add();
  // Its own later steps, and Fran moving it, leave it the chat's.
  assert.ok(
    (await b.suggest(step('board_cords', { plug: [{ from: card, out: 'level', to: b.two, in: 'x' }] }))).applied,
  );
  const set = await b.suggest(step('board_card_look', { card, colour: 'red' }));
  assert.ok(set.applied, set.problem);
  b.change((l) =>
    Object.assign(
      l.panes.find((p) => p.id === card),
      { x: 960, y: 960 },
    ),
  );
  const r = await b.off(card);
  assert.equal(r.applied, true, r.problem);
  assert.ok(!b.here(card));
  const done = (await b.api('/desk/api/talks')).boards.find((x) => x.lines?.some((l) => l.do === 'remove')),
    undo = await b.site.call('/desk/api/agent', {
      method: 'POST',
      body: { do: 'undo', id: done.id },
      headers: { origin: b.site.base },
    });
  assert.equal(undo.status, 200, await undo.text());
  assert.ok(b.here(card));
});

test('not once Fran changed it, plugged into it, or locked it', async (t) => {
  const b = await chat(t),
    turned = await b.add(),
    plugged = await b.add(),
    locked = await b.add();
  b.change((l) => {
    l.panes.find((p) => p.id === turned).value = 0.123;
    l.cables.push({ from: plugged, out: 'level', to: b.two, in: 'x' });
  });
  b.desk.locks.set(E, [locked], true);
  for (const card of [turned, plugged]) assert.match((await b.off(card)).problem, NOT);
  assert.ok((await b.off(locked)).problem);
  // What the chat does to it afterwards doesn't make it the chat's again.
  assert.ok((await b.suggest(step('board_card_look', { card: turned, colour: 'red' }))).applied);
  assert.match((await b.off(turned)).problem, NOT);
  for (const card of [turned, plugged, locked]) assert.ok(b.here(card));
});

test('not a card that Fran or another chat added, nor through the MCP', async (t) => {
  const b = await chat(t),
    own = await b.add(),
    fran = b.made.tool(E, 'board_add_card', { kind: 'slider', board: b.room().id, author: 'claude' }).card;
  assert.match((await b.off(fran)).problem, NOT);
  const mcp = b.made.tool(E, 'board_remove_card', { board: b.room().id, card: own, author: 'claude', conn: 'agent' });
  assert.notEqual(mcp.status, 200);
  assert.match(mcp.message, /Only an artifact’s card/);
  const ownCards = b.site.access.own,
    want = { board: b.room().id, card: own };
  const may = (chat) => {
    let is;
    ownCards.during(E, chat, want.board, 'x', () => ((is = ownCards.may(E, want)), {}));
    return is;
  };
  assert.equal(may(b.one), true);
  assert.equal(may(b.two), false);
  assert.equal(ownCards.may(E, want), false);
});

test('not once something is said in its own chat', async (t) => {
  const b = await chat(t),
    card = await b.add();
  await b.write('Make this one slower', card);
  assert.match((await b.off(card)).problem, NOT);
  assert.ok(b.here(card));
});

test('a kind that keeps things elsewhere stays Fran’s to close', async (t) => {
  const b = await chat(t);
  for (const [kind, args] of [['capture'], ['note', { note: 'ab12cd34ef567890' }]])
    assert.match((await b.off(await b.add(kind, args))).problem, NOT, kind);
});

test('a Picture card is the chat’s until its prompt is changed, it’s made, or it can’t be taken off at all', () => {
  const pane = { id: 'p-1', app: 'paint', x: 0, y: 0 },
    layout = { panes: [], cables: [] },
    asks = new Map([['p-1', 'a red room']]);
  let is = { card: 'p-1', state: 'idle', answer: '', answeredAt: null, problem: '' },
    allowed = {},
    at = 1;
  const own = makeOwnCards({
      db: new DatabaseSync(':memory:'),
      desk: { list: () => [{ id: 'b', layout }] },
      words: () => allowed,
      asks: () => asks,
      state: () => ({ cards: [is] }),
      now: () => at,
    }),
    may = () => {
      let r;
      own.during(E, 'chat', 'b', 'x', () => ((r = own.may(E, { board: 'b', card: 'p-1' })), {}));
      return r;
    };
  own.during(E, 'chat', 'b', 'board_add_card', () => (layout.panes.push(pane), { status: 200, card: 'p-1' }));
  assert.equal(may(), true);
  asks.set('p-1', 'Fran’s own words');
  assert.equal(may(), false);
  asks.set('p-1', 'a red room');
  assert.equal(may(), true);
  const idle = is;
  for (const more of [{ state: 'running' }, { answer: 'pic' }, { answeredAt: 5 }, { problem: 'no' }]) {
    is = { ...idle, ...more };
    assert.equal(may(), false, JSON.stringify(more));
  }
  is = idle;
  allowed = null;
  assert.equal(may(), false);
  allowed = {};
  at += 8 * 86_400_000;
  assert.equal(may(), false, 'a week later');
});

test('a busy change goes by what Fran set for that board, also when that changes while it’s tried again', async (t) => {
  let n = 0,
    then = () => {};
  const slow = () => {
      if (++n < 3) return 60_000;
      then();
      return -1;
    },
    b = await chat(t, { slow });
  b.agent.offers.allow(E, false);
  b.rule({ may: 'yes', at: 0 });
  assert.match((await b.suggest(step('board_add_card', { kind: 'slider' }))).held, /couldn’t put this one in/);
  assert.deepEqual((await b.api('/desk/api/talks')).boards[0].asks, { why: 'busy' });
  n = 0;
  then = () => b.rule({ may: 'ask', at: 1 });
  const r = await b.suggest(step('board_add_card', { kind: 'slider' }));
  assert.equal(r.held, 'It waits for Fran’s Apply. Don’t suggest it again.');
  assert.equal(b.panes('slider').length, 0);
});
