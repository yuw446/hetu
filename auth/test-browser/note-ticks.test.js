// Boxes ticked in a note while a slow server still saves the ones before (desk/notes/notes.js): none goes away, and none is lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const TEXT = 'Pick some.\n\n- [ ] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n- [ ] Five\n',
  SLOW = 400;

/** One note on a board, with a stand-in for the notes' service that takes SLOW ms to save. */
async function noteOnBoard(t) {
  const note = {
      id: 'n10000000000',
      title: 'Picks',
      body: TEXT,
      tags: [],
      version: 1,
      updated: '2026-12-27T00:00:00Z',
    },
    service = http.createServer(async (req, res) => {
      let sent = '';
      for await (const part of req) sent += part;
      const say = (code, body) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/desk/sizes') return say(200, { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } });
      if (!req.url.startsWith(`/desk/notes/${note.id}`)) return say(200, { notes: [note] });
      if (req.method === 'PUT') {
        const b = JSON.parse(sent);
        await new Promise((r) => {
          setTimeout(r, SLOW);
        });
        if (b.version !== note.version) return say(409, { error: 'It changed since.', note });
        Object.assign(note, { title: b.title, body: b.body, tags: b.tags, version: note.version + 1 });
      }
      say(200, { note });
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
      ['picks', 'Picks', { panes: [{ id: 'a', app: 'note', piece: note.id, x: 300, y: 0, w: 480, h: 480 }] }],
      ['other', 'Other', { panes: [] }],
    ],
    { pieces: `http://127.0.0.1:${service.address().port}` },
  );
  await tab(page, 'picks').click();
  const it = card(page, 'a'),
    boxes = it.locator('.notes-view li.task input');
  await boxes.first().waitFor();
  /** As a hand does it: a press where the box is, without waiting for anything. */
  const tick = async (n) => {
    const r = await boxes.nth(n).boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  };
  const shown = () => boxes.evaluateAll((all) => all.map((b) => (b.checked ? 'x' : '-')).join('')),
    saved = () => [...note.body.matchAll(/\[([ x])\]/g)].map((m) => (m[1] === 'x' ? 'x' : '-')).join(''),
    has = (what, ask, want) => until(what, ask, (x) => x === want);
  return { page, errors, note, it, tick, shown, saved, has };
}

test('ticks still on their way stay when the card is drawn again, and on another board and back', async (t) => {
  const { page, errors, it, tick, shown, saved, has } = await noteOnBoard(t);
  for (const n of [0, 1, 2]) await tick(n);
  await it.locator('.notes').evaluate((n) => n.setIncoming([{ title: 'Another card', text: 'Something new' }]));
  assert.equal(await shown(), 'xxx--');
  assert.notEqual(saved(), 'xxx--', 'they were still being saved');
  await has('all three are saved', saved, 'xxx--');
  assert.equal(await shown(), 'xxx--');
  await tick(3);
  await tick(4);
  await tab(page, 'other').click();
  await it.waitFor({ state: 'detached' });
  await tab(page, 'picks').click();
  await has('the card is back with all of them', shown, 'xxxxx');
  assert.equal(saved(), 'xxxxx');
  assert.deepEqual(errors, []);
});

test('a press on the text while ticks are saved opens the note with all of them in it', async (t) => {
  const { page, errors, note, it, tick, saved, has } = await noteOnBoard(t);
  await tick(0);
  const text = await it.locator('.notes-view > p').first().boundingBox();
  await page.mouse.click(text.x + text.width - 4, text.y + text.height / 2);
  await tick(1);
  await tick(2);
  await it.locator('.notes.writing').waitFor();
  await page.keyboard.type('Now ');
  await until(
    'what was typed is saved',
    () => note.body,
    (b) => b.includes('Now'),
  );
  assert.equal(saved(), 'xxx--');
  assert.deepEqual(errors, []);
  await has('and it stays so', saved, 'xxx--');
});

test('a box is saved while words in the note are selected', async (t) => {
  const { page, errors, it, tick, saved, has } = await noteOnBoard(t);
  const text = await it.locator('.notes-view > p').first().boundingBox();
  await page.mouse.move(text.x + 2, text.y + text.height / 2);
  await page.mouse.down();
  await page.mouse.move(text.x + 60, text.y + text.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.notEqual(await page.evaluate(() => String(getSelection())), '');
  await tick(1);
  await has('it’s saved', saved, '-x---');
  assert.deepEqual(errors, []);
});

test('ticks in a note that was changed elsewhere are refused once, and then it shows the note as it is', async (t) => {
  const { errors, note, it, tick, shown, saved, has } = await noteOnBoard(t);
  Object.assign(note, { body: `${TEXT}\nAnd a line from Claude.\n`, version: 2 });
  await tick(0);
  await tick(1);
  await it.getByText('And a line from Claude.').waitFor();
  assert.equal(await shown(), '-----');
  assert.match(await it.locator('.notes-trouble.tick').first().innerText(), /^Not ticked: the note has changed since/);
  await tick(0);
  await has('now it’s taken', saved, 'x----');
  assert.deepEqual(errors, []);
});
