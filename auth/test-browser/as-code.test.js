// "Translate to code…" in a stack's menu (desk/boards/as-code.js): the board Neotype Lab that comes with Hetu, as a stack, runs from its folder without Hetu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { openDesk } from './open.js';
import { unzip } from '../test/unzip.js';

const doc = JSON.parse(fs.readFileSync(new URL('../src/boards/neotype.hetu.json', import.meta.url), 'utf8')),
  { cards, cords } = doc.boards[0];
const PICTURES = process.env.PICTURES; // a folder to save pictures of it in

/** The folder on a disk, with its own small server. */
async function served(t, dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const port = 20000 + Math.floor(Math.random() * 20000),
    server = spawn(process.execPath, ['serve.mjs'], {
      cwd: path.join(dir, Object.keys(files)[0].split('/')[0]),
      env: { PORT: String(port) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  t.after(() => server.kill());
  await new Promise((r) => {
    server.stdout.once('data', r);
  });
  return `http://localhost:${port}/`;
}

test('a stack is saved as a folder, and its cards run from there and give what they gave on the board', async (t) => {
  const { page, errors, agent, saved, browser, dir } = await openDesk(t, [['b', 'B', { panes: [], cables: [] }]], {
    ai: true,
  });
  const ids = {};
  for (const c of cards.filter((c) => c.kind === 'made')) {
    const code = doc.code.find((x) => x.id === c.code),
      r = await agent('artifact_make', {
        board: 'b',
        name: code.name,
        about: `A test’s copy of ${code.name}.`,
        code: [code.code].flat().join('\n') + (code.name === 'Stroke' ? '<!-- For Fran -->' : ''),
        inlets: code.inlets,
        outlets: code.outlets,
      });
    assert.ok(r.card, JSON.stringify(r));
    ids[c.id] = r.card;
  }
  const board = await saved('b'),
    layout = structuredClone(board.layout);
  for (const c of cards) {
    const p = layout.panes.find((p) => p.id === ids[c.id]);
    if (p) Object.assign(p, { x: c.x, y: c.y, w: c.w, h: c.h, folder: 'stack' });
    else {
      ids[c.id] = 'press';
      layout.panes.push({ id: 'press', app: 'button', name: c.name, x: c.x, y: c.y, w: c.w, h: c.h, folder: 'stack' });
    }
  }
  layout.panes.push(
    { id: 'cam', app: 'camera', x: 0, y: 1248, w: 480, h: 360, folder: 'stack' },
    { id: 'stack', app: 'folder', title: 'Neotype', x: 0, y: 0, w: 640, h: 480, open: true },
  );
  layout.cables = cords.map((c) => ({ ...c, from: ids[c.from], to: ids[c.to] }));
  layout.camera = { x: 60, y: 90, scale: 0.5 };
  const put = await page.evaluate(
    async ({ version, layout }) => {
      const r = await fetch('/desk/api/boards/b', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'B', version, layout }),
      });
      return r.ok ? '' : r.text();
    },
    { version: board.version, layout },
  );
  assert.equal(put, '');
  await page.evaluate(
    (all) =>
      Promise.all(
        all.map(([id, state]) =>
          fetch(`/desk/api/made/cards/${id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ state }),
          }),
        ),
      ),
    cards.filter((c) => c.saved).map((c) => [ids[c.id], c.saved]),
  );
  await page.reload();
  await page.locator('.tab[data-board="b"]').first().click();
  await page.waitForTimeout(5000); // the cards run, and say what they give
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/board.png` });
  await page.locator('.pane[data-id="stack"]').getByText('Neotype', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More' }).click();
  if (PICTURES) await page.screenshot({ path: `${PICTURES}/menu.png` });
  await page.getByRole('menuitem', { name: 'Translate to code…' }).click();
  const win = page.getByRole('dialog', { name: 'Translate “Neotype” to code' });
  await win.waitFor({ timeout: 60_000 }); // eighteen cards draw meanwhile, on a computer without a graphics card
  if (PICTURES)
    for (const [name, colorScheme, width, height] of [
      ['window', 'light', 1440, 900],
      ['window-dark', 'dark', 1440, 900],
      ['window-phone', 'light', 390, 780],
      ['window-narrow', 'dark', 320, 640],
    ]) {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${PICTURES}/${name}.png` });
    }
  await win.getByText('Webcam').waitFor();
  await win.getByText(/Your name, in its code/).waitFor();
  assert.deepEqual(errors, []);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    win.getByRole('button', { name: 'Download' }).click(),
  ]);
  assert.equal(file.suggestedFilename(), 'neotype.zip');
  const files = unzip(fs.readFileSync(await file.path()));

  const at = await served(t, path.join(dir, 'folder'), files),
    alone = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(),
    said = [],
    asked = [];
  alone.on('pageerror', (e) => said.push(String(e)));
  alone.on('console', (m) => m.type() === 'error' && said.push(m.text()));
  alone.on('request', (r) => asked.push(r.url()));
  const as = (host) =>
    new Promise((done, fail) => {
      http.get(`${at}saved.json`, { headers: { host } }, (r) => done(r.resume().statusCode)).on('error', fail);
    });
  assert.deepEqual([await as('other.example'), await as(new URL(at).host)], [403, 200], 'only by its own name');
  await alone.goto(`${at}check.html`);
  await alone.locator('html[data-check="done"]').waitFor();
  const rows = await alone.locator('tbody tr').allInnerTexts();
  if (PICTURES) await alone.screenshot({ path: `${PICTURES}/check.png`, fullPage: true });
  assert.ok(rows.length >= 4, rows.join('\n'));
  assert.deepEqual(
    rows.filter((r) => !r.endsWith('The same')),
    [],
  );
  await alone.goto(at);
  await alone.waitForTimeout(2500);
  if (PICTURES) {
    await alone.screenshot({ path: `${PICTURES}/alone.png`, fullPage: true });
    await alone.emulateMedia({ colorScheme: 'dark' });
    await alone.setViewportSize({ width: 390, height: 780 });
    await alone.waitForTimeout(1000);
    await alone.getByRole('region', { name: 'Camera' }).scrollIntoViewIfNeeded();
    await alone.waitForTimeout(1500);
    await alone.screenshot({ path: `${PICTURES}/alone-phone.png` });
  }
  // A press goes along its cord, and what a card saves is there again after a reload.
  const kept = () => alone.evaluate(() => JSON.parse(Object.values(localStorage)[0] || '{}').palette ?? null),
    was = JSON.stringify(await kept());
  await alone.getByRole('button', { name: 'New colors' }).click();
  await alone.waitForTimeout(1000);
  const now = JSON.stringify(await kept());
  assert.notEqual(now, was);
  await alone.reload();
  await alone.waitForTimeout(1500);
  assert.equal(JSON.stringify(await kept()), now);
  assert.deepEqual(said, []);
  assert.deepEqual(
    asked.filter((u) => !u.startsWith(at) && !/^(data|blob|about):/.test(u)),
    [],
  );
});
