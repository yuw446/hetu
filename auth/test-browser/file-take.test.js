// Files dragged onto cards that take files (desk/shared/take-drop.js, desk/custom/dropped.js), with the browser's own drag, which goes to the page under it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePieces } from '../test/pieces.js';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8YSPHgA0wYRUdtBIA5/4BMgbyM6kAAAAASUVORK5CYII=';
const PATCH =
  '#N canvas 0 0 200 200 12;\n#X obj 10 10 osc~ 440;\n#X obj 10 40 dac~;\n#X connect 0 0 1 0;\n#X connect 0 0 1 1;\n';

async function dragging(t, panes, options = {}) {
  const { cables = [], ...more } = options;
  const g = await openDesk(t, [['own', 'Own', { camera: { x: 40, y: 60, scale: 1 }, panes, cables }]], {
    viewport: { width: 1500, height: 900 },
    ...more,
    pieces: await makePieces().listen(t),
  });
  await tab(g.page, 'own').click();
  await g.page.locator('.stage').waitFor();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-drag-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name, body) => {
    fs.writeFileSync(path.join(dir, name), body);
    return path.join(dir, name);
  };
  const files = {
    png: file('red.png', Buffer.from(PNG, 'base64')),
    pd: file('tone.pd', PATCH),
    csv: file('rows.csv', 'a,b\n1,2\n'),
    webm: new URL('./media/red.webm', import.meta.url).pathname,
  };
  const cdp = await g.page.context().newCDPSession(g.page);
  const types = { png: 'image/png', csv: 'text/csv', webm: 'video/webm', pd: '' };
  /** Hold files over the middle of a card, a while as a hand does, and let go unless told not to. */
  async function drag(id, kinds, { drop = true, look = null } = {}) {
    const r = await card(g.page, id).boundingBox(),
      at = { x: r.x + r.width / 2, y: r.y + r.height / 2 },
      data = {
        items: kinds.map((k) => ({ mimeType: types[k], data: '' })),
        files: kinds.map((k) => files[k]),
        dragOperationsMask: 1,
      };
    const send = (type) => cdp.send('Input.dispatchDragEvent', { type, ...at, data });
    await send('dragEnter');
    for (let i = 0; i < 6; i++) {
      await send('dragOver');
      await g.page.waitForTimeout(60);
    }
    await look?.();
    await send(drop ? 'drop' : 'dragCancel');
  }
  const layout = async () => (await g.saved('own')).layout,
    ringed = (id) => card(g.page, id).evaluate((x) => !!x.querySelector('.drop-here'));
  return { ...g, drag, layout, ringed };
}

test('Image or video, Pd patch and Sample take a file that fits, and the board gets the rest', async (t) => {
  const { page, drag, layout, ringed, errors } = await dragging(t, [
    { id: 'pic', app: 'media', x: 0, y: 0, w: 360, h: 300 },
    { id: 'pd', app: 'pd', x: 400, y: 0, w: 360, h: 300 },
    { id: 'tape', app: 'sample', x: 0, y: 360, w: 360, h: 260 },
  ]);
  for (const id of ['pic', 'pd', 'tape']) await card(page, id).locator('.card-root').waitFor();
  await drag('pic', ['png'], {
    look: async () => {
      assert.ok(await ringed('pic'), 'a line round the card while the file is over it');
      if (PICS) await page.screenshot({ path: `${PICS}/over-${t.name.length}.png` });
    },
  });
  await card(page, 'pic').locator('canvas:not([hidden])').waitFor();
  assert.ok(!(await ringed('pic')));
  assert.equal((await layout()).panes.length, 3, 'no card is made for it');

  await drag('pd', ['pd']);
  await card(page, 'pd').getByRole('button', { name: 'Open another patch' }).waitFor();

  // A table is nothing for these, so it's the board's, as before.
  await drag('pic', ['csv'], { look: async () => assert.ok(!(await ringed('pic'))) });
  await until('the table has a card', async () => (await layout()).panes.some((p) => p.title === 'rows.csv'), Boolean);
  await card(page, 'pic').locator('canvas:not([hidden])').waitFor();

  // One goes in, and what's left has a card of its own.
  await drag('pic', ['webm', 'png']);
  await card(page, 'pic').locator('video:not([hidden])').waitFor();
  await until('the picture too', async () => (await layout()).panes.some((p) => p.title === 'red.png'), Boolean);
  assert.deepEqual(errors, []);
});

test('a custom card takes a file in its file field, and passes on what it has no use for', async (t) => {
  const { page, agent, drag, layout, ringed, errors } = await dragging(t, [], { ai: true });
  const made = async (name, code, more = {}) => {
    const r = await agent('artifact_make', { board: 'own', width: 312, height: 216, name, about: name, code, ...more });
    assert.ok(r.card, JSON.stringify(r));
    await card(page, r.card).frameLocator('iframe').locator('#said').waitFor();
    return r.card;
  };
  const shows = `const show = (how, f) => { document.getElementById('said').textContent = how + ' ' + [...f].map((x) => x.name).join(); };`;
  const field = await made(
      'Field',
      `<p id="said">-</p><button onclick="document.getElementById('f').click()">Choose</button><input id="f" type="file" accept="image/*,.csv" hidden>
      <script>${shows} document.getElementById('f').addEventListener('change', (e) => show('chosen', e.target.files));</script>`,
    ),
    own = await made(
      'Own',
      `<p id="said">-</p><input type="file"><script>${shows}
      addEventListener('dragover', (e) => e.preventDefault());
      addEventListener('drop', (e) => { e.preventDefault(); show('dropped', e.dataTransfer.files); });</script>`,
    ),
    none = await made('None', '<p id="said">-</p>'),
    reads = await made(
      'Reads',
      `<p id="said">-</p><script>${shows} hetu.on('file', (f) => show('cord', f));</script>`,
      { inlets: [{ name: 'file', type: 'file', label: 'File', takes: 'one' }] },
    );
  const said = (id, words) =>
    until(
      words,
      () => card(page, id).frameLocator('iframe').locator('#said').textContent(),
      (x) => x === words,
    );

  await drag(field, ['png'], {
    look: async () => {
      assert.ok(await ringed(field), 'a line round the card');
      if (PICS) await page.screenshot({ path: `${PICS}/custom-over.png` });
    },
  });
  await said(field, 'chosen red.png');
  await until(
    'the line goes',
    () => ringed(field),
    (x) => !x,
  );
  await drag(field, ['csv']);
  await said(field, 'chosen rows.csv');
  await drag(own, ['png'], { look: async () => assert.ok(!(await ringed(own))) });
  await said(own, 'dropped red.png');

  const files = async () => (await layout()).panes.filter((p) => p.app === 'file').map((p) => p.title);
  const before = (await files()).filter((x) => x === 'red.png').length;
  await drag(none, ['png']);
  await until(
    'the board gets it',
    async () => (await files()).filter((x) => x === 'red.png').length,
    (n) => n === before + 1,
  );
  await drag(reads, ['csv']);
  await said(reads, 'cord rows.csv');
  // While the board's controls are locked, a file changes nothing in it.
  await page.locator('.board-set:not(.board-lock, .board-xray)').first().click();
  await page.getByRole('menuitem', { name: 'Lock the controls' }).click();
  await page.locator('.stage.clamped').waitFor();
  await drag(field, ['png'], { look: async () => assert.ok(!(await ringed(field))) });
  await page.waitForTimeout(300);
  await said(field, 'chosen rows.csv');
  await until(
    'its page can be pressed again',
    () => page.locator('.files-pass').count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});

test('photos go to the inventory’s cards, and a newer file on the list of versions', async (t) => {
  const { page, drag, layout, errors } = await dragging(
    t,
    [
      { id: 'items', app: 'inventory', part: 'items', x: 0, y: 0, w: 360, h: 420 },
      { id: 'item', app: 'inventory', part: 'item', x: 400, y: 0, w: 360, h: 420 },
      { id: 'add', app: 'inventory', part: 'add', x: 800, y: 0, w: 360, h: 420 },
      { id: 'file', app: 'file', x: 0, y: 460, w: 408, h: 300 },
    ],
    { cables: [{ from: 'items', out: 'item', to: 'item', in: 'item' }] },
  );
  await card(page, 'add').getByText('Take or choose a photo').waitFor();
  await drag('add', ['png'], {
    look: async () => PICS && page.screenshot({ path: `${PICS}/add-over.png` }),
  });
  await card(page, 'add').getByAltText('Photo 1').waitFor();
  await card(page, 'add').getByLabel('Name').fill('Lamp');
  await card(page, 'add').getByRole('button', { name: 'Add', exact: true }).click();
  await card(page, 'add').getByText('Added Lamp').waitFor();
  await card(page, 'items').getByRole('button', { name: 'Lamp' }).click();
  await card(page, 'item').getByAltText('Lamp, photo 1').waitFor();
  await drag('item', ['png']);
  await card(page, 'item').getByRole('button', { name: 'Photo 2' }).waitFor();
  assert.equal((await layout()).panes.length, 4);

  await drag('file', ['png']);
  const file = card(page, 'file');
  await file.getByRole('button', { name: 'Content version history' }).click();
  await file.getByText('Replace with a new version').waitFor();
  await drag('file', ['csv'], { look: async () => PICS && page.screenshot({ path: `${PICS}/version-over.png` }) });
  await until(
    'it’s the next version',
    async () => (await layout()).panes.find((p) => p.id === 'file').title,
    (x) => x === 'rows.csv',
  );
  assert.equal((await layout()).panes.length, 4);
  assert.deepEqual(errors, []);
});
