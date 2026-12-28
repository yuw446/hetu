import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { itemsReader, makeItems } from '../../src/cards/items.js';
import { makeRecords } from '../../src/cards/records.js';
import { MOST_PICKS, asText, found, itemsOf } from '../../desk/cards/items-rules.js';
import { LAYOUT_VERSION, keepLook } from '../../desk/boards/layout.js';
import { makePrivate, reachedByRows } from '../../src/cards/private.js';
import { makeBoardFiles } from '../../src/boards/boardfile.js';
import { makeMade } from '../../src/custom/made.js';
import { makePatches } from '../../src/cards/patches.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';
import { deskPage } from '../../src/system/desk-files.js';

const ME = 'fran@example.com',
  AT = '2026-12-20T15:00:00.000Z';
const it = (id, name, more = {}) => ({
  id: String(id),
  name,
  qty: 1,
  tags: [],
  notes: '',
  url: `https://invento.example.test/#/item/${id}`,
  box: '3',
  box_name: 'Camping kit',
  ...more,
});
const KIT = [
  it(1, 'Lantern', { qty: 2, tags: ['light'], photo: 'aa.jpg' }),
  it(2, 'Gas stove', { tags: ['cooking'], notes: 'Takes screw-on\ncartridges.' }),
  it(3, 'Enamel mugs', { qty: 4, tags: ['cooking'], box: '4', box_name: 'Kitchen' }),
];
const BOXES = [
  { id: '3', code: 'F-002', name: 'Camping kit' },
  { id: '4', code: 'F-001', name: 'Kitchen' },
];
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 312, ...more }),
  one = (id, item) => pane(id, 'item', { from: 'invento', item: String(item) });
function boot(panes = []) {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.parse(AT) },
    now = () => clock.at,
    desk = makeDesk({ db, now }),
    says = { ok: true, items: KIT, boxes: BOXES, down: false, asked: 0 };
  const read = async () => {
    says.asked++;
    if (says.down) throw new Error('connect ECONNREFUSED');
    return { ok: says.ok, at: says.at || new Date(clock.at).toISOString(), boxes: says.boxes, items: says.items };
  };
  const start = () => makeItems({ db, desk, read, now, log: {} }),
    board = (list, cables = []) =>
      desk.put(ME, 'desk', {
        name: 'Desk',
        version: desk.list(ME)[0].version,
        layout: { v: LAYOUT_VERSION, panes: list, cables },
      });
  assert.equal(board(panes).status, 200);
  return {
    db,
    desk,
    clock,
    says,
    items: start(),
    start,
    board,
    minute: () => {
      clock.at += 60_000;
    },
  };
}

test('a list holds what was picked, or also what fits its box and tags, but not what was left out', () => {
  const ids = (p) => itemsOf({ app: 'items', ...p }, { items: KIT }).map((x) => x.id);
  assert.deepEqual(ids({ picks: ['3', '1'] }), ['3', '1'], 'by name');
  assert.deepEqual(
    ids({ box: '3', tags: ['cooking'] }),
    [],
    'without follow, a box and tags pick nothing by themselves',
  );
  assert.deepEqual(ids({ follow: true, box: '3' }), ['2', '1']);
  assert.deepEqual(ids({ follow: true, box: '3', skips: ['1'] }), ['2']);
  assert.deepEqual(ids({ follow: true, tags: ['cooking'] }), ['3', '2']);
  assert.deepEqual(ids({ follow: true, tags: ['cooking', 'light'] }), []);
  assert.deepEqual(
    ['STÓVE gas', 'cartridge', 'cooking', 'tent'].map((t) => found(KIT[1], t)),
    [true, true, true, false],
  );
});
test('what goes out is text an AI can use', () => {
  assert.equal(
    asText({ app: 'item', item: '2' }, { items: KIT }),
    'Gas stove (1 piece; in Camping kit; tagged cooking)\n\nTakes screw-on\ncartridges.',
  );
  assert.equal(
    asText({ app: 'items', picks: ['1', '2'] }, { items: KIT }),
    '- Gas stove (1 piece; in Camping kit; tagged cooking): Takes screw-on cartridges.\n- Lantern (2 pieces; in Camping kit; tagged light)',
  );
});
test('a board keeps which items, and nothing that isn’t right', () => {
  const [a, b, c] = migrate({
    panes: [
      pane('a', 'item', { from: 'invento', item: 12, title: 'Lantern', box: '3' }),
      pane('b', 'items', { from: 'invento', box: '3', tags: ['x', 4, ''], picks: ['1', '1', 'no', 2], skips: ['9'] }),
      pane('c', 'items', { from: 'elsewhere', picks: ['1'] }),
    ],
  }).panes;
  assert.deepEqual([a.from, a.item, a.title, a.box], ['invento', '12', 'Lantern', undefined]);
  assert.deepEqual([b.box, b.tags, b.picks, b.skips, b.follow], ['3', ['x'], ['1', '2'], undefined, undefined]);
  assert.deepEqual([c.from, c.picks], [undefined, undefined]);
  assert.equal(
    migrate({ panes: [pane('b', 'items', { from: 'invento', picks: Array.from({ length: 900 }, (_, i) => i + 1) })] })
      .panes[0].picks.length,
    MOST_PICKS,
  );
});
test('a page from before item cards doesn’t empty them', () => {
  const stored = migrate({
    panes: [one('a', 1), pane('l', 'items', { from: 'invento', follow: true, box: '3', title: 'Camping kit' })],
  });
  const old = { v: 23, panes: [pane('a', 'item', { x: 48 }), pane('l', 'items')] },
    after = migrate(keepLook(old, stored)).panes;
  assert.deepEqual(
    [after[0].item, after[0].x, after[1].follow, after[1].box, after[1].title],
    ['1', 48, true, '3', 'Camping kit'],
  );
});
test('asked once a minute at most, by however many at once', async () => {
  const b = boot();
  const [x] = await Promise.all([b.items.state(ME), b.items.state(ME), b.items.textOf(ME, { app: 'item', item: '1' })]);
  assert.equal(b.says.asked, 1);
  assert.equal(x.items[0].photo, 'https://invento.example.test/photos/aa.jpg');
  assert.equal(x.items[1].photo, '');
  await b.items.state(ME);
  assert.equal(b.says.asked, 1);
  b.minute();
  await b.items.state(ME);
  assert.equal(b.says.asked, 2);
});
test('an address that isn’t a photo’s is no photo', async () => {
  const b = boot();
  b.says.items = [it(1, 'a', { photo: '../login' }), it(2, 'b', { photo: 'x.jpg', url: 'javascript:alert(1)' })];
  const r = await b.items.state(ME);
  assert.deepEqual(
    r.items.map((x) => [x.photo, x.url]),
    [
      ['', 'https://invento.example.test/#/item/1'],
      ['', ''],
    ],
  );
});
test('an item deleted in Invento stays on its card, and only there', async () => {
  const b = boot([one('a', 1)]);
  await b.items.state(ME);
  b.minute();
  b.says.items = [KIT[2]];
  const r = await b.items.state(ME);
  assert.deepEqual(
    r.gone.map((x) => [x.id, x.seen]),
    [['1', AT]],
    'item 2 is on no card, so it isn’t kept',
  );
  assert.match(await b.items.textOf(ME, { app: 'item', item: '1' }), /no longer in Invento/);
  assert.deepEqual(
    (await b.start().state(ME)).gone.map((x) => x.id),
    ['1'],
    'after a restart too',
  );
  b.minute();
  b.says.items = KIT;
  assert.deepEqual((await b.items.state(ME)).gone, [], 'and it’s back when it is');
  b.minute();
  b.says.items = [];
  await b.items.state(ME);
  b.board([]);
  b.minute();
  assert.deepEqual((await b.items.state(ME)).gone, [], 'forgotten once its card is closed');
});
test('while Invento or the graph is down, the last answer stands, and nothing counts as deleted', async () => {
  const b = boot([one('a', 1)]);
  await b.items.state(ME);
  b.minute();
  b.says.down = true;
  let r = await b.items.state(ME);
  assert.deepEqual([r.ok, r.at, r.items.length], [false, AT, 3]);
  const again = b.start();
  r = await again.state(ME);
  assert.deepEqual([r.ok, r.items.length], [false, 3]);
  b.minute();
  Object.assign(b.says, { down: false, ok: false, items: [], at: AT });
  r = await b.items.state(ME);
  assert.deepEqual(
    [r.ok, r.items.length, r.gone.length],
    [false, 0, 0],
    'when Invento no longer lets Hetu in, nothing is kept',
  );
});
test('with nothing ever read, there is no text rather than an empty one', async () => {
  const b = boot();
  b.says.down = true;
  assert.equal(await b.items.textOf(ME, { app: 'items', follow: true }), null);
});
test('only this server’s graph is asked, with the token they share', async () => {
  assert.equal(itemsReader({}), null);
  let asked;
  const read = itemsReader({ ADMIN_TOKEN: 't'.repeat(32) }, async (url, o) => {
    asked = [url, o.headers.authorization];
    return Response.json({ ok: true });
  });
  await read();
  assert.deepEqual(asked, ['http://127.0.0.1:8792/api/items?fresh=1', `Bearer ${'t'.repeat(32)}`]);
  await assert.rejects(itemsReader({ ADMIN_TOKEN: 't' }, async () => new Response('', { status: 401 }))());
});
test('a board’s file leaves item cards out, and what they fed is known as private', () => {
  const b = boot([
    { ...one('a', 1), title: 'Secret lantern' },
    pane('l', 'items', { from: 'invento', box: '3', tags: ['hush'], follow: true, title: 'Hidden box' }),
    pane('n', 'note'),
  ]);
  const made = makeMade({ db: b.db, desk: b.desk }),
    files = makeBoardFiles({
      db: b.db,
      desk: b.desk,
      made,
      patches: makePatches({ db: b.db, desk: b.desk }),
      sources: () => ['invento', 'notes'],
    });
  const look = files.look(ME, 'desk'),
    r = files.make(ME, 'desk', { stamp: look.stamp });
  assert.equal(r.status, 200, r.error);
  assert.match(r.file, /"note"/);
  assert.doesNotMatch(r.file + JSON.stringify(look), /Secret|Hidden|hush/);
  const m = { id: 'm', app: 'made', ports: { in: [{ name: 'text', type: 'text', label: 'Text in' }], out: [] } };
  const layout = migrate({
    panes: [pane('l', 'items', { from: 'invento' }), pane('m', 'made', m)],
    cables: [{ from: 'l', out: 'text', to: 'm', in: 'text' }],
  });
  assert.deepEqual([...reachedByRows([{ id: 'desk', layout }], [])], ['m']);
});
test('an agent can’t plug their items into a card, but they can', () => {
  const b = boot([one('a', 1), pane('n', 'ai')]),
    made = makeMade({ db: b.db, desk: b.desk });
  const r = made.tool(ME, 'board_cords', { plug: [{ from: 'a', out: 'text', to: 'n', in: 'text' }] });
  assert.notEqual(r.status, 200);
  assert.match(r.message || r.error, /Only Fran can plug in Fran’s items/);
  assert.equal(b.board([one('a', 1), pane('n', 'ai')], [{ from: 'a', out: 'text', to: 'n', in: 'text' }]).status, 200);
});
test('an agent puts a card for their things on a board with nothing chosen, and what it names is left out', () => {
  const b = boot([pane('n', 'ai')]),
    no = new Set(),
    made = makeMade({ db: b.db, desk: b.desk, shows: (e, app) => !no.has(app) }),
    on = () => b.desk.list(ME).flatMap((x) => x.layout.panes);
  const add = (a) => made.tool(ME, 'board_add_card', { board: 'desk', ...a }),
    at = (r) => on().find((p) => p.id === r.card);
  for (const kind of ['item', 'items', 'tasks', 'thoughts']) {
    const p = at(add({ kind, item: '1', picks: ['1'], follow: true, box: '3', shows: 'today', title: 'Lantern' }));
    assert.deepEqual(
      [p.app, p.item, p.picks, p.follow, p.box, p.shows, p.title],
      [kind, undefined, undefined, undefined, undefined, undefined, undefined],
    );
    if (!['tasks', 'thoughts'].includes(kind)) assert.equal(p.from, 'invento');
    assert.notEqual(made.tool(ME, 'board_set_card', { board: 'desk', card: p.id, item: '1' }).status ?? 400, 200);
  }
  // Empty or not, only they plug it in, or the cord would be there when they choose.
  const empty = on().find((p) => p.app === 'item').id,
    plug = { out: 'text', to: 'n', in: 'text' };
  assert.match(
    made.tool(ME, 'board_cords', { board: 'desk', plug: [{ from: empty, ...plug }] }).message,
    /Only Fran can plug in/,
  );
  assert.match(add({ kind: 'item', cords: [{ from: 'this', ...plug }] }).message, /Only Fran can plug in/);
  assert.match(
    made.tool(ME, 'board_make', {
      name: 'Kit',
      cards: [
        { key: 'a', kind: 'items' },
        { key: 'b', kind: 'note', note: 'abcd1234' },
      ],
      cords: [{ from: 'a', out: 'text', to: 'b', in: 'text' }],
    }).message,
    /Only Fran can plug in/,
  );
  assert.ok(
    made.tool(ME, 'board_make', {
      name: 'Kit',
      cards: [
        { key: 'a', kind: 'items' },
        { key: 'b', kind: 'tasks' },
      ],
    }).board,
  );
  no.add('tasks');
  assert.match(add({ kind: 'tasks' }).message, /isn’t set up on this desk/);
});
test('nor by a detour: through a card or a board that has or had them, while an empty Records card is fine', () => {
  const m = { app: 'made', made: 'a-0', ports: { in: [{ name: 'text', type: 'text', label: 'Text in' }], out: [] } };
  // Another board, 'kit', gives an item out through its Out card.
  const kit = {
    panes: [one('a', 1), pane('out', 'leave')],
    cables: [{ from: 'a', out: 'text', to: 'out', in: 'text' }],
  };
  const start = (panes, cables) => {
    const b = boot(),
      records = makeRecords({ db: b.db, desk: b.desk }),
      made = makeMade({ db: b.db, desk: b.desk, rowsIn: records.count });
    assert.equal(b.desk.put(ME, 'kit', { name: 'Kit', version: 0, layout: { v: LAYOUT_VERSION, ...kit } }).status, 200);
    const all = [...panes, pane('m', 'made', m)];
    assert.equal(b.board(all, cables).status, 200);
    const plug = (c, how = 'plug') => made.tool(ME, 'board_cords', { board: 'desk', [how]: [c] }),
      row = (c) => assert.deepEqual(records.change(ME, 'r', { changes: [c] }).no, []);
    return { b, all, plug, row, spy: () => plug({ from: 's', out: 'text', to: 'm', in: 'text' }) };
  };
  const into = (from, out = 'text') => ({ from, out, to: 's', in: 'text' }),
    ok = (r) => assert.equal(r.status ?? 200, 200, r.message);
  const no = (r) => assert.match(r.message || '', /That would bring rows of a Records card, or items/),
    ai = pane('s', 'ai'),
    r = pane('r', 'records'),
    had = { put: 'r-1', vals: {}, fresh: true };
  no(start([one('a', 1), ai], [into('a')]).spy());
  no(start([pane('s', 'chain', { board: 'kit' })], []).spy());
  ok(start([ai], []).spy());
  ok(start([r, ai], [into('r', 'table')]).spy());
  // A card that has one item already isn't open to another, chosen yet or not; an ordinary card can still be led to it.
  const toM = { from: 'a', out: 'text', to: 'm', in: 'text' };
  for (const other of [one('b', 2), pane('b', 'item', { from: 'invento' })])
    no(start([one('a', 1), other, ai], [toM, into('b')]).spy());
  ok(start([one('a', 1), ai], [toM]).spy());
  // An item's cord that was pulled: an empty Records card plugged in beside doesn't make it forgotten.
  let x = start([one('a', 1), r, ai], [into('a')]);
  assert.equal(x.b.board(x.all, []).status, 200);
  no(x.spy());
  ok(x.plug(into('r', 'table')));
  no(x.spy());
  // Rows that came while the cord was in and were deleted since: the card may still hold an answer about them.
  x = start([r, ai], [into('r', 'table')]);
  x.row(had);
  no(x.spy());
  x.row({ drop: 'r-1' });
  no(x.spy());
  // Plugged in when they were gone already, it never saw them.
  x = start([r, ai], []);
  x.row(had);
  x.row({ drop: 'r-1' });
  ok(x.plug(into('r', 'table')));
  ok(x.spy());
});
test('a mark from before it was kept what brought it counts as real', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE desk_private_rows (email TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (email, card)); INSERT INTO desk_private_rows VALUES ('fran@example.com', 's')",
  );
  const text = (name) => [{ name, type: 'text', label: 'Text' }],
    layout = (cables) =>
      migrate({
        panes: [pane('s', 'ai'), pane('m', 'made', { made: 'a-0', ports: { in: text('text'), out: [] } })],
        cables,
      });
  const p = makePrivate({ db }),
    of = (cables) => [{ id: 'desk', layout: layout(cables) }];
  assert.deepEqual(
    [...p.brings(ME, of([]), of([{ from: 's', out: 'text', to: 'm', in: 'text' }]), () => false)],
    ['m'],
  );
});
test('only an owner is given the items', async (t) => {
  const env = { ...POLICY_ENV, OWNER_EMAILS: ME },
    items = { state: async () => ({ status: 200, ok: true, items: KIT }) },
    a = await bootAuth(t, { items, env }),
    friend = await bootAuth(t, { items, env, dev: 'friend@example.com' });
  for (const [x, ok] of [
    [a, true],
    [friend, false],
  ]) {
    await x.call('/login');
    const r = await x.call('/desk/api/items'),
      s = await x.call('/desk/api/state');
    assert.equal(r.status, ok ? 200 : 404);
    assert.equal((await s.json()).items, ok);
  }
});
test('the page may load photos from Invento’s own address, for those who have it, and from nowhere else', () => {
  const policy = (apps) => {
    let p;
    deskPage(
      {
        writeHead: (_, h) => {
          p = h['Content-Security-Policy'];
        },
        end() {},
      },
      apps,
      'https://hetu.example.test',
    );
    return /img-src ([^;]*)/.exec(p)[1];
  };
  assert.equal(
    policy([
      { name: 'invento', host: 'invento.example.test' },
      { name: 'erb', host: 'erb.example.test' },
    ]),
    "'self' data: https://invento.example.test",
  );
  assert.equal(policy([]), "'self' data:");
});
