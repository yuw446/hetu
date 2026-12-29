// The button on a code block copies its code: in a note that's read, in play mode or written, in a chat and in an AI's answer (desk/notes/code-copy.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openWithMac } from './mac.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const CODE = 'npm install\nnpm test -- --a-long-option=that --goes=past --the=edge --of=the --card=here',
  BODY = `Run this:\n\n\`\`\`sh\n${CODE}\n\`\`\`\n\nThen this.\n\n> \`\`\`\n> quoted\n> \`\`\`\n`;

async function noteDesk(t) {
  const note = {
      id: 'n10000000000',
      title: 'Steps',
      body: BODY,
      tags: [],
      version: 1,
      updated: '2026-12-27T00:00:00Z',
    },
    puts = [];
  const service = http.createServer(async (req, res) => {
    let sent = '';
    for await (const part of req) sent += part;
    if (req.method === 'PUT' && req.url.startsWith(`/desk/notes/${note.id}`)) {
      puts.push(JSON.parse(sent).body);
      Object.assign(note, { body: puts.at(-1), version: note.version + 1 });
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    const sizes = { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } };
    if (req.url === '/desk/sizes') return res.end(JSON.stringify(sizes));
    res.end(JSON.stringify(req.url.startsWith(`/desk/notes/${note.id}`) ? { note } : { notes: [note] }));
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
    { pieces: `http://127.0.0.1:${service.address().port}` },
  );
  await desk.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await tab(desk.page, 'steps').click();
  return { ...desk, note, puts };
}

test('a code block is copied with its button, and the note stays as it is', async (t) => {
  const { page, errors, note, puts } = await noteDesk(t),
    it = card(page, 'a'),
    copy = it.locator('.code-copy'),
    writing = it.locator('.notes.writing'),
    copied = () => page.evaluate(() => navigator.clipboard.readText()),
    empty = () => page.evaluate(() => navigator.clipboard.writeText('-'));
  await copy.first().waitFor();
  assert.equal(await copy.count(), 2, 'one in the quote too');

  await copy.first().click();
  assert.equal(await copied(), CODE);
  assert.equal(await copy.first().getAttribute('aria-label'), 'Copied');
  await until(
    'it can be pressed again',
    () => copy.first().getAttribute('aria-label'),
    (l) => l === 'Copy code',
  );
  await copy.nth(1).click();
  assert.equal(await copied(), 'quoted');
  assert.equal(await writing.count(), 0, 'the press doesn’t open the note');

  // The button keeps its corner while the code scrolls beside it.
  const right = () => copy.first().evaluate((b) => b.getBoundingClientRect().right),
    was = await right();
  assert.ok(
    await it
      .locator('pre > code')
      .first()
      .evaluate((c) => {
        c.scrollLeft = 999;
        return c.scrollLeft > 0;
      }),
  );
  assert.equal(await right(), was);

  // In play mode.
  await empty();
  await page.locator('.board-lock').click();
  await copy.first().click();
  assert.equal(await copied(), CODE);
  await page.locator('.board-lock').click();

  // While it's written: what's in the block now, and nothing of the button gets into the note.
  await it.locator('.notes-view > p').first().click();
  await writing.waitFor();
  const text = it.locator('.writer-text');
  await text
    .locator('pre > code')
    .first()
    .click({ position: { x: 30, y: 14 } });
  await page.keyboard.press('Home');
  await page.keyboard.type('sudo ');
  await empty();
  await text.locator('.code-copy').first().click();
  assert.equal(await copied(), `sudo ${CODE}`);
  await page.keyboard.type('-E ');
  await until(
    'the change is saved',
    () => note.body,
    (b) => b.includes('-E '),
  );
  assert.equal(
    note.body.trim(),
    BODY.replace('npm install', 'sudo -E npm install').trim(),
    'the caret stayed in the code',
  );
  assert.ok(puts.length);

  // A block that's only now made has one as well.
  await text.locator(':scope > p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('``` new');
  await until(
    'its button',
    () => text.locator('.code-copy').count(),
    (n) => n === 3,
  );
  assert.deepEqual(errors, []);
});

test('code in a card’s chat and in a Semantic card’s answer is copied the same way', async (t) => {
  const said = (code) => `Run this:\n\n\`\`\`sh\n${code}\n\`\`\`\n`,
    pictures = process.env.PICTURES,
    { page, errors, agent } = await openWithMac(
      t,
      [
        [
          'first',
          'First',
          {
            camera: { x: 40, y: 80, scale: 1 },
            panes: [{ id: 'ask', app: 'ai', title: 'Commands', x: 0, y: 0, w: 408, h: 360 }],
          },
        ],
      ],
      {
        scale: 2,
        seed: (db) => {
          db.exec(`CREATE TABLE IF NOT EXISTS desk_ai (
            email TEXT NOT NULL, card TEXT NOT NULL, ask TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', answered_at INTEGER,
            problem TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, PRIMARY KEY (email, card))`);
          db.prepare(
            'INSERT INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          ).run(ME, 'ask', 'How do I deploy?', said(CODE).slice(11), 1000, 1000);
        },
      },
    );
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await tab(page, 'first').click();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  const answer = card(page, 'ask').locator('.ai-text .code-copy');
  // The answer begins with the code: the handle that drags it out leaves the button free.
  await card(page, 'ask').locator('.ai-text pre').hover();
  await card(page, 'ask').locator('.block-grip').waitFor();
  await answer.click();
  assert.equal(await copied(), CODE);

  await agent('card_chat_add', { card: 'ask', answer: said('git status') });
  await card(page, 'ask').locator('[data-act="talk"]').click();
  const chat = page.locator('.leaf.talk:not(.leaving)');
  await chat.locator('.code-copy').click();
  assert.equal(await copied(), 'git status');
  assert.equal(await chat.locator('.code-copy').getAttribute('aria-label'), 'Copied');
  if (pictures)
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${pictures}/answers-${colorScheme}.png` });
    }
  assert.deepEqual(errors, []);
});
