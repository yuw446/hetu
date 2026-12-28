// X-ray's map (desk/agents/xray-map.js) and what's around a card (src/boards/around.js): where the cards go, whose graph it is, and what's said of each thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAround, MOST } from '../../src/boards/around.js';
import { placed, wayBetween, CARD } from '../../desk/agents/xray-places.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  TWO = 'second@example.com',
  links = (s) => s.split(' ').map((x) => ({ from: x[0], to: x[1] }));
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });

test('a card stands right of what feeds it, none on another, and a circle is cut once', () => {
  const ids = [...'abcdefxy'],
    { at, loose, cols, rows } = placed(ids, links('ab bc ac cd dc de fe aa zz')),
    col = (id) => at.get(id).col;
  for (const l of links('ab bc ac de fe')) assert.ok(col(l.from) < col(l.to), `${l.from} before ${l.to}`);
  assert.equal(Math.abs(col('c') - col('d')), 1);
  assert.equal(col('f'), col('e') - 1, 'what nothing feeds stands by what it feeds');
  assert.equal(new Set([...at.values()].map((p) => `${p.col} ${p.row}`)).size, ids.length);
  assert.equal(at.get('x').row, loose);
  assert.equal(at.get('y').row, loose);
  assert.ok(at.get('a').row < loose);
  for (const p of at.values()) assert.ok(p.col >= 0 && p.col < cols && p.row >= 0 && p.row < rows);
  assert.deepEqual([...placed(ids, links('ab bc ac cd dc de fe')).at], [...at], 'the same board, the same places');
  assert.deepEqual(placed([], []), { at: new Map(), loose: -1, cols: 1, rows: 0 });
  assert.equal(placed(['x'], []).loose, 0);
});
test('boards that aren’t joined to each other don’t share rows, and a big one is still quick', () => {
  const { at } = placed([...'abcde'], links('ab ac de')),
    r = (id) => at.get(id).row;
  assert.ok(Math.max(r('a'), r('b'), r('c')) < Math.min(r('d'), r('e')));
  const ids = Array.from({ length: 160 }, (_, i) => `n${i}`),
    many = ids.flatMap((id, i) => [1, 7].filter((k) => i + k < 160).map((k) => ({ from: id, to: `n${i + k}` }))),
    t = performance.now();
  placed(ids, many);
  assert.ok(performance.now() - t < 2000);
});
test('a long cord runs between two rows', () => {
  const lane = Number(/L\S+ (\S+?)C/.exec(wayBetween({ col: 0, row: 0 }, { col: 3, row: 2 }))[1]),
    within = (lane - 40) % CARD.y;
  assert.ok(within > CARD.h && within < CARD.y);
  assert.doesNotMatch(wayBetween({ col: 0, row: 0 }, { col: 1, row: 2 }), /L/);
});

function boot({ graph = {}, status = 200, owner = E } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    asked = [];
  const put = (email, id, name, panes) => {
    const had = desk.list(email).find((b) => b.id === id);
    assert.equal(
      desk.put(email, id, {
        name,
        version: had?.version || 0,
        position: had?.position ?? 3,
        layout: { panes, cables: [] },
      }).status,
      200,
    );
  };
  const around = makeAround({
    desk,
    made,
    read: async (path) => {
      asked.push(path);
      if (status === 0) throw new Error('down');
      return { status, body: { around: graph } };
    },
    graphOwner: () => owner,
    isOwner: (e) => [E, TWO].includes(e),
    appsFor: () => [{ name: 'invento', url: 'https://invento.example/' }],
    log: {},
  });
  return { db, desk, made, put, around, asked };
}
const NOTE = '1111111111111111',
  note = pane('n', 'note', { piece: NOTE, title: 'Plan' }),
  link = (id, type, label, more = {}) => ({
    rel: 'MENTIONS',
    ...more,
    thing: { id, type, label, url: 'https://evil.example/', ...(type === 'box' ? { code: more.code } : {}) },
  });

test('around a card: the same card elsewhere, and what the graph says, each with why', async () => {
  const w = boot({
    graph: {
      [`pieces:note:${NOTE}`]: [
        link('invento:item:31', 'item', 'Strip <b>1 m</b>'),
        link('invento:box:1', 'box', 'Parts', { code: 'F-001' }),
        link('invento:box:2', 'box', 'Odd', { code: '../x' }),
        link('todo:task:t1', 'task', 'Solder', { back: true, inferred: true }),
        link('desk:card:s', 'card', 'On the board'),
      ],
    },
  });
  w.put(E, 'one', 'One', [note, pane('s', 'slider')]);
  w.put(E, 'two', 'Two', [{ ...note, id: 'n2' }]);
  const r = await w.around.look(E, 'one', 'n'),
    by = (name) => r.things.find((x) => x.name === name);
  assert.equal(r.status, 200);
  assert.equal(r.graph, 'ok');
  assert.deepEqual(by('Two'), { type: 'board', name: 'Two', why: 'has this card too', board: 'two', card: 'n2' });
  assert.equal(by('Strip <b>1 m</b>').url, 'https://invento.example/#/item/31');
  assert.equal(by('Strip <b>1 m</b>').why, 'named in it');
  assert.equal(by('Parts').url, 'https://invento.example/b/F-001');
  assert.equal(by('Odd').url, undefined);
  assert.equal(by('Solder').url, undefined, 'an app that isn’t there has no address');
  assert.equal(by('Solder').why, 'names it, found by its name');
  assert.doesNotMatch(JSON.stringify(r), /evil/, 'no address from the answer');
  assert.deepEqual([by('On the board').card, by('On the board').why], ['s', 'named in it']);
  const s = await w.around.look(E, 'one', 's');
  assert.equal(s.things.find((x) => x.name === 'Plan').why, 'a note on this board');
  assert.equal(s.things.find((x) => x.type === 'box').why, 'named in the note “Plan”');
  assert.ok(
    s.things.every((x) => x.type !== 'board'),
    'another slider isn’t the same card',
  );
});
test('the graph is one person’s: another owner hears of their own boards only, and it isn’t even asked', async () => {
  const w = boot({ graph: { [`pieces:note:${NOTE}`]: [link('invento:item:31', 'item', 'SECRETPART')] } });
  w.put(TWO, 'one', 'Theirs', [note]);
  w.put(TWO, 'two', 'Theirs too', [{ ...note, id: 'n2' }]);
  w.put(E, 'mine', 'FRANBOARD', [{ ...note, id: 'n3' }]);
  const r = await w.around.look(TWO, 'one', 'n');
  assert.deepEqual(
    r.things.map((x) => x.name),
    ['Theirs too'],
  );
  assert.equal(r.graph, 'none');
  assert.equal(w.asked.length, 0);
  assert.doesNotMatch(JSON.stringify(r), /SECRET|FRAN/);
  assert.equal((await w.around.look(TWO, 'mine', 'n3')).status, 404);
  assert.equal((await w.around.look('friend@example.com', 'one', 'n')).status, 403);
  const none = boot({ owner: '' });
  none.put(E, 'one', 'One', [note]);
  await none.around.look(E, 'one', 'n');
  assert.equal(none.asked.length, 0, 'with no such person, nobody');
});
test('a graph that doesn’t answer is said to be so, there’s a limit, and a stranger’s card is marked', async () => {
  for (const status of [0, 502]) {
    const w = boot({ status });
    w.put(E, 'one', 'One', [note]);
    const r = await w.around.look(E, 'one', 'n');
    assert.equal(r.status, 200);
    assert.equal(r.graph, 'down');
  }
  const many = boot({
    graph: {
      [`pieces:note:${NOTE}`]: Array.from({ length: MOST + 5 }, (_, i) => link(`invento:item:${i}`, 'item', `I${i}`)),
    },
  });
  many.put(E, 'one', 'One', [note]);
  const m = await many.around.look(E, 'one', 'n');
  assert.equal(m.things.length, MOST);
  assert.equal(m.more, 5);
  const w = boot({ graph: {} });
  w.put(E, 'one', 'One', [note, pane('g', 'note', { piece: '2222222222222222', title: 'Given' })]);
  w.desk.markGiven(E, ['g']);
  assert.deepEqual((await w.around.look(E, 'one')).strange, ['g']);
  const r = await w.around.look(E, 'one', 'n');
  assert.equal(r.things.find((x) => x.name === 'Given').strange, true);
  assert.equal(w.asked.length, 1, 'the board alone doesn’t ask the graph');
});
test('only an owner may ask, by the address, and only to look', async (t) => {
  const env = { OWNER_EMAILS: E, SIGNIN_EMAILS: E, APP_HETU_EMAILS: E },
    mine = await bootAuth(t, { env });
  await mine.call('/login?rd=/');
  mine.desk.list(E);
  const id = mine.desk.list(E)[0].id,
    r = await mine.call(`/desk/api/xray/around?board=${id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { strange: [], sent: {} });
  assert.equal(
    (await mine.call(`/desk/api/xray/around?board=${id}`, { method: 'POST', body: {}, headers: { origin: mine.base } }))
      .status,
    404,
  );
  assert.equal((await mine.call(`/desk/api/xray/around?board=${id}&card=gone`)).status, 404);
  const other = await bootAuth(t, { env: { ...env, OWNER_EMAILS: 'other@example.com' } });
  await other.call('/login?rd=/');
  assert.equal((await other.call('/desk/api/xray/around?board=x')).status, 403);
});
