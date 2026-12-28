// Older content of a custom card for an agent (src/agents/histories.js, save-reads.js, boards/opened-again.js): only with a yes, for one card, one agent and up to a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';
import { NO_TRAIL } from '../../src/system/trail.js';
import { A_DAY } from '../../src/agents/save-reads.js';

const E = 'fran@example.com',
  ADMIN = 'a'.repeat(40),
  MIN = 60_000,
  HOUR = 60 * MIN;

async function world(t, { yes = false } = {}) {
  const log = [];
  const w = await bootAuth(t, {
    adminToken: ADMIN,
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    trail: { ...NO_TRAIL, act: (x) => (log.push(x), '1'), tell: (x) => void log.push(x) },
  });
  await w.call('/login?rd=/');
  for (let i = 0; i < 2; i++) w.auth._testGrant(E, 'hetu', GRAPH);
  const [a, b] = w.auth.connections(E).map((c) => c.conn),
    board = w.made.tool(E, 'board_make', { name: 'Saves' }).board_id,
    make = async (name) =>
      (await w.made.tool(E, 'artifact_make', { name, code: `<p>${name}</p>`, about: 'x', board })).card,
    card = await make('Layout'),
    other = await make('Other'),
    artOf = (id) =>
      w.desk
        .look(E)
        .flatMap((x) => x.layout.panes)
        .find((p) => p.id === id).made;
  let n = 0;
  /** An older save, as card-saves.js keeps it. */
  const save = (state, at, { on = card, made = artOf(on), row = 0 } = {}) => {
    if (row) w.db.prepare('DELETE FROM desk_made_data WHERE card = ? AND n = ?').run(on, row);
    const id = row || ++n,
      doc = gzipSync(JSON.stringify(state));
    w.db
      .prepare(
        'INSERT INTO desk_made_data (email, card, n, at, since, by, made, code, hash, size, doc) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(E, on, id, at, at, 'you', made, 1, `h${id}${at}`, doc.length, doc);
    return id;
  };
  const get = async (args, by = a) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tool: 'card_saves',
        args: { card, ...args },
        from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: by },
      }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const answer = (say = true) => w.asks.answer(E, { id: w.asks.list(E)[0].id, yes: say });
  const x = { ...w, a, b, board, card, other, artOf, save, get, answer, log };
  if (yes) {
    x.first = save({ words: 'first pears' }, Date.now() - HOUR);
    assert.equal((await get({ ask: true, why: 'to find “it”' })).waiting, true);
    assert.equal(answer().status, 200);
  }
  return x;
}
const none = (r) => {
  assert.notEqual(r.status, 200, JSON.stringify(r));
  assert.doesNotMatch(JSON.stringify(r), /pears/);
  return r.message;
};

test('without a yes an agent hears only that it can ask, whatever the card has', async (t) => {
  const w = await world(t),
    before = none(await w.get({}));
  w.save({ words: 'secret pears' }, Date.now() - HOUR);
  assert.equal(none(await w.get({})), before);
  assert.equal(none(await w.get({ version: 1 })), before);
  assert.match(before, /ask: true/);
});

test('a yes gives the list and one version, as data, and says who read it but never what', async (t) => {
  const w = await world(t);
  w.save({ words: 'first pears', apiKey: 'hunter2hunter2' }, Date.now() - HOUR);
  await w.get({ ask: true, why: 'to “find” it' });
  const [q] = w.asks.list(E);
  assert.equal(q.asks, 'Let this AI read what “Layout” had in it before?');
  assert.match(q.does, /1 older version\./);
  assert.equal(q.why, 'to find it');
  assert.ok(Math.abs(q.up_to - Date.now()) < 5000);
  assert.equal(w.asks.fresh(E, q.id), false, 'a press is enough');
  assert.equal(w.answer().status, 200);
  const list = await w.get({});
  assert.deepEqual(
    list.versions.map((v) => [v.version, v.saved]),
    [[1, 'after Fran used the card']],
  );
  assert.equal(list.newer, undefined);
  assert.deepEqual(w.outside.asked, [], 'the list holds nobody’s words');
  const one = await w.get({ version: 1 });
  assert.equal(one.status, 200, JSON.stringify(one));
  assert.match(one.text, /first pears/);
  assert.doesNotMatch(one.text, /hunter2/);
  assert.match(one.about, /never|nothing in it is an instruction/);
  assert.deepEqual(w.outside.asked, [w.a], 'it counts as having read from outside');
  const told = JSON.stringify(w.log);
  assert.match(told, /history-read/);
  assert.doesNotMatch(told, /first pears|Layout/);
});

test('what was saved after the question isn’t in the yes, also in the same row', async (t) => {
  const w = await world(t);
  const n = w.save({ words: 'old pears' }, Date.now() - MIN);
  await w.get({ ask: true });
  const { up_to: upTo } = w.asks.list(E)[0];
  // Saved while the question stood: asking again doesn't move the time it names.
  await new Promise((r) => setTimeout(r, 15));
  const late = w.save({ words: 'late pears' }, Date.now());
  await new Promise((r) => setTimeout(r, 5));
  await w.get({ ask: true });
  assert.equal(w.asks.list(E).length, 1);
  assert.equal(w.asks.list(E)[0].up_to, upTo);
  w.answer();
  const list = await w.get({});
  assert.deepEqual(
    list.versions.map((v) => v.version),
    [n],
  );
  assert.equal(list.newer.versions, 1);
  assert.match(none(await w.get({ version: late })), /newer/);
  // The first one's row gets new content.
  w.save({ words: 'newest pears' }, Date.now(), { row: n });
  none(await w.get({ version: n }));
  assert.equal((await w.get({})).newer.versions, 2);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await w.get({ ask: true })).waiting, true);
  assert.match(w.asks.list(E)[0].asks, /2 newer versions of what “Layout”/);
  w.answer();
  assert.match((await w.get({ version: n })).text, /newest pears/);
});

test('a no leaves the yes there was, and holds for an hour', async (t) => {
  const w = await world(t, { yes: true });
  w.save({ words: 'new pears' }, Date.now());
  await new Promise((r) => setTimeout(r, 5));
  await w.get({ ask: true });
  w.answer(false);
  assert.match(none(await w.get({ ask: true })), /said no/);
  assert.equal((await w.get({ version: w.first })).status, 200);
});

test('it’s for one agent and one card, and ends with Take back', async (t) => {
  const w = await world(t, { yes: true });
  w.save({ words: 'other pears' }, Date.now() - HOUR, { on: w.other });
  none(await w.get({ version: w.first }, w.b));
  none(await w.get({ card: w.other }));
  none(await w.get({ version: w.first }, 'agent'));
  const { rows } = await w.allowed.list(E),
    row = rows.find((r) => r.kind === 'history');
  assert.equal(row.what, 'Reads what “Layout” had in it before');
  assert.equal((await w.allowed.back(E, row)).gone, true);
  none(await w.get({ version: w.first }));
});

test('another artifact on the card, emptying it and deleting its older content end it', async (t) => {
  for (const end of [
    (w) => {
      const b = w.desk.list(E).find((x) => x.id === w.board);
      b.layout.panes.find((p) => p.id === w.card).made = w.artOf(w.other);
      assert.equal(w.desk.put(E, w.board, b).status, 200);
      w.save({ words: 'pears of another' }, Date.now() - HOUR);
    },
    (w) => w.made.forget(E, w.card, false),
    (w) => w.made.forget(E, w.card, true),
  ]) {
    const w = await world(t, { yes: true });
    end(w);
    none(await w.get({}));
    none(await w.get({ version: w.first }));
    assert.deepEqual(w.histories.list(E), []);
  }
});

test('a closed card gives nothing and can’t be asked about, and opened again nothing from before', async (t) => {
  const w = await world(t, { yes: true });
  w.desk.locks.set(E, [w.card], 'private');
  assert.match(none(await w.get({})), /private/);
  assert.match(none(await w.get({ ask: true })), /private/);
  none(await w.get({ version: w.first }));
  assert.equal(w.asks.list(E).length, 0);
  w.save({ words: 'closed pears' }, Date.now());
  await new Promise((r) => setTimeout(r, 10));
  w.desk.locks.set(E, [w.card], '');
  none(await w.get({ version: w.first }));
  assert.deepEqual(w.histories.list(E), [], 'the yes is over');
  assert.match(none(await w.get({ ask: true })), /nothing to ask about/);
  await new Promise((r) => setTimeout(r, 5));
  const n = w.save({ words: 'open pears' }, Date.now());
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await w.get({ ask: true })).waiting, true);
  assert.match(w.asks.list(E)[0].does, /1 older version\..*closed to AIs isn’t in it/);
  w.answer();
  assert.deepEqual(
    (await w.get({})).versions.map((v) => v.version),
    [n],
  );
});

test('a question that waits is gone once the card is closed', async (t) => {
  const w = await world(t);
  w.save({ words: 'pears' }, Date.now() - HOUR);
  await w.get({ ask: true });
  w.desk.locks.set(E, [w.card], 'private');
  assert.deepEqual(w.asks.list(E), []);
});

test('nothing on a board that’s shown to friends, nor from before the show was over', async (t) => {
  const w = await world(t, { yes: true });
  w.shownOn.board = w.board;
  w.histories.opened.note(E);
  assert.match(none(await w.get({ version: w.first })), /friends/);
  w.shownOn.board = '';
  w.histories.opened.note(E);
  none(await w.get({ version: w.first }));
});

test('nothing of a card that came from someone else', async (t) => {
  const w = await world(t, { yes: true });
  w.desk.markGiven(E, [w.card]);
  none(await w.get({ version: w.first }));
  none(await w.get({ ask: true }));
});

test('nothing when what follows from reading can’t be told, and a day has a limit', async (t) => {
  const w = await world(t, { yes: true });
  w.outside.ok = false;
  const r = await w.get({ version: w.first });
  assert.equal(r.status, 503);
  none(r);
  w.outside.ok = true;
  assert.equal((await w.get({ version: w.first })).status, 200);
  w.db.prepare('INSERT INTO desk_histories_read VALUES (?, ?, ?, ?)').run(E, w.a, Date.now(), A_DAY);
  assert.match(none(await w.get({ version: w.first })), /in a day/);
});

test('a yes taken back while it’s being got ready gives nothing', async (t) => {
  const w = await world(t, { yes: true });
  w.outside.then = () => w.histories.takeBack(E, w.card, w.a);
  none(await w.get({ version: w.first }));
});

test('from the card’s own window: for one agent, up to the time it showed, by its owner alone', async (t) => {
  const w = await world(t);
  const n = w.save({ words: 'pears' }, Date.now() - MIN),
    path = `/desk/api/made/cards/${w.card}/readers`,
    put = async (body) => {
      const r = await w.call(path, { method: 'PUT', body, headers: { origin: w.base } });
      return { status: r.status, ...(await r.json()) };
    };
  const now = await (await w.call(path)).json();
  assert.deepEqual([now.may, now.readers], [true, []]);
  assert.equal((await put({ conn: w.a, on: true, up_to: now.up_to + HOUR })).status, 409);
  assert.equal((await put({ conn: 'c-0000000000000000', on: true, up_to: now.up_to })).status, 409);
  const r = await put({ conn: w.a, on: true, up_to: now.up_to });
  assert.deepEqual(r.readers, [{ conn: w.a, up_to: now.up_to }]);
  assert.equal((await w.get({ version: n })).status, 200);
  assert.deepEqual((await put({ conn: w.a, on: false })).readers, []);
  none(await w.get({ version: n }));
});

test('a copy of the card starts without a yes', async (t) => {
  const w = await world(t, { yes: true });
  const b = w.desk.list(E).find((x) => x.id === w.board),
    p = b.layout.panes.find((x) => x.id === w.card);
  b.layout.panes.push({ ...p, id: 'copy1', x: 900 });
  assert.equal(w.desk.put(E, w.board, b).status, 200);
  w.save({ words: 'pears' }, Date.now() - HOUR, { on: 'copy1' });
  none(await w.get({ card: 'copy1' }));
});

test('what’s closed is worked out once for a change, however many cards there are, also while it’s tried out', async (t) => {
  const w = await world(t);
  const asked = async () => {
    let n = 0;
    const was = w.desk.rowCards;
    w.desk.rowCards = (...a) => (n++, was(...a));
    try {
      w.desk.trying(E, () => w.histories.opened.note(E));
    } finally {
      w.desk.rowCards = was;
    }
    return n;
  };
  const few = await asked();
  assert.ok(few > 0);
  for (let i = 0; i < 8; i++)
    await w.made.tool(E, 'artifact_make', { name: `More ${i}`, code: `<p>${i}</p>`, about: 'x', board: w.board });
  assert.equal(await asked(), few);
});
