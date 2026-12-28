// The inventory cards (cards/inventory.js), used as a person would: a box, an item with a photo, changes in place, and what's removed put back.
// PICS=folder also makes pictures of them, with made-up items.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INVENTORY } from '../desk/cards/inventory-rules.js';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const BOARD = ['inv', 'Inventory', { ...structuredClone(INVENTORY), camera: { x: 40, y: 80, scale: 0.8 } }];
const read = async (page, base) => (await page.request.get(`${base}/desk/api/inventory`)).json();
async function opened(t, more = {}) {
  const got = await openDesk(t, [BOARD], more);
  await tab(got.page, 'inv').click();
  await card(got.page, 'boxes').getByRole('button', { name: 'New box' }).waitFor();
  return { ...got, now: () => read(got.page, got.base) };
}
/** A photo to choose, drawn by the page. */
const picture = async (page, colour) => ({
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate((c) => {
      const x = document.createElement('canvas');
      x.width = 2000;
      x.height = 1500;
      const g = x.getContext('2d');
      g.fillStyle = c;
      g.fillRect(0, 0, 2000, 1500);
      return x.toDataURL('image/png').split(',')[1];
    }, colour),
    'base64',
  ),
});

test('a box, an item with photos, changed in place, removed and put back', async (t) => {
  const { page, errors, now } = await opened(t);
  const boxes = card(page, 'boxes'),
    items = card(page, 'items'),
    item = card(page, 'item'),
    add = card(page, 'add');
  await item.getByText('Pick an item in the list.').waitFor();

  await boxes.getByRole('button', { name: 'New box' }).click();
  await boxes.getByLabel('Name of the box').fill('Camping');
  await boxes.getByLabel('Where it is').fill('Attic');
  await boxes.getByLabel('Where it is').press('Enter');
  await until('the box is kept', now, (x) => x.boxes[0]?.name === 'Camping' && x.boxes[0].place === 'Attic');

  assert.equal(await add.getByRole('button', { name: 'Add', exact: true }).isDisabled(), true, 'nothing to add yet');
  await add.locator('input[type="file"]').setInputFiles([await picture(page, '#c43'), await picture(page, '#36a')]);
  await add.getByLabel('Add a tag').fill('cooking');
  await add.getByLabel('Add a tag').press('Enter');
  await add.getByRole('button', { name: 'One more' }).click();
  await add.getByRole('button', { name: 'Add', exact: true }).click();
  await add.getByText('Added cooking').waitFor();
  const one = (await now()).items[0];
  assert.deepEqual([one.qty, one.tags, one.photos.length, one.box], [2, ['cooking'], 2, (await now()).boxes[0].id]);

  await items.getByRole('button', { name: 'cooking' }).click();
  await item.getByLabel('Name', { exact: true }).fill('Enamel mugs');
  await until('its name is kept', now, (x) => x.items[0].name === 'Enamel mugs');
  await item.getByLabel('Paid for each').fill('$4.50');
  await item.getByLabel('Paid for each').press('Enter');
  await until('and the price', now, (x) => x.items[0].paid === 4.5);
  await item.getByLabel('Paid for each').fill('lots');
  await item.getByLabel('Paid for each').press('Enter');
  await item.getByText('A price is a number').waitFor();
  assert.equal((await now()).items[0].paid, 4.5);
  await item.getByRole('button', { name: 'Photo 2' }).click();
  await item.getByRole('button', { name: 'Make this the first photo' }).click();
  await until('the photos change places', now, (x) => x.items[0].photos[0] === one.photos[1]);
  await item.getByRole('button', { name: 'Delete this photo' }).click();
  await until('one photo is left', now, (x) => x.items[0].photos.length === 1);
  await item.getByLabel('Box', { exact: true }).selectOption('');
  await until('it’s in no box', now, (x) => x.items[0].box === null);

  await items.getByText('Nothing in here yet.').waitFor();
  await boxes.getByRole('button', { name: 'Everything' }).click();
  await items.getByRole('button', { name: 'Enamel mugs' }).waitFor();
  await items.getByLabel('Find an item').fill('tent');
  await items.getByText('No item fits.').waitFor();
  await items.getByLabel('Find an item').fill('mug');

  await item.getByRole('button', { name: 'One fewer' }).click();
  await item.getByRole('button', { name: 'One fewer' }).click();
  await item.getByRole('button', { name: 'Remove', exact: true }).click();
  await until('it’s gone', now, (x) => !x.items.length);
  await item.getByRole('button', { name: 'Put it back' }).click();
  await until('and back', now, (x) => x.items[0]?.name === 'Enamel mugs');
  assert.deepEqual(errors, []);
});

test('what’s typed while Hetu can’t be reached is sent when it can', async (t) => {
  const { page, now, base } = await opened(t);
  await page.request.post(`${base}/desk/api/inventory`, {
    data: { do: 'item-add', key: 'a'.repeat(32), name: 'Lamp' },
    headers: { origin: base },
  });
  await page.reload();
  await card(page, 'items').getByRole('button', { name: 'Lamp' }).click();
  await page.route('**/desk/api/inventory', (r) => r.abort());
  const item = card(page, 'item');
  await item.getByLabel('Notes').fill('Blue shade');
  await item.getByText('Not saved yet').waitFor();
  assert.equal(await item.getByLabel('Notes').inputValue(), 'Blue shade');
  await page.unroute('**/desk/api/inventory');
  await item.getByRole('button', { name: 'Try again' }).click();
  await until('it’s kept', now, (x) => x.items[0].notes === 'Blue shade');
  await until(
    'and says nothing more',
    () => item.getByText('Not saved yet').isVisible(),
    (x) => !x,
  );
});

test('what doesn’t go to plan: a photo that can’t be read, no connection, and things pressed quickly after each other', async (t) => {
  const { page, now, base, errors } = await opened(t);
  const post = async (data) =>
    (await page.request.post(`${base}/desk/api/inventory`, { data, headers: { origin: base } })).json();
  const key = (n) => String(n).repeat(32);
  const attic = (await post({ do: 'box-add', key: key(1) })).id,
    garage = (await post({ do: 'box-add', key: key(2) })).id;
  await post({ do: 'box-set', id: attic, name: 'Attic' });
  await post({ do: 'box-set', id: garage, name: 'Garage' });
  const lamp = (await post({ do: 'item-add', key: key(3), name: 'Lamp', qty: 3, box: attic })).id;
  await post({ do: 'item-add', key: key(4), name: 'Rope', box: garage });
  await page.reload();
  const boxes = card(page, 'boxes'),
    items = card(page, 'items'),
    item = card(page, 'item'),
    add = card(page, 'add');

  // One of two photos can't be read: the other gets through, and the next item can be added.
  await add
    .locator('input[type="file"]')
    .setInputFiles([
      { name: 'odd.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') },
      await picture(page, '#c43'),
    ]);
  await add.getByLabel('Name').fill('Mugs');
  await add.getByRole('button', { name: 'Add', exact: true }).click();
  await add.getByText('odd.heic can’t be read').waitFor();
  assert.equal((await now()).items.find((x) => x.name === 'Mugs').photos.length, 1);
  await add.getByRole('button', { name: 'Leave out' }).click();
  await add.getByLabel('Name').fill('Bowl');
  assert.equal(await add.getByRole('button', { name: 'Add', exact: true }).isDisabled(), false);

  // A box chosen by hand holds until another is picked on the Boxes card.
  await add.getByLabel('Box', { exact: true }).selectOption(String(garage));
  await add.getByLabel('Name').fill('Big bowl');
  assert.equal(await add.getByLabel('Box', { exact: true }).inputValue(), String(garage));
  await boxes.getByRole('button', { name: 'Attic' }).click();
  assert.equal(await add.getByLabel('Box', { exact: true }).inputValue(), String(attic));

  // Removed right after a change: the change is kept with it, and nothing complains.
  await items.getByRole('button', { name: 'Lamp' }).click();
  await item.getByLabel('Notes').fill('Blue shade');
  await item.getByLabel('Pieces', { exact: true }).fill('0');
  await item.getByLabel('Pieces', { exact: true }).press('Enter');
  await item.getByRole('button', { name: 'Remove', exact: true }).click();
  await item.getByRole('button', { name: 'Put it back' }).click();
  await until('it’s back with its note', now, (x) => x.items.find((y) => y.id === lamp)?.notes === 'Blue shade');
  assert.equal(await page.getByText('isn’t there any more').count(), 0);

  // A box's name typed without a connection, and a box put back without one.
  await page.route('**/desk/api/inventory', (r) => r.abort());
  await boxes.getByLabel('Name of the box').fill('Loft');
  await boxes.getByLabel('Name of the box').press('Enter');
  await boxes.getByText('Not saved yet').waitFor();
  assert.equal(await boxes.getByLabel('Name of the box').inputValue(), 'Loft');
  await page.unroute('**/desk/api/inventory');
  await boxes.getByRole('button', { name: 'Try again' }).click();
  await until('the name is kept', now, (x) => x.boxes[0].name === 'Loft');
  await boxes.getByRole('button', { name: /^Remove the box/ }).click();
  await boxes.getByText('Removed Loft').waitFor();
  await page.route('**/desk/api/inventory', (r) => r.abort());
  await boxes.getByRole('button', { name: 'Put the box back' }).click();
  await boxes.getByText('can’t be reached').first().waitFor();
  await page.unroute('**/desk/api/inventory');
  await boxes.getByRole('button', { name: 'Put the box back' }).click();
  await until('the box is back', now, (x) => x.boxes.some((b) => b.name === 'Loft'));

  // Without its cord, the list shows everything at once.
  await boxes.getByRole('button', { name: 'Garage' }).click();
  await until(
    'only what’s in it',
    () => items.getByRole('button', { name: 'Lamp' }).count(),
    (n) => n === 0,
  );
  const at = await page
    .locator('.cord .cord-line')
    .first()
    .evaluate((p) => {
      const m = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM());
      return { x: m.x, y: m.y };
    });
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page
    .getByRole('menuitem', { name: /^Unplug/ })
    .last()
    .click();
  await items.getByRole('button', { name: 'Lamp' }).waitFor({ timeout: 3000 });

  // Changed on another device meanwhile: a change here brings that in too.
  await post({ do: 'item-add', key: key(5), name: 'Ladder' });
  await items.getByRole('button', { name: 'Lamp' }).click();
  await item.getByRole('button', { name: 'One more' }).click();
  await items.getByRole('button', { name: 'Ladder' }).waitFor({ timeout: 4000 });

  // No room for one item's words: they stay in the field, others still save, and the item can go.
  const rope = (await now()).items.find((x) => x.name === 'Rope').id;
  await page.route('**/desk/api/inventory', (r) => {
    const b = r.request().postDataJSON();
    return b?.do === 'item-set' && b.id === rope
      ? r.fulfill({ status: 507, json: { error: 'Shorten some notes first.' } })
      : r.continue();
  });
  await items.getByRole('button', { name: 'Rope' }).click();
  await item.getByLabel('Notes').fill('Long');
  await item.getByText('Not saved yet: Shorten some notes first.').waitFor();
  assert.equal(await item.getByLabel('Notes').inputValue(), 'Long');
  await items.getByRole('button', { name: 'Lamp' }).click();
  await item.getByLabel('Notes').fill('');
  await until('another is saved', now, (x) => x.items.find((y) => y.id === lamp).notes === '');
  await items.getByRole('button', { name: 'Rope' }).click();
  await item.getByLabel('Pieces', { exact: true }).fill('0');
  await item.getByLabel('Pieces', { exact: true }).press('Enter');
  await item.getByRole('button', { name: 'Remove', exact: true }).click();
  await until('it’s gone', now, (x) => !x.items.some((y) => y.id === rope));
  await page.unroute('**/desk/api/inventory');

  // What's typed just before the page goes is kept.
  await items.getByRole('button', { name: 'Lamp' }).click();
  await item.getByLabel('Notes').fill('Green shade');
  await page.reload();
  await until('the note is kept', now, (x) => x.items.find((y) => y.id === lamp).notes === 'Green shade');
  assert.deepEqual(errors, []);
});

test('the add menu puts all four on a board, joined', async (t) => {
  const { page, saved, errors } = await openDesk(t, [['bare', 'Bare', { panes: [] }]]);
  await tab(page, 'bare').click();
  await page.waitForTimeout(500);
  await page.mouse.move(800, 500);
  await page.keyboard.press('a');
  await page.getByRole('menuitem', { name: 'More' }).click();
  await page.keyboard.type('inventory');
  await page.locator('.panel li button', { hasText: 'Boxes and items of your own' }).first().click();
  const l = await until(
    'they’re kept',
    async () => (await saved('bare')).layout,
    (x) => x.panes.length === 4,
  );
  assert.deepEqual(l.panes.map((p) => p.part).sort(), ['add', 'boxes', 'item', 'items']);
  assert.equal(l.cables.length, 3);
  assert.deepEqual(errors, []);
});

const PICS = process.env.PICS;
test('pictures', { skip: !PICS }, async (t) => {
  const { items } = await import(process.env.ITEMS);
  const { page, base } = await opened(t, { viewport: { width: 1366, height: 1024 }, scale: 2 });
  const post = async (data) =>
    (await page.request.post(`${base}/desk/api/inventory`, { data, headers: { origin: base } })).json();
  const key = (n) => String(n).padStart(32, '0'),
    ids = {};
  for (const [n, [name, place]] of [
    ['Camping kit', 'Attic, left'],
    ['Workbench', 'Garage'],
    ['', ''],
  ].entries())
    ids[name] = (await post({ do: 'box-add', key: key(n + 1), name, place })).id;
  for (const [n, x] of items.entries()) {
    const { id } = await post({
      do: 'item-add',
      key: key(100 + n),
      name: x.name,
      qty: x.qty,
      tags: x.tags,
      notes: x.notes,
      box: n > 5 ? ids.Workbench : ids[x.box],
    });
    if (!x.photo) continue;
    const raw = fs.readFileSync(path.join(path.dirname(new URL(process.env.ITEMS).pathname), 'ph', `${x.photo}.jpg`)),
      p = key(200 + n);
    for (let at = 0; at < raw.length; at += 48000)
      await page.request.put(`${base}/desk/api/inventory/photos/${p}?item=${id}&from=${at}&of=${raw.length}`, {
        data: raw.subarray(at, at + 48000),
        headers: { origin: base },
      });
  }
  if (process.env.DARK) await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await card(page, 'boxes').getByRole('button', { name: 'Camping kit' }).click();
  await card(page, 'items').getByRole('button', { name: 'Gas stove' }).click();
  await page.waitForTimeout(1500);
  const suffix = process.env.DARK ? '-dark' : '';
  await page.screenshot({ path: path.join(PICS, `ipad${suffix}.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForTimeout(1500);
  for (const id of ['boxes', 'items', 'item', 'add']) {
    await card(page, id).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(PICS, `phone-${id}${suffix}.png`) });
  }
});
