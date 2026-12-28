// Drafts of a note (desk/notes/drafts.js): one kept while writing, found again among the saves, read, and gone back to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { joinNote, openStore, splitNote } from '../../pieces/src/store.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const FIRST = 'The boat left at noon.\n\nNobody waved from the shore.',
  SECOND = 'The boat left early.\n\nNobody waved from the shore.';

/** A note on a board, over the pieces service's own store. down: set it, and keeping a draft fails. */
export async function noteWithDrafts(t, { w = 480, h = 480, saves = [], ...more } = {}) {
  const store = openStore(':memory:'),
    id = store.createNote(ME, { text: joinNote('The boat', 'The boat left.'), by: 'Fran' }).id,
    out = (p) => ({ ...p, content: undefined, ...splitNote(p.content), ...store.draftNow(p) }),
    made = { store, id, down: false };
  for (const { body, by = 'Fran', why } of [...saves, { body: FIRST }]) {
    const { version } = store.saveNote(ME, id, { text: joinNote('The boat', body), by });
    if (why !== undefined) store.keepDraft(ME, id, version, why);
  }
  const service = http.createServer(async (req, res) => {
    let sent = '';
    for await (const part of req) sent += part;
    const b = sent ? JSON.parse(sent) : {},
      say = (code, body) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      },
      [, act, n] = new RegExp(`^/desk/notes/${id}(?:/([a-z]+)(?:/(\\d+))?)?$`).exec(req.url) || [null, 'none'];
    if (req.url === '/desk/sizes') return say(200, { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } });
    if (act === 'none') return say(200, { notes: [] });
    if (act === 'history') return say(200, store.history(ME, id));
    if (act === 'versions') {
      const v = store.version(ME, id, n);
      return say(200, { version: { ...v, content: undefined, ...splitNote(v.content) } });
    }
    if (act === 'draft') {
      if (made.down) return say(503, { error: 'The notes are away just now.' });
      return say(200, {
        version: b.off ? store.dropDraft(ME, id, b.version) : store.keepDraft(ME, id, b.version, b.why),
      });
    }
    if (act === 'restore') return say(200, { note: out(store.restore(ME, id, b.version, 'Fran')) });
    if (req.method === 'PUT')
      return say(200, {
        note: out(store.saveNote(ME, id, { text: joinNote(b.title, b.body), tags: b.tags, by: 'Fran' })),
      });
    say(200, { note: out(store.get(ME, id)) });
  });
  await new Promise((r) => {
    service.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  const { page, errors } = await openDesk(
    t,
    [
      ['boat', 'Boat', { panes: [{ id: 'a', app: 'note', piece: id, x: 300, y: 0, w, h }] }],
      ['other', 'Other', { panes: [] }],
    ],
    { pieces: `http://127.0.0.1:${service.address().port}`, ...more },
  );
  await tab(page, 'boat').click();
  const it = card(page, 'a'),
    button = (name) => it.getByRole('button', { name, exact: true });
  await it.locator('.notes-view').waitFor();
  return { ...made, made, page, errors, it, button };
}

test('a draft is kept with a line on why, found among the saves, read, and gone back to', async (t) => {
  const { store, id, made, page, errors, it, button } = await noteWithDrafts(t),
    now = () => store.get(ME, id),
    said = it.locator('.notes-foot .card-said');
  await it.locator('.notes-view p').first().click();
  await it.locator('.writer-text').waitFor();
  const before = now().version;

  // Kept, with a line on why. A failure says so and keeps the line.
  await button('Keep draft').first().click();
  const why = it.getByLabel('Why you keep it');
  await why.fill('As it happened');
  made.down = true;
  await why.press('Enter');
  await it.getByText('Not kept: The notes are away just now.').waitFor();
  assert.equal(await why.inputValue(), 'As it happened');
  made.down = false;
  await why.press('Enter');
  await until(
    'it says so',
    () => said.textContent(),
    (x) => x === 'Draft 1',
  );
  assert.deepEqual(store.draftNow(now()), { draft: 1, why: 'As it happened' });
  assert.equal(now().version, before, 'no new version for it');
  await why.waitFor({ state: 'hidden' });

  // Written on, it's past the draft.
  await it.locator('.writer-text p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' It rained.');
  await until(
    'it is saved',
    () => now().content,
    (x) => x.includes('It rained.'),
  );
  await button('Keep draft').first().waitFor();
  for (const body of ['One.', 'Two.', SECOND]) store.saveNote(ME, id, { text: joinNote('The boat', body), by: 'Fran' });

  // The list: the saves between are one row.
  await button('Name, tags and more').click();
  await button('Content version history').click();
  const rows = it.locator('.notes-versions > li');
  await rows.first().waitFor();
  assert.equal(await it.locator('.notes-status').textContent(), '1 draft');
  assert.match(await rows.nth(2).textContent(), /Draft 1As it happened/);
  const folded = await rows.count();
  await rows.nth(1).getByRole('button').click();
  assert.ok((await rows.count()) > folded);
  await rows.nth(1).getByRole('button').click();
  assert.equal(await rows.count(), folded);

  // Read, with what changed since, before anything is done.
  const last = now().version;
  await rows.nth(2).getByRole('button').click();
  const old = it.locator('.notes-old');
  await old.getByText('The boat left at noon.').waitFor();
  await button('Changes').click();
  assert.deepEqual(await old.locator('.notes-diff > div del').allTextContents(), ['at noon.']);
  assert.deepEqual(await old.locator('.notes-diff > div ins').allTextContents(), ['early.']);
  assert.equal(now().version, last);
  await button('Back to the versions').click();
  await rows.nth(2).getByRole('button').click();
  await button('Go back to this').click();
  await it.locator('.writer-text').getByText('The boat left at noon.').waitFor();
  assert.equal(now().version, last + 1);
  assert.match(store.version(ME, id, last).content, /left early/, 'what it was is still there');
  assert.deepEqual(errors, []);
});

test('an older save can be kept as a draft, and one kept by mistake is none again', async (t) => {
  const { store, id, errors, page, it, button } = await noteWithDrafts(t, { saves: [{ body: 'Early words.' }] });
  await it.locator('.notes-view p').first().click();
  await button('Name, tags and more').click();
  await button('Content version history').click();
  await it.locator('.notes-versions [data-n="2"]').click();
  await it.locator('.notes-old').getByText('Early words.').waitFor();
  await button('Keep draft').first().click();
  await it.locator('.notes-draft').getByRole('button', { name: 'Keep draft' }).click();
  const which = it.locator('.notes-which > b:not([data-gone])'); // the words before fade out in a copy
  await which.getByText('Draft 1').waitFor();
  assert.equal(store.version(ME, id, 2).draft, 1);
  await button('Draft 1').click();
  await button('Not a draft').click();
  await which.getByText('Version 2').waitFor();
  assert.equal(store.version(ME, id, 2).draft, undefined);
  // Left for another card, it's the note again.
  await page.mouse.click(5, 700);
  await it.locator('.notes-view').getByText('The boat left at noon.').waitFor();
  assert.equal(await it.locator('.notes.reading').count(), 0);
  assert.deepEqual(errors, []);
});
