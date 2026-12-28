// Boards that are only on a computer, without an account (home/mine.js), as a person uses them: a note, a new board, deleting one, and a file from the web.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../home/index.js';
import { playwright } from './open.js';
import { card, tab, until } from './use.js';

/** The program with a folder of its own, and a browser that it let in. */
async function atMine(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-mine-desk-')),
    home = await start({ folder: path.join(dir, 'mine'), mine: true, port: 0 }),
    browser = await (await playwright()).chromium.launch(),
    page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(),
    errors = [];
  t.after(async () => {
    await browser.close().catch(() => {});
    await home.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.stack || String(e)));
  await page.goto(home.ticket());
  await tab(page, 'desk').waitFor();
  const get = (p) => page.evaluate(async (at) => (await fetch(at)).json(), p),
    boards = async () => (await get('/desk/api/state')).boards;
  return { dir, home, page, errors, get, boards };
}

test('a note is written and kept, and boards are made and deleted, without an account', async (t) => {
  const { page, errors, get, boards } = await atMine(t);
  await page.getByRole('button', { name: 'Only on this computer' }).click();
  await page.getByText('only on this computer, and nowhere else').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByRole('button', { name: 'Hetu menu' }).click();
  await page.getByText('without an account').waitFor();
  await page.keyboard.press('Escape');

  await page.mouse.move(760, 400);
  await page.keyboard.press('a'); // the quick menu, which a double-click opens only once that's switched on
  await page
    .getByRole('menuitem', { name: 'Note' })
    .or(page.getByRole('button', { name: 'Note', exact: true }))
    .first()
    .click();
  const note = page.locator('.pane .notes');
  await note.waitFor();
  await page.locator('.notes :is([contenteditable], textarea, input):focus').waitFor();
  await page.keyboard.type('Bread and salt');
  const { notes } = await until(
    'the note',
    () => get('/desk/api/notes'),
    (r) => r.notes.length === 1,
  );
  await until(
    'its text',
    () => get(`/desk/api/notes/${notes[0].id}`),
    (r) => /Bread and salt/.test(`${r.note.title}${r.note.body}`),
  );

  await page.getByRole('button', { name: 'New board' }).click();
  await page.keyboard.press('Enter');
  const two = await until('two boards', boards, (b) => b.length === 2),
    made = two.find((b) => b.id !== 'desk');
  await tab(page, made.id).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete board…' }).click();
  await page.getByRole('button', { name: 'Delete board', exact: true }).click();
  await until('one board', boards, (b) => b.length === 1 && b[0].id === 'desk');
  assert.deepEqual(errors, []);
});

test('a file from the web opens on its board, with its note, and its prompt in sight', async (t) => {
  const { dir, home, page, errors } = await atMine(t),
    at = path.join(dir, 'hetu-board.json'),
    pane = (id, app, x, more = {}) => ({ id, app, x, y: 0, w: 480, h: 384, ...more });
  const layout = {
    v: 9,
    camera: { x: 40, y: 90, scale: 0.8 },
    panes: [pane('p-n', 'note', 0, { piece: 'note1' }), pane('p-a', 'ai', 560, { folded: true })],
    cables: [{ id: 'c1', from: 'p-n', out: 'text', to: 'p-a', in: 'text' }],
    deck: ['p-n', 'p-a'],
  };
  const doc = {
    hetu: 1,
    boards: [{ id: 'desk', name: 'From the web', position: 0, version: 1, layout }],
    notes: [{ id: 'note1', title: 'Rain', body: 'soft and grey', version: 1 }],
    cards: { 'p-a': { ask: 'Write a haiku', answer: 'Drops', answeredAt: 1000, by: 'Claude', at: 1 } },
  };
  fs.writeFileSync(at, JSON.stringify(doc));
  const r = await home.take(at);
  await page.goto(home.ticket(r.board));
  await page.locator(`.tab[data-board="${r.board}"][aria-current="page"]`).first().waitFor();
  await page.getByText('soft and grey').waitFor();
  const { panes } =
      home.state().mine &&
      (await page.evaluate(async () => (await fetch('/desk/api/state')).json())).boards.find((b) => b.id === r.board)
        .layout,
    ai = card(page, panes.find((p) => p.app === 'ai').id);
  await ai.getByText('Drops').waitFor();
  await until(
    'the prompt',
    () => ai.locator('textarea').first().inputValue(),
    (v) => v === 'Write a haiku',
  );
  assert.ok(await ai.locator('textarea').first().isVisible());
  assert.deepEqual(errors, []);
});
