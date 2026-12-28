import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeInventory } from '../../src/cards/inventory.js';
import { kindsIn } from '../../src/people/allowance.js';
import {
  INVENTORY,
  LOOSE,
  MOST,
  cleanTags,
  priceOf,
  shown,
  tagsIn,
  titleOf,
} from '../../desk/cards/inventory-rules.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';

const E = 'fran@example.com',
  DAY = 24 * 3600_000;
const key = (n) => n.toString(16).padStart(32, '0');
const jpeg = (size = 300) => {
  const b = Buffer.alloc(size, 7);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
function boot(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { at: 1e12 },
    db = new DatabaseSync(':memory:'),
    make = () => makeInventory({ db, dir, now: () => clock.at, ...more });
  const own = make(),
    // A change with the inventory as it is after it, for the tests that look at all of it.
    inv = {
      ...own,
      change: (e, b) => ((r) => (r.status === 200 ? { ...own.read(e), id: r.id } : r))(own.change(e, b)),
    };
  let n = 1;
  const add = (fields = {}, e = E) => inv.change(e, { do: 'item-add', key: key(n++), ...fields });
  const box = (fields = {}, e = E) => inv.change(e, { do: 'box-add', key: key(n++), ...fields });
  return { dir, clock, db, inv, own, add, box, make };
}

test('items and boxes are kept, each person their own', (t) => {
  const { inv, add, box } = boot(t);
  assert.deepEqual(inv.read(E), { status: 200, rev: 0, boxes: [], items: [] });
  const b = box({ name: ' Camping ', place: 'Attic' });
  assert.equal(b.boxes[0].code, 'H-001');
  assert.equal(b.boxes[0].name, 'Camping');
  const r = add({ name: 'Stove', tags: ['gas', 'Gas', ' camping '], qty: 2, paid: 12.499, box: b.id });
  assert.deepEqual(r.items, [
    { id: r.id, name: 'Stove', tags: ['gas', 'camping'], qty: 2, paid: 12.5, notes: '', box: b.id, photos: [] },
  ]);
  assert.deepEqual(inv.read(E.toUpperCase(), r.rev), { status: 200, rev: r.rev, same: true });
  const other = 'bob@example.com';
  assert.deepEqual(inv.read(other).items, []);
  for (const what of ['item-set', 'item-remove', 'item-back'])
    assert.equal(inv.change(other, { do: what, id: r.id, name: 'Mine' }).status, 404);
  for (const what of ['box-set', 'box-remove', 'box-back'])
    assert.equal(inv.change(other, { do: what, id: b.id, name: 'Mine' }).status, 404);
  assert.equal(add({ name: 'x', box: b.id }, other).status, 400, 'nor may an item go in somebody else’s box');
  assert.equal(inv.read(E).items[0].name, 'Stove');
});

test('one sent twice is added once, and what isn’t right is refused and changes nothing', (t) => {
  const { inv } = boot(t);
  const b = { do: 'item-add', key: key(9), name: 'Lamp' };
  assert.equal(inv.change(E, b).id, inv.change(E, b).id);
  const { id, rev } = inv.read(E).items[0] && { id: inv.read(E).items[0].id, rev: inv.read(E).rev };
  assert.equal(inv.read(E).items.length, 1);
  for (const bad of [
    { qty: 0 },
    { qty: 1.5 },
    { qty: '3' },
    { qty: MOST.qty + 1 },
    { paid: -1 },
    { paid: 'free' },
    { paid: NaN },
    { name: 5 },
    { name: 'x'.repeat(MOST.name + 1) },
    { notes: 'x'.repeat(MOST.notes + 1) },
    { tags: 'one' },
    { tags: Array(MOST.tags + 1).fill('x') },
    { box: 77 },
    { box: 'x' },
  ])
    assert.equal(inv.change(E, { do: 'item-set', id, ...bad }).status, 400, JSON.stringify(bad).slice(0, 60));
  for (const bad of [
    null,
    {},
    { do: 'constructor' },
    { do: ['item-add'] },
    { do: 'item-add' },
    { do: 'item-add', key: 'x' },
  ])
    assert.equal(inv.change(E, bad).status, 400);
  assert.equal(inv.change(E, { do: 'item-set', id: 'x' }).status, 404);
  assert.equal(inv.read(E).rev, rev);
  assert.equal(inv.change(E, { do: 'item-set', id, paid: 3 }).items[0].name, 'Lamp', 'only what’s sent changes');
  assert.equal(inv.change(E, { do: 'item-set', id, paid: null }).items[0].paid, null);
});

test('what’s removed can come back for a week, and a box takes nothing with it', (t) => {
  const { inv, add, box, clock } = boot(t);
  const b = box({ name: 'Shelf' }),
    x = add({ name: 'Vase', box: b.id });
  assert.equal(inv.change(E, { do: 'box-remove', id: b.id }).items[0].box, null);
  assert.equal(inv.change(E, { do: 'item-set', id: x.id, box: b.id }).status, 400, 'nothing goes in a box that’s gone');
  assert.equal(inv.change(E, { do: 'box-back', id: b.id }).items[0].box, b.id);
  assert.deepEqual(inv.change(E, { do: 'item-remove', id: x.id }).items, []);
  assert.equal(inv.change(E, { do: 'item-set', id: x.id, name: 'y' }).status, 404);
  clock.at += 6 * DAY;
  inv.tidy();
  assert.equal(inv.change(E, { do: 'item-back', id: x.id }).items[0].name, 'Vase');
  inv.change(E, { do: 'item-remove', id: x.id });
  inv.change(E, { do: 'box-remove', id: b.id });
  clock.at += 8 * DAY;
  inv.tidy();
  assert.equal(inv.change(E, { do: 'item-back', id: x.id }).status, 404);
  assert.equal(inv.change(E, { do: 'box-back', id: b.id }).status, 404);
  assert.equal(box().boxes[0].code, 'H-002', 'a code is never given twice');
});

test('a photo comes in pieces, for its owner alone, and goes with its item', (t) => {
  const { inv, add, dir, clock, db, make } = boot(t);
  const { id } = add({ name: 'Clock' }),
    p = key(0xa1),
    b = jpeg(900);
  assert.equal(inv.addPhoto(E, p, id, 0, 900, b.subarray(0, 500)).size, 500);
  assert.equal(inv.addPhoto(E, p, id, 0, 900, b.subarray(0, 500)).size, 500, 'a piece sent twice');
  assert.equal(inv.addPhoto('bob@example.com', p, id, 500, 900, b.subarray(500)).status, 409);
  assert.equal(inv.file(E, p), null, 'not before it’s whole');
  assert.equal(inv.addPhoto(E, p, id, 500, 900, b.subarray(500)).done, true);
  assert.equal(inv.addPhoto(E, p, id, 500, 900, b.subarray(500)).done, true);
  assert.deepEqual(fs.readFileSync(inv.file(E, p).path), b);
  assert.equal(inv.file(E, p, true).size, 900, 'the good one while there’s no small one');
  assert.equal(inv.addSmall('bob@example.com', p, jpeg(200)).status, 404);
  assert.equal(inv.addSmall(E, p, Buffer.from('<svg onload=alert(1)>'.repeat(10))).status, 400);
  assert.equal(inv.addSmall(E, p, jpeg(200)).status, 200);
  assert.equal(inv.file(E, p, true).size, 200);
  assert.equal(inv.file('bob@example.com', p), null);
  assert.equal(inv.file(E, '../../auth.db'), null);
  assert.equal(kindsIn(db, E).find((k) => k.id === 'inventory-photos').bytes, 1100);

  const two = key(0xa2);
  assert.equal(inv.addPhoto(E, two, id, 0, 300, jpeg()).done, true);
  assert.deepEqual(inv.read(E).items[0].photos, [p, two]);
  assert.deepEqual(inv.change(E, { do: 'photo-first', photo: two }).items[0].photos, [two, p]);
  assert.equal(inv.change('bob@example.com', { do: 'photo-first', photo: two }).status, 404);
  inv.change('bob@example.com', { do: 'photo-remove', photo: two });
  assert.ok(inv.file(E, two));
  inv.change(E, { do: 'photo-remove', photo: two });
  assert.equal(fs.existsSync(path.join(dir, two)), false);

  fs.writeFileSync(path.join(dir, key(0xdead)), 'nobody’s');
  make();
  assert.equal(fs.existsSync(path.join(dir, key(0xdead))), false);
  inv.change(E, { do: 'item-remove', id });
  assert.ok(fs.existsSync(path.join(dir, p)), 'it may still come back');
  clock.at += 8 * DAY;
  inv.tidy();
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('photos that don’t fit or aren’t photos are refused', (t) => {
  let full = '';
  const { inv, add, dir } = boot(t, { noRoom: () => full });
  const { id } = add({ name: 'Clock' });
  assert.equal(inv.addPhoto(E, key(1), id, 0, 300, Buffer.alloc(300, 65)).status, 400);
  assert.equal(inv.addPhoto(E, key(1), id, 0, MOST.photo + 1, jpeg()).status, 413);
  assert.equal(inv.addPhoto(E, 'x', id, 0, 300, jpeg()).status, 400);
  assert.equal(inv.addPhoto(E, key(1), 99, 0, 300, jpeg()).status, 404);
  assert.equal(inv.addPhoto(E, key(1), id, NaN, NaN, jpeg()).status, 400);
  full = 'No room.';
  assert.deepEqual(inv.addPhoto(E, key(1), id, 0, 300, jpeg()), { status: 409, error: 'No room.' });
  full = '';
  for (let i = 1; i <= MOST.photos; i++) assert.equal(inv.addPhoto(E, key(i), id, 0, 300, jpeg()).status, 200);
  assert.equal(inv.addPhoto(E, key(50), id, 0, 300, jpeg()).status, 409);
  assert.equal(fs.readdirSync(dir).length, MOST.photos);
});

test('finding, tags and prices', () => {
  const items = [
    { name: 'Tent', tags: ['camping', 'blue'], notes: '', box: 1 },
    { name: '', tags: ['camping'], notes: 'Uses gas', box: null },
  ];
  assert.equal(shown(items).length, 2);
  assert.deepEqual(shown(items, { typed: 'GAS camp' }), [items[1]]);
  assert.deepEqual(shown(items, { box: 1 }), [items[0]]);
  assert.deepEqual(shown(items, { box: LOOSE }), [items[1]]);
  assert.deepEqual(tagsIn(items), ['camping', 'blue']);
  assert.equal(titleOf(items[1]), 'camping');
  assert.deepEqual(cleanTags(['a,  b', 'A b', '', null, 'c']), ['a b', 'c']);
  for (const [text, n] of [
    ['12.5', 12.5],
    ['$12.50', 12.5],
    ['1,250', 1250],
    ['', null],
    ['  ', null],
    ['free', undefined],
    ['1.2.3', undefined],
    ['12,50', undefined],
    ['-3', undefined],
  ])
    assert.equal(priceOf(text), n, text);
});

test('the four cards are joined, and a page from before keeps them so', () => {
  const l = migrate({ v: LAYOUT_VERSION, ...structuredClone(INVENTORY) });
  assert.equal(l.cables.length, INVENTORY.cables.length);
  for (const c of INVENTORY.cables) assert.equal(refusal({ ...l, cables: [] }, c), '');
  assert.notEqual(refusal({ ...l, cables: [] }, { from: 'boxes', out: 'box', to: 'item', in: 'item' }), '');
  assert.deepEqual(portsOf({ app: 'inventory', part: 'constructor' }), { in: [], out: [] });
  const old = { ...l, v: 63, panes: l.panes.map(({ part, ...p }) => p), cables: [] };
  assert.deepEqual(
    migrate(keepLook(old, l)).panes.map((p) => p.part),
    l.panes.map((p) => p.part),
  );
  assert.equal(migrate(keepLook(old, l)).cables.length, l.cables.length);
});

test('one person’s unfinished photos don’t keep another’s from coming', (t) => {
  const { inv, add } = boot(t),
    bob = 'bob@example.com';
  const some = [add({ name: 'a' }), add({ name: 'b' })].map((r) => r.id);
  const start = (n, item, e = E) => inv.addPhoto(e, key(n), item, 0, 900, jpeg()).status;
  for (let n = 0; n < 10; n++) assert.equal(start(100 + n, some[n % 2]), 200);
  assert.equal(start(110, some[0]), 429);
  assert.equal(start(200, add({ name: 'c' }, bob).id, bob), 200);
});

test('a change is answered with what it did, and no more', (t) => {
  const { own, add, box } = boot(t);
  const b = box({ name: 'Attic' }).id,
    { id, rev } = add({ name: 'Lamp', box: b });
  add({ name: 'Rope' });
  const r = own.change(E, { do: 'item-set', id, qty: 3 });
  assert.deepEqual(r, {
    status: 200,
    id,
    was: rev + 1,
    rev: rev + 2,
    item: { id, name: 'Lamp', tags: [], qty: 3, paid: null, notes: '', box: b, photos: [] },
  });
  assert.deepEqual(own.change(E, { do: 'box-set', id: b, place: 'Left' }).box, {
    id: b,
    code: 'H-001',
    name: 'Attic',
    place: 'Left',
  });
  const out = own.change(E, { do: 'box-remove', id: b });
  assert.deepEqual(
    [out.item, out.box, out.items],
    [undefined, undefined, undefined],
    'its items changed too: read it all',
  );
  assert.equal(own.change(E, { do: 'item-set', id, qty: 4 }).item.box, null);
  assert.equal(own.change(E, { do: 'item-remove', id }).item, null);
});

test('the words of an inventory have a most, and what’s new needs room', (t) => {
  let full = '';
  const { own, db, add, box } = boot(t, { noRoom: (e, more) => (more > 0 ? full : '') });
  const one = add({ name: 'Lamp', notes: 'x\u0000y\u0007z' }).id;
  assert.equal(own.read(E).items[0].notes, 'xyz', 'nothing nobody can see');
  full = 'No room.';
  assert.deepEqual(own.change(E, { do: 'item-add', key: key(900), name: 'New' }), { status: 409, error: 'No room.' });
  assert.equal(own.change(E, { do: 'box-add', key: key(901) }).status, 409);
  assert.equal(
    own.change(E, { do: 'item-set', id: one, notes: 'More words' }).status,
    200,
    'what’s there always saves',
  );
  full = '';
  db.prepare('UPDATE desk_inv_items SET notes = ?').run('x'.repeat(MOST.text - 10));
  assert.equal(own.change(E, { do: 'item-add', key: key(902), name: 'One too many' }).status, 409);
  const b = box().id;
  assert.equal(own.change(E, { do: 'box-set', id: b, name: 'A long name' }).status, 507);
  assert.equal(own.change(E, { do: 'item-set', id: one, name: 'A longer name' }).status, 507);
  assert.equal(own.change(E, { do: 'item-set', id: one, notes: '' }).status, 200, 'fewer always do');
  assert.equal(own.change(E, { do: 'box-set', id: b, name: 'A long name' }).status, 200);
  assert.ok(kindsIn(db, E).find((k) => k.id === 'inventory-boxes').bytes > 11);
});

test('boxes made and removed over and over come to an end', (t) => {
  const { own, db } = boot(t);
  db.exec('BEGIN');
  for (let n = 0; n < MOST.codes; n++) {
    const r = own.change(E, { do: 'box-add', key: key(n) });
    assert.equal(r.status, 200);
    own.change(E, { do: 'box-remove', id: r.id });
  }
  db.exec('COMMIT');
  assert.equal(own.change(E, { do: 'box-add', key: key(9999) }).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM desk_inv_boxes').get().n, MOST.codes);
});
