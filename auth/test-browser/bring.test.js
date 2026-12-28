// Their things from Invento, copied in on the Boxes card (cards/inventory-bring.js), as a person would: look first, press, and go on when it stopped halfway.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { INVENTORY } from '../desk/cards/inventory-rules.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const BOARD = ['inv', 'Inventory', { ...structuredClone(INVENTORY), camera: { x: 40, y: 80, scale: 0.8 } }];
// The smallest PNG there is that Hetu takes for a picture: one red dot, with a note to make it long enough.
const DOT = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
    'base64',
  ),
  Buffer.alloc(100),
]);

/** Invento's MCP as far as Hetu asks it. it.stop: from which photo on it can't be reached. */
async function invento(t) {
  const it = { stop: Infinity, seen: [] };
  const items = [
    { id: 1, title: 'Stove', tags: ['gas'], qty: 2, box: { code: 'F-001' }, inventory_id: 1, photos: 'yes' },
    {
      id: 2,
      title: 'Mugs',
      tags: [],
      qty: 4,
      purchase_price: 3,
      box: { code: 'F-001' },
      inventory_id: 1,
      photos: 'yes',
    },
    { id: 3, title: 'Pegs', tags: [], qty: 12, box: null, inventory_id: 1, photos: 'none' },
  ];
  const says = {
    whoami: () => ({ inventories: [{ id: 1, yours: true }] }),
    list_boxes: () => ({ boxes: [{ code: 'F-001', name: 'Camping', place: 'Attic', inventory_id: 1 }] }),
    search_items: () => ({ items }),
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const x of req) body += x;
    const { id, params } = JSON.parse(body),
      { name, arguments: args } = params,
      claims = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'));
    it.seen.push([claims.email, name]);
    let content;
    if (name === 'view_photos') {
      if (args.item_id >= it.stop) return void res.writeHead(400).end();
      const ids = [args.item_id * 10, args.item_id * 10 + 1];
      content = [
        { type: 'text', text: `x: 2 photos (ids ${ids.join(', ')})` },
        ...ids.slice(0, args.max).map(() => ({ type: 'image', mimeType: 'image/png', data: DOT.toString('base64') })),
      ];
    } else content = [{ type: 'text', text: JSON.stringify(says[name]()) }];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { content } }));
  });
  await new Promise((r) => {
    server.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  it.env = () => ({
    APP_INVENTO_EMAILS: ME,
    APP_INVENTO_HOSTS: 'invento.example',
    APP_INVENTO_RESOURCES: url,
    APP_INVENTO_MCP: url,
  });
  return it;
}

test('their things from Invento: what will come, bringing it in, and going on after it stopped', async (t) => {
  const there = await invento(t),
    { page, base, errors } = await openDesk(t, [BOARD], { env: there.env }),
    now = async () => (await page.request.get(`${base}/desk/api/inventory`)).json();
  await tab(page, 'inv').click();
  const boxes = card(page, 'boxes');
  await boxes.getByRole('button', { name: 'Bring in from Invento' }).click();
  await boxes.getByText('Camping').waitFor();
  assert.match(await boxes.locator('.inv-bring ul').innerText(), /Camping\s*F-001\s*2\s*In no box\s*1/);
  assert.deepEqual((await now()).items, [], 'only shown so far');

  there.stop = 2;
  // The page tries a few times, with waits between them that a test needn't sit through.
  await page.clock.install();
  await boxes.getByRole('button', { name: 'Bring in', exact: true }).click();
  await until(
    'it gives up on the second',
    async () => {
      await page.clock.runFor(5000);
      return boxes.getByText('you can go on from there').isVisible();
    },
    (x) => x,
    30_000,
  );
  const first = await now();
  assert.deepEqual(
    first.items.map((x) => [x.name, x.qty, x.paid, x.photos.length]),
    [
      ['Pegs', 12, null, 0],
      ['Mugs', 4, 3, 0],
      ['Stove', 2, null, 2],
    ],
  );
  await boxes.getByText('1 item still misses photos.').waitFor();

  there.stop = Infinity;
  await boxes.getByRole('button', { name: 'Go on' }).click();
  await boxes.getByText('The photos are here').waitFor();
  const all = await now();
  assert.deepEqual(
    all.items.map((x) => x.photos.length),
    [0, 2, 2],
  );
  assert.equal(all.boxes[0].code, 'F-001');

  await boxes.getByRole('button', { name: 'Back to the boxes' }).click();
  await boxes.getByRole('button', { name: 'Camping' }).waitFor();
  await boxes.getByRole('button', { name: 'Bring in your things' }).click();
  await boxes.getByText('Nothing new in Invento').waitFor();
  assert.equal(await boxes.getByRole('button', { name: 'Bring in', exact: true }).isVisible(), false);
  assert.ok(there.seen.every(([who]) => who === ME));
  assert.deepEqual(errors, []);
});

test('without Invento there’s no button for it', async (t) => {
  const { page } = await openDesk(t, [BOARD]);
  await tab(page, 'inv').click();
  await card(page, 'boxes').getByRole('button', { name: 'New box' }).waitFor();
  assert.equal(await card(page, 'boxes').getByRole('button', { name: 'Bring in' }).isVisible(), false);
});
