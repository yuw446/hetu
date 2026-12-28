// A person's things from Invento, copied into their inventory here (src/cards/from-invento.js): once each, whole, and only looked at there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeInventory } from '../../src/cards/inventory.js';
import { makeFromInvento, withInvento } from '../../src/cards/from-invento.js';
import { MOST } from '../../desk/cards/inventory-rules.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
const said = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }] });

function boot(t, { noRoom } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bring-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:'),
    inventory = makeInventory({ db, dir, noRoom }),
    calls = [];
  // Invento as it answers: one inventory of theirs and one that somebody shares with them.
  const there = {
    boxes: [
      { code: 'F-001', name: 'Camping', place: 'Attic', inventory_id: 1 },
      { code: 'F-002', inventory_id: 1 },
      { code: 'B-001', name: 'Not hers', inventory_id: 2 },
    ],
    items: [
      {
        id: 9,
        title: 'Stove',
        tags: ['gas'],
        qty: 2,
        purchase_price: 12.5,
        notes: 'Blue',
        box: { code: 'F-001' },
        inventory_id: 1,
        photos: 'yes',
      },
      {
        id: 4,
        title: 'mug, enamel',
        named: false,
        tags: ['mug', 'enamel'],
        qty: 1,
        box: null,
        inventory_id: 1,
        photos: 'none',
      },
      { id: 5, title: 'Not hers', tags: [], qty: 1, box: null, inventory_id: 2, photos: 'none' },
    ],
    photos: { 9: [31, 32] },
    down: '',
  };
  const use = async (email, tool, args) => {
    calls.push([email, tool]);
    if (there.down) return { ...said(there.down), isError: true };
    if (tool === 'whoami')
      return said({
        inventories: [
          { id: 1, yours: true },
          { id: 2, yours: false },
        ],
      });
    if (tool === 'list_boxes') return said({ boxes: there.boxes });
    if (tool === 'search_items') return said({ items: there.items });
    const ids = there.photos[args.item_id];
    if (!ids) return { ...said('Item not found'), isError: true };
    return {
      content: [
        { type: 'text', text: `x: ${ids.length} photos (ids ${ids.join(', ')})` },
        ...ids.slice(0, args.max).map(() => ({ type: 'image', mimeType: 'image/jpeg', data: jpeg.toString('base64') })),
      ],
    };
  };
  return { db, inventory, there, calls, from: makeFromInvento({ db, inventory, use }) };
}

test('it says what will come, then brings it once, with the codes on the labels', async (t) => {
  const { inventory, from, there, calls } = boot(t);
  const p = await from.plan(E);
  assert.deepEqual(
    [p.boxes, p.loose, p.items, p.photos, p.here, p.waiting],
    [
      [
        { code: 'F-001', name: 'Camping', items: 1, fresh: true },
        { code: 'F-002', name: '', items: 0, fresh: true },
      ],
      1,
      2,
      1,
      0,
      0,
    ],
  );
  assert.deepEqual(inventory.read(E).items, [], 'nothing yet');
  const r = await from.bring(E);
  assert.deepEqual([r.boxes, r.items, r.cut, r.photos.map((x) => x.name)], [2, 2, [], ['Stove']]);
  const { boxes, items } = inventory.read(E);
  assert.deepEqual(
    boxes.map((b) => [b.code, b.name, b.place]),
    [
      ['F-001', 'Camping', 'Attic'],
      ['F-002', '', ''],
    ],
  );
  assert.deepEqual(
    items.map((x) => [x.name, x.tags, x.qty, x.paid, x.notes, x.box]),
    [
      ['Stove', ['gas'], 2, 12.5, 'Blue', boxes[0].id],
      ['', ['mug', 'enamel'], 1, null, '', null],
    ],
  );
  // Removed and changed here, it neither comes back nor changes back.
  inventory.change(E, { do: 'item-remove', id: items[1].id });
  inventory.change(E, { do: 'item-set', id: items[0].id, qty: 1 });
  there.items.push({
    id: 12,
    title: 'Lamp',
    tags: [],
    qty: 1,
    box: { code: 'F-001' },
    inventory_id: 1,
    photos: 'none',
  });
  assert.equal((await from.plan(E)).items, 1);
  assert.equal((await from.bring(E)).items, 1);
  assert.deepEqual(
    inventory.read(E).items.map((x) => [x.name, x.qty]),
    [
      ['Lamp', 1],
      ['Stove', 1],
    ],
  );
  assert.equal((await from.bring(E)).items, 0);
  // Someone else brings their own.
  assert.equal((await from.plan('bob@example.com')).items, 3);
  assert.ok(
    calls.every(([, tool]) => ['whoami', 'list_boxes', 'search_items'].includes(tool)),
    'it only looks',
  );
});

test('pressed twice at once, it still comes once', async (t) => {
  const { inventory, from } = boot(t);
  await Promise.all([from.bring(E), from.bring(E)]);
  assert.deepEqual([inventory.read(E).items.length, inventory.read(E).boxes.length], [2, 2]);
});

test('a code that’s taken here isn’t given twice, and new boxes go on counting', async (t) => {
  const { inventory, from, there } = boot(t);
  inventory.change(E, { do: 'box-add', key: 'a'.repeat(32), name: 'Mine' });
  there.boxes = [
    { code: 'H-001', name: 'Theirs', inventory_id: 1 },
    { code: 'H-007', name: 'Seven', inventory_id: 1 },
  ];
  await from.bring(E);
  inventory.change(E, { do: 'box-add', key: 'b'.repeat(32), name: 'Next' }, '');
  assert.deepEqual(
    inventory.read(E).boxes.map((b) => [b.code, b.name]),
    [
      ['H-001', 'Mine'],
      ['H-002', 'Theirs'],
      ['H-007', 'Seven'],
      ['H-008', 'Next'],
    ],
  );
});

test('photos come one by one under the same name each time, until they’re done', async (t) => {
  const { inventory, from, there } = boot(t);
  const { photos } = await from.bring(E),
    item = photos[0].id,
    a = await from.photo(E, item, 0),
    b = await from.photo(E, item, 1);
  assert.deepEqual([a.of, a.bytes.equals(jpeg), a.id === b.id], [2, true, false]);
  assert.match(a.id, /^[0-9a-f]{32}$/);
  assert.equal((await from.photo(E, item, 0)).id, a.id);
  assert.equal(inventory.addPhoto(E, a.id, item, 0, jpeg.length, jpeg).done, true);
  assert.deepEqual((await from.photo('bob@example.com', item, 0)).status, 404, 'nobody else’s');
  assert.equal((await from.plan(E)).waiting, 1);
  from.done('bob@example.com', item);
  assert.equal((await from.plan(E)).waiting, 1);
  from.done(E, item);
  assert.equal((await from.plan(E)).waiting, 0);
  there.photos = {};
  assert.deepEqual(await from.photo(E, item, 0), { status: 200, of: 0 }, 'removed in Invento meanwhile');
  assert.equal((await from.photo(E, item, MOST.photos)).status, 404);
});

test('what doesn’t fit is cut and said, and with no room nothing comes', async (t) => {
  const { inventory, from, there } = boot(t);
  there.items = [
    { id: 1, title: 'Long', tags: [], qty: 0, notes: 'n'.repeat(MOST.notes + 1), inventory_id: 1, photos: 'none' },
  ];
  assert.deepEqual((await from.bring(E)).cut, ['Long']);
  assert.deepEqual([inventory.read(E).items[0].qty, inventory.read(E).items[0].notes.length], [1, MOST.notes]);
  const full = boot(t, { noRoom: () => 'No room.' });
  assert.deepEqual(await full.from.bring(E), { status: 409, error: 'No room.' });
  assert.deepEqual(
    [full.inventory.read(E).items, full.inventory.read(E).boxes, (await full.from.plan(E)).items],
    [[], [], 2],
  );
});

test('the room is counted once for all of it, and too many words stop the look', async (t) => {
  let n = 0;
  const { inventory, from, there } = boot(t, { noRoom: () => (n++, '') });
  await from.bring(E);
  assert.deepEqual([n, inventory.read(E).items.length], [1, 2]);
  const notes = '书'.repeat(MOST.notes);
  there.items = Array.from({ length: 400 }, (_, k) => ({
    id: 100 + k,
    title: 'x',
    tags: [],
    qty: 1,
    notes,
    inventory_id: 1,
  }));
  const p = await from.plan(E);
  assert.equal(p.status, 409);
  assert.match(p.error, /more words than fit/);
  assert.equal((await from.bring(E)).status, 409);
  assert.equal(inventory.read(E).items.length, 2);
});

test('one look at a time for everyone, and a short line', async (t) => {
  const { from, calls } = boot(t),
    people = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `${x}@example.com`),
    all = await Promise.all([...people, 'a@example.com'].map((e) => from.plan(e)));
  assert.deepEqual(
    all.map((x) => x.status),
    [200, 200, 200, 200, 200, 200, 503, 503],
  );
  const order = calls.map(([e]) => e);
  assert.deepEqual(order, order.toSorted(), 'nobody’s questions come between someone else’s');
  assert.equal((await from.plan('g@example.com')).status, 200, 'and it goes on');
});

test('photos too large to come are left behind, and what can’t be reached is worth trying again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bring-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:'),
    big = Buffer.concat([jpeg, Buffer.alloc(3_000_000)]).toString('base64');
  let down = false,
    broken = false;
  const fetchImpl = async (_, { body }) => {
    if (down) throw new Error('down');
    const { id, params } = JSON.parse(body),
      { name, arguments: args } = params;
    const result =
      name === 'whoami'
        ? said({ inventories: [{ id: 1, yours: true }] })
        : name === 'list_boxes'
          ? said({ boxes: [] })
          : name === 'search_items'
            ? said({ items: [{ id: 9, title: 'Tent', tags: [], qty: 1, inventory_id: 1, photos: 'yes' }] })
            : broken
              ? { ...said('Something of Invento’s own'), isError: true }
              : {
                  content: [
                    { type: 'text', text: 'Tent: 4 photos (ids 1, 2, 3, 4)' },
                    ...Array.from({ length: Math.min(4, args.max) }, () => ({ type: 'image', data: big })),
                  ],
                };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
      headers: { 'content-type': 'application/json' },
    });
  };
  const { invento } = withInvento(makeInventory({ db, dir }), {
      db,
      passAs: () => ({ url: 'http://x/', token: 'x' }),
      fetchImpl,
    }),
    { photos } = await invento.bring(E),
    at = (n) => invento.photo(E, photos[0].id, n);
  assert.ok((await at(0)).bytes);
  assert.ok((await at(1)).bytes);
  assert.deepEqual(await at(2), { status: 200, of: 4, rest: true });
  broken = true;
  assert.deepEqual(await at(0), { status: 200, of: 1, rest: true });
  down = true;
  assert.equal((await at(0)).status, 502);
});

test('when Invento can’t be reached it says so', async (t) => {
  const { from, there } = boot(t);
  there.down = 'Invento can’t be reached just now.';
  assert.deepEqual(await from.plan(E), { status: 502, error: there.down });
  assert.equal((await from.bring(E)).status, 502);
});

test('a pass for Invento names the person who’s signed in, for a minute, and only while they may use it', async (t) => {
  const { auth } = await bootAuth(t, { env: { ...POLICY_ENV, APP_INVENTO_EMAILS: E } });
  const { url, token } = auth.passAs('Fran@Example.com', 'invento'),
    c = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
  assert.equal(url, 'https://invento.home.test/mcp');
  assert.deepEqual([c.email, c.aud, c.exp - c.iat, c.conn], [E, 'https://invento.home.test/mcp', 60, undefined]);
  assert.equal(auth.passAs('friend@example.com', 'invento'), null);
  assert.equal(auth.passAs('', 'invento'), null);
  assert.equal(auth.passAs(E, 'nothing'), null);
});
