// A new note opens to write in at once, with its name, tags and other options closed (desk/notes/notes.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICTURES = process.env.PICTURES; // a folder, to look at it

/** An empty note card on a board, over a notes service that makes one note. */
async function newNote(t, w, how = {}) {
  const note = {
    id: 'n10000000000',
    title: 'Untitled note',
    body: '',
    tags: [],
    version: 1,
    updated: '2026-12-28T00:00:00Z',
  };
  const service = http.createServer(async (req, res) => {
    let sent = '';
    for await (const part of req) sent += part;
    if (req.method === 'PUT' && req.url.startsWith(`/desk/notes/${note.id}`))
      Object.assign(note, JSON.parse(sent), { version: note.version + 1 });
    const sizes = { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } },
      one = req.method !== 'GET' || req.url.startsWith(`/desk/notes/${note.id}`);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url === '/desk/sizes' ? sizes : one ? { note } : { notes: [] }));
  });
  await new Promise((r) => {
    service.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  const desk = await openDesk(
    t,
    [
      [
        'new',
        'New',
        { camera: { x: 60, y: 90, scale: 1 }, panes: [{ id: 'a', app: 'note', empty: true, x: 200, y: 0, w, h: 360 }] },
      ],
    ],
    { pieces: `http://127.0.0.1:${service.address().port}`, ...how },
  );
  await tab(desk.page, 'new').click();
  const it = card(desk.page, 'a');
  await it.getByRole('button', { name: 'Write a new note' }).click();
  await it.locator('.notes.writing').waitFor();
  return { ...desk, note, it };
}

for (const w of [480, 240])
  test(`a new note ${w}px wide starts in its text, with its options closed`, async (t) => {
    const { page, errors, note, it } = await newNote(t, w),
      about = it.locator('.notes-about'),
      tune = it.getByRole('button', { name: 'Name, tags and more' });
    assert.equal(await about.isVisible(), false);
    assert.equal(await tune.getAttribute('aria-expanded'), 'false');
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/new-${w}.png` });

    await page.keyboard.type('Milk and rice');
    await until(
      'the words are in its text',
      () => note.body,
      (b) => b.trim() === 'Milk and rice',
    );
    assert.equal(note.title, 'Untitled note');

    await tune.click();
    assert.equal(await about.isVisible(), true);
    assert.equal(await tune.getAttribute('aria-expanded'), 'true');
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/open-${w}.png` });
    await it.getByRole('textbox', { name: 'Name' }).fill('Shopping');
    await until(
      'it has its name',
      () => note.title,
      (x) => x === 'Shopping',
    );
    assert.deepEqual(errors, []);
  });
