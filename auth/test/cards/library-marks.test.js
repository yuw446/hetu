// A private or locked card keeps that through the library, and so does what a private card's words reached (src/cards/library-marks.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { MOST_SENSITIVE } from '../../src/boards/locks.js';
import { unread } from '../../src/boards/unread.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeLibrary } from '../../src/cards/library.js';
import { makePatches } from '../../src/cards/patches.js';
import { NO_TRAIL } from '../../src/system/trail.js';
import { makeMade } from '../../src/custom/made.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more }),
  cord = (from, to) => ({ from, out: 'text', to, in: 'text' });
const good = (r) => {
  assert.equal(r.status, 200, r.error || r.message);
  return r;
};
function world(panes, cables = []) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    ai = makeAi({ db, desk, keyFor: () => '', readNote: null }),
    library = makeLibrary({ db, desk, made, patches: makePatches({ db, desk }), ai });
  const save = (fn) =>
    desk.locks.during(
      () => {},
      () => {
        const b = desk.list(E)[0];
        fn(b.layout);
        return good(desk.put(E, b.id, b));
      },
    );
  const keep = (card) => good(library.save(E, { board: desk.list(E)[0].id, cards: [card], name: 'Kept' })).id;
  /** Take it out, put it on the board, and answer the new card. */
  async function take(id) {
    const r = good(await library.take(E, id));
    await save((l) => {
      l.panes.push(...r.panes);
      l.cables.push(...r.cables);
    });
    return { ...r.panes[0], marked: r.marked };
  }
  const start = () =>
    save((l) => {
      l.panes = panes;
      l.cables = cables;
    });
  return { db, desk, made, ai, library, save, keep, take, start };
}
const closed = (w, id) => unread(w.desk, E).cards.has(id),
  reached = (w, id) => w.desk.rowCards(E).has(id);

test('a private Semantic card is private when it’s taken out again, also with the first one deleted', async () => {
  const w = world([pane('ask', 'ai', { title: 'Letters' })]);
  await w.start();
  w.ai.save(E, 'ask', { ask: 'Quokkabloom' });
  w.desk.locks.set(E, ['ask'], 'private');
  const id = w.keep('ask'),
    one = await w.take(id);
  assert.deepEqual(one.marked, [one.id]);
  assert.equal(w.ai.asks(E).get(one.id), 'Quokkabloom');
  assert.ok(closed(w, one.id));
  await w.save((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'ask');
  });
  w.desk.locks.set(E, ['ask'], '');
  assert.ok(closed(w, (await w.take(id)).id), 'the copy was made of a private card');
});

test('a locked card is locked when it’s taken out, and one with no mark has none', async () => {
  const w = world([pane('ask', 'ai'), pane('open', 'ai')]);
  await w.start();
  w.desk.locks.set(E, ['ask'], 'locked');
  w.desk.locks.setLive(E, ['ask'], true);
  const locked = await w.take(w.keep('ask')),
    open = await w.take(w.keep('open'));
  assert.equal(w.desk.locks.kinds(E).get(locked.id), 'locked');
  assert.deepEqual([...w.desk.locks.marked(E)].sort(), ['ask', locked.id].sort());
  assert.deepEqual([open.marked, w.desk.locks.kinds(E).has(open.id), reached(w, open.id)], [[], false, false]);
});

test('one that was saved before its card was marked, or before marks were kept, gets what the card is now', async () => {
  const w = world([pane('ask', 'ai')]);
  await w.start();
  const id = w.keep('ask'),
    { doc } = w.db.prepare('SELECT doc FROM desk_library').get(),
    { guards, ...old } = JSON.parse(doc);
  assert.ok(guards);
  w.desk.locks.set(E, ['ask'], 'private');
  assert.ok(closed(w, (await w.take(id)).id));
  w.db.prepare('UPDATE desk_library SET doc = ?').run(JSON.stringify(old));
  assert.ok(closed(w, (await w.take(id)).id));
});

test('what a private card’s words reached stays closed through the library, until that card’s mark is off', async () => {
  const w = world([pane('note', 'note', { piece: 'abcd1234' }), pane('ask', 'ai')], [cord('note', 'ask')]);
  await w.start();
  w.desk.locks.set(E, ['note'], 'private');
  assert.ok(reached(w, 'ask'));
  const id = w.keep('ask');
  await w.save((l) => {
    l.panes = l.panes.filter((p) => p.id !== 'ask');
    l.cables = [];
  });
  const one = await w.take(id);
  assert.ok(reached(w, one.id));
  assert.deepEqual(one.marked, [], 'it has no mark of its own');
  w.desk.locks.set(E, ['note'], '');
  assert.ok(!reached(w, one.id));
});

test('an artifact made again from a private card’s code is closed too', async () => {
  const w = world([]);
  await w.start();
  const make = (code) => ({ name: 'Card', code, inlets: [], outlets: [], place: false }),
    { artifact } = good(w.made.tool(E, 'artifact_make', make('<p>Quokkabloom</p>')));
  await w.save((l) => {
    for (const id of ['a', 'twin'])
      l.panes.push(pane(id, 'made', { made: artifact, title: 'Card', ports: { in: [], out: [] } }));
  });
  w.desk.locks.set(E, ['a'], 'private');
  const id = w.keep('twin');
  // Fran changes the code since, so the kept one is no artifact's any more.
  w.db.prepare("UPDATE desk_made_versions SET code = '<p>new</p>'").run();
  const r = good(await w.library.take(E, id)),
    fresh = r.panes[0].made;
  assert.notEqual(fresh, artifact);
  assert.ok(unread(w.desk, E).artifacts.has(fresh), 'before the card is on a board');
});

test('with no room for another mark, none is taken out', async () => {
  const w = world([pane('ask', 'ai')]);
  await w.start();
  w.desk.locks.set(E, ['ask'], 'private');
  const id = w.keep('ask');
  w.desk.locks.set(
    E,
    Array.from({ length: MOST_SENSITIVE - 1 }, (_, i) => `x${i}`),
    'locked',
  );
  assert.equal((await w.library.take(E, id)).status, 400);
});

test('the page hears that a card from the library is sensitive, and it’s in the log', async (t) => {
  const told = [],
    trail = { ...NO_TRAIL, tell: (what) => told.push(what) };
  const w = await bootAuth(t, { library: true, trail, env: { ...POLICY_ENV, OWNER_EMAILS: E } });
  await w.call('/login?rd=/');
  const b = w.desk.list(E)[0];
  b.layout.panes.push(pane('t', 'timer'));
  good(w.desk.put(E, b.id, b));
  w.desk.locks.set(E, ['t'], 'private');
  const post = async (path, body) =>
    (await w.call(`/desk/api/library${path}`, { method: 'POST', body, headers: { origin: w.base } })).json();
  const { id } = await post('', { board: b.id, cards: ['t'], name: 'Timer' }),
    r = await post(`/${id}/add`, {}),
    card = r.panes[0].id;
  assert.ok(r.sensitive.cards.includes(card));
  assert.deepEqual(
    told.filter((x) => x.do === 'sensitive-on').map((x) => x.cards),
    [[card]],
  );
});
