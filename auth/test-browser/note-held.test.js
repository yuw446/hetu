// A note on a board in play mode is only read: a tap doesn't open the box to write in, nor a tablet's keyboard (desk/notes/note-held.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const BODY = 'Some words to read.\n\n- [ ] One\n\n> - [ ] In a quote\n\n[A link](#there)\n';

/** A notes service with this one note in it, and a board that shows it. */
async function noteDesk(t, note, how = {}) {
  const service = http.createServer(async (req, res) => {
    let sent = '';
    for await (const part of req) sent += part;
    if (req.method === 'PUT' && req.url.startsWith(`/desk/notes/${note.id}`))
      Object.assign(note, { body: JSON.parse(sent).body, version: note.version + 1 });
    const sizes = { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify(
        req.url === '/desk/sizes' ? sizes : req.url.startsWith(`/desk/notes/${note.id}`) ? { note } : { notes: [note] },
      ),
    );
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
    [['steps', 'Steps', { panes: [{ id: 'a', app: 'note', piece: note.id, x: 300, y: 0, w: 480, h: 480 }] }]],
    {
      pieces: `http://127.0.0.1:${service.address().port}`,
      ...how,
    },
  );
  await tab(desk.page, 'steps').click();
  return desk;
}
const newNote = () => ({
  id: 'n10000000000',
  title: 'Steps',
  body: BODY,
  tags: [],
  version: 1,
  updated: '2026-12-27T00:00:00Z',
});

test('in play mode a tap on a note opens nothing to write in, and ticks and links work', async (t) => {
  const note = newNote(),
    { page, errors } = await noteDesk(t, note);
  const it = card(page, 'a'),
    words = it.locator('.notes-view > p').first(),
    boxes = it.locator('.notes-view li.task input'),
    writing = it.locator('.notes.writing'),
    lock = page.locator('.board-lock'),
    typesIn = () =>
      page.evaluate(
        () => document.activeElement.isContentEditable || document.activeElement.matches('input, textarea'),
      );
  await words.click();
  await writing.waitFor();
  await lock.click();
  await writing.waitFor({ state: 'detached' });
  const label = () => it.locator('.notes-view').getAttribute('aria-label');
  assert.equal(await label(), 'Steps.');
  for (let n = 0; n < 3; n++) await words.click();
  await page.waitForTimeout(600);
  assert.equal(await writing.count(), 0);
  assert.equal(await typesIn(), false);
  await boxes.nth(0).click();
  await until(
    'the box is ticked',
    () => note.body,
    (b) => b.includes('[x] One'),
  );
  await boxes.nth(1).click();
  await until(
    'the one in a quote too',
    () => note.body,
    (b) => b.includes('[x] In a quote'),
  );
  await writing.waitFor({ state: 'detached' });
  assert.equal(await typesIn(), false);
  await it.locator('.notes-view').focus();
  await page.keyboard.press('Enter');
  await page.getByText('Play mode keeps').waitFor();
  assert.equal(await writing.count(), 0);
  await lock.click();
  assert.match(await label(), /press Enter to edit/);
  await words.click();
  await writing.waitFor();
  assert.deepEqual(errors, []);
});

test('the pencil on a note’s bar in play mode opens that note alone, until they’re done', async (t) => {
  const note = newNote(),
    { page, errors } = await noteDesk(t, note),
    it = card(page, 'a'),
    words = it.locator('.notes-view > p').first(),
    writing = it.locator('.notes.writing'),
    pen = it.locator('[data-act="pen"]'),
    lock = page.locator('.board-lock'),
    shows = () =>
      pen.evaluate((n) => getComputedStyle(n).opacity === '1' && getComputedStyle(n).pointerEvents !== 'none');
  await words.waitFor();
  assert.equal(await pen.isVisible(), false, 'none outside play mode');
  await lock.click();
  assert.equal(await shows(), false);
  const place = () => it.locator('.title').evaluate((n) => [n.offsetLeft, n.offsetWidth]),
    name = await place();
  await words.hover();
  await until('it shows under the mouse', shows, Boolean);
  assert.deepEqual(await place(), name, 'and nothing moves');
  await words.click({ position: { x: 34, y: 8 } });
  assert.equal(await writing.count(), 0);
  await pen.click();
  await writing.waitFor();
  await until(
    'it’s pressed in',
    () => pen.getAttribute('aria-pressed'),
    (x) => x === 'true',
  );
  await page.keyboard.type('NEW');
  await until(
    'it’s saved',
    () => note.body,
    (b) => /^Some? ?N?/.test(b) && b.includes('NEW'),
  );
  assert.ok(note.body.indexOf('NEW') < 12, `where the text was pressed: ${note.body.slice(0, 40)}`);
  assert.equal(await lock.getAttribute('aria-pressed'), 'true', 'still in play mode');
  await pen.click();
  await writing.waitFor({ state: 'detached' });
  assert.equal(await pen.getAttribute('aria-pressed'), 'false');
  await words.click();
  await page.waitForTimeout(400);
  assert.equal(await writing.count(), 0, 'only read again');
  // A press elsewhere ends it too.
  await words.hover();
  await pen.click();
  await writing.waitFor();
  await page.mouse.click(60, 500);
  await writing.waitFor({ state: 'detached' });
  assert.equal(await pen.getAttribute('aria-pressed'), 'false');
  // From the card's menu.
  await it.locator('.pane-bar .title').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Write in this note' }).click();
  await writing.waitFor();
  await page.keyboard.type('MENU');
  await until(
    'typed at once',
    () => note.body,
    (b) => b.includes('MENU'),
  );
  await lock.click();
  await until(
    'no pencil in edit mode',
    () => pen.isVisible(),
    (x) => !x,
  );
  assert.deepEqual(errors, []);
});

test('by touch the pencil shows once the note was tapped, and goes with a tap elsewhere', async (t) => {
  const note = newNote(),
    { page: first, base } = await noteDesk(t, note),
    ctx = await first
      .context()
      .browser()
      .newContext({
        viewport: { width: 1180, height: 820 },
        hasTouch: true,
        storageState: await first.context().storageState(),
      }),
    page = await ctx.newPage();
  t.after(() => ctx.close());
  await page.goto(base);
  await tab(page, 'steps').tap();
  const it = card(page, 'a'),
    words = it.locator('.notes-view > p').first(),
    pen = it.locator('[data-act="pen"]'),
    tapped = () => it.evaluate((n) => n.classList.contains('tapped'));
  await words.waitFor();
  await page.locator('.board-lock').tap();
  const at = await pen.boundingBox();
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await page.waitForTimeout(400);
  assert.equal(await it.locator('.notes.writing').count(), 0, 'out of sight it takes no press');
  await words.tap();
  await until('it shows', tapped, Boolean);
  await pen.tap();
  await it.locator('.notes.writing').waitFor();
  await until('they can type', () => page.evaluate(() => document.activeElement.isContentEditable), Boolean);
  await page.touchscreen.tap(60, 500);
  await it.locator('.notes.writing').waitFor({ state: 'detached' });
  assert.equal(await tapped(), false);
});
