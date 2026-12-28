// A link in a note that asks before it opens, and the setting for it (desk/notes/links-out.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const LONG = `https://en.wikipedia.org/wiki/River_Map?${'a-long-one-'.repeat(12)}`;
const TEXT = [
  'Read [the story](https://example.com/story?of=maps#two) of the river map, then [the long one](' + LONG + ').',
  '[Another board](http://127.0.0.1:1/other), a [place in here](#here) and [mail](mailto:someone@example.com).',
  'Words to write in.',
].join('\n\n');

async function noteOnBoard(t, o = {}) {
  const note = {
      id: 'n10000000000',
      title: 'Links',
      body: TEXT,
      tags: [],
      version: 1,
      updated: '2026-12-27T00:00:00Z',
    },
    service = http.createServer(async (req, res) => {
      for await (const _ of req);
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/desk/sizes')
        return res.end(JSON.stringify({ now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } }));
      res.end(JSON.stringify(req.url.startsWith(`/desk/notes/${note.id}`) ? { note } : { notes: [note] }));
    });
  await new Promise((r) => {
    service.listen(0, '127.0.0.1', r);
  });
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  const got = await openDesk(
      t,
      [
        ['links', 'Links', { panes: [{ id: 'a', app: 'note', piece: note.id, x: 40, y: 0, w: o.w || 480, h: 360 }] }],
        ['other', 'Other', { panes: [] }],
      ],
      { pieces: `http://127.0.0.1:${service.address().port}`, ...o },
    ),
    { page } = got,
    tabs = [],
    went = []; // the addresses asked for; the browser reaches none of them
  page.context().on('page', (p) => tabs.push(p));
  page.context().on('request', (r) => r.url().startsWith('https:') && went.push(r.url()));
  await tab(page, 'links').click();
  const it = card(page, 'a'),
    asked = page.locator('.link-out'),
    link = (name) => it.locator('.notes-view a', { hasText: name });
  await link('the story').waitFor();
  const pic = async (name) => {
    if (!PICS) return;
    await page.waitForTimeout(400); // what fades is there
    await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  const opened = (n) =>
    until(
      `${n} tabs`,
      () => tabs.length,
      (x) => x === n,
    );
  return { ...got, it, asked, link, tabs, went, opened, pic };
}
const late = (page) => page.waitForTimeout(650); // until a press on Open counts

test('a link to another site says where it goes, and opens in a new tab only with Open', async (t) => {
  const { page, errors, it, asked, link, tabs, went, opened, pic } = await noteOnBoard(t, { scale: 2 });
  await link('the story').click();
  await asked.waitFor();
  assert.equal(await asked.locator('b').textContent(), 'example.com');
  assert.equal(await asked.locator('p span').textContent(), '/story?of=maps#two');
  await asked.getByText('Open', { exact: true }).click();
  assert.equal(tabs.length, 0, 'the second press of a double click opens nothing');
  await pic('asks');
  await page.keyboard.press('Escape');
  await asked.waitFor({ state: 'detached' });
  assert.ok(await link('the story').evaluate((a) => a === document.activeElement));

  await page.keyboard.press('Enter');
  await asked.waitFor();
  await late(page);
  await page.keyboard.press('Enter');
  await opened(1);
  await until(
    'it goes there',
    () => went.join(),
    (x) => x.startsWith('https://example.com/story?of=maps'),
  );
  assert.equal(await tabs[0].evaluate(() => window.opener), null);
  await asked.waitFor({ state: 'detached' });

  await link('the long one').click();
  await asked.waitFor();
  assert.match(await asked.locator('p span').textContent(), /^.{60}…$/);
  await pic('long');
  await asked.getByText('Stay here').click();
  await asked.waitFor({ state: 'detached' });
  await link('the story').click();
  await asked.waitFor();
  await page.mouse.click(5, 500);
  await asked.waitFor({ state: 'detached' });
  assert.equal(tabs.length, 1);

  // One's own pages aren't asked about as it starts.
  await link('Another board').click();
  await opened(2);
  assert.equal(await asked.count(), 0);

  // In the writing box a link opens with Ctrl and a press.
  await it.locator('.notes-view > p').last().click();
  const box = it.locator('.writer-text');
  await box.waitFor();
  await box.locator('a', { hasText: 'the story' }).click();
  assert.equal(await asked.count(), 0, 'a press alone puts the caret there');
  await box.locator('a', { hasText: 'the story' }).click({ modifiers: ['ControlOrMeta'] });
  await asked.waitFor();
  await late(page);
  await pic('writing');
  await asked.getByText('Open', { exact: true }).click();
  await opened(3);
  assert.deepEqual(errors, []);
});

test('the setting: every link, or none, and it stays', async (t) => {
  const { page, errors, asked, link, opened, pic } = await noteOnBoard(t, { scale: 2 });
  const choose = async (name) => {
    await page.locator('.mark').first().click();
    await page.locator('.menu').getByText('Settings…').click();
    const row = page.getByRole('radiogroup', { name: 'Confirm links' });
    await row.getByRole('radio', { name, exact: true }).click();
    await until(
      'it is saved',
      () => page.evaluate(() => fetch('/desk/api/state').then((r) => r.json())),
      (s) => (s.settings.noteLinks || 'away') === { External: 'away', 'All': 'all', None: 'never' }[name],
    );
    await row.scrollIntoViewIfNeeded();
    await pic(`setting-${name.split(' ')[0]}`);
    await page.keyboard.press('Escape');
    await page.locator('dialog.settings-win').waitFor({ state: 'detached' });
  };
  await choose('All');
  await page.reload();
  await tab(page, 'links').click();
  await link('Another board').click();
  await asked.waitFor();
  assert.match(await asked.textContent(), /opens another page/);
  await pic('own');
  await page.keyboard.press('Escape');
  await choose('None');
  await link('the story').click();
  await opened(1);
  assert.equal(await asked.count(), 0);
  await choose('External');
  await link('the story').click();
  await asked.waitFor();
  assert.deepEqual(errors, []);
});

for (const [size, o] of [
  ['narrow', { w: 240, dark: true }],
  ['phone', { phone: true }],
])
  test(`the question is whole and in view (${size})`, async (t) => {
    const { page, errors, asked, link, pic } = await noteOnBoard(t, { scale: 2, ...o });
    if (o.phone) await page.setViewportSize({ width: 390, height: 844 });
    if (o.dark) await page.emulateMedia({ colorScheme: 'dark' });
    await link('the long one').click();
    await asked.waitFor();
    await pic(size);
    const [at, room] = [await asked.boundingBox(), page.viewportSize()];
    assert.ok(at.x >= 0 && at.y >= 0 && at.x + at.width <= room.width && at.y + at.height <= room.height);
    assert.ok(await asked.evaluate((n) => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight));
    assert.deepEqual(errors, []);
  });
