// Answers, pictures, clips, files, sound and signal cards and stacks shown live (src/friends/kinds.js): in the window, on the page of who works together (desk/friends/shown.js) and on the one to watch (src/friends/came.js). SHOTS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';
import { makePieces } from '../test/pieces.js';
import { makePictures } from '../src/cards/pictures.js';
import { askedKey } from '../desk/cards/api-rules.js';
import { DETAILS } from '../src/people/terms.js';

const FILES = path.join(import.meta.dirname, '../test/friends/files'),
  SECRET = 'Bluebeard',
  ANSWER = '## Soup, twice\n\nThe bell **rings** at noon, and Pip is late again.\n\n- Two bowls\n- One spoon',
  API = 'api.example.com/now';
/** A picture of 480 × 270 points. */
const PICTURE = fs.readFileSync(path.join(FILES, 'picture.png'));

async function begun(t, { together }) {
  const pieces = makePieces(),
    address = await pieces.listen(t),
    up = async (name, bytes) => {
      const headers = { 'x-pieces-email': ME, 'content-type': 'application/json' },
        body = JSON.stringify({ name, size: bytes.length }),
        { id } = await (await fetch(`${address}/desk/files`, { method: 'POST', headers, body })).json(),
        sent = await fetch(`${address}/desk/files/uploads/${id}?at=0`, {
          method: 'PUT',
          headers: { ...headers, 'x-part-size': String(bytes.length) },
          body: bytes,
        });
      const { file } = await sent.json();
      return pieces.store.createNote(ME, { text: `# ${name}\n\n[${name}](/desk/files/${file.id}/${name})`, by: 'Fran' })
        .id;
    },
    table = await up('secret-rain.csv', Buffer.from('Day,Rain,Bell\nMonday,3,noon\nTuesday,0,one\nFriday,12,noon')),
    tone = await up('secret-tone.mp3', fs.readFileSync(path.join(FILES, 'tone.mp3')));
  const at = (x, y, w = 312, h = 264) => ({ x, y, w, h }),
    asks = { does: 'GET', at: API },
    panes = [
      { id: 'answer001', app: 'ai', name: 'Dialogue writer', prompt: `${SECRET} asks`, ...at(0, 0) },
      { id: 'slim00001', app: 'ai', name: 'Critic', prompt: `${SECRET} asks`, ...at(0, 312, 240, 192) },
      { id: 'weather01', app: 'api', name: 'Weather', ...asks, ...at(360, 0) },
      { id: 'picture01', app: 'paint', name: 'Harbour', prompt: `${SECRET} asks`, ...at(720, 0) },
      { id: 'clip00001', app: 'shot', name: 'Harbour moves', ...at(1080, 0) },
      { id: 'table0001', app: 'file', name: 'Rain', piece: table, file: 'table', ...at(360, 312) },
      { id: 'tone00001', app: 'file', name: 'Bell', piece: tone, file: 'audio', ...at(720, 312, 312, 144) },
      ...(together
        ? [
            { id: 'stack0001', app: 'folder', name: 'Sound', open: true, ...at(0, 620, 700, 380) },
            { id: 'wave00001', app: 'wave', name: 'Slow wave', folder: 'stack0001', ...at(24, 680, 312, 264) },
            { id: 'range0001', app: 'range', name: 'Range', folder: 'stack0001', ...at(360, 680) },
            { id: 'piano0001', app: 'piano', name: 'Piano', ...at(760, 620, 480, 264) },
            { id: 'volume001', app: 'volume', name: 'Volume', ...at(1080, 312, 312, 144) },
          ]
        : []),
    ];
  let mails;
  const w = await openDesk(t, [['b', 'Soup', { camera: { x: 40, y: 80, scale: 0.72 }, panes, cables: [] }]], {
    ...{ viewport: { width: 1200, height: 860 }, passkey: true, ai: true, scale: 2, pieces: address },
    seed(db) {
      const dir = path.dirname(db.prepare('PRAGMA database_list').get().file),
        now = Date.now(),
        clip = 'c'.repeat(32);
      db.exec(`CREATE TABLE desk_ai (email TEXT NOT NULL, card TEXT NOT NULL, ask TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', answered_at INTEGER, problem TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, PRIMARY KEY (email, card));
          CREATE TABLE desk_api_got (email TEXT NOT NULL, card TEXT NOT NULL, what TEXT NOT NULL, status INTEGER NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));
          CREATE TABLE desk_shots (email TEXT NOT NULL, card TEXT NOT NULL, ask TEXT NOT NULL, secs INTEGER NOT NULL, shape TEXT NOT NULL, res TEXT NOT NULL, shown TEXT NOT NULL, gone INTEGER NOT NULL, PRIMARY KEY (email, card));
          CREATE TABLE desk_shot_runs (id TEXT PRIMARY KEY, email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, ask TEXT NOT NULL, secs INTEGER NOT NULL, shape TEXT NOT NULL, res TEXT NOT NULL, refs INTEGER NOT NULL,
            state TEXT NOT NULL, job TEXT NOT NULL, about REAL NOT NULL, cost REAL, problem TEXT NOT NULL, size INTEGER NOT NULL, ended INTEGER NOT NULL, noted INTEGER NOT NULL DEFAULT 0)`);
      const answer = db.prepare(
        'INSERT INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      );
      answer.run(ME, 'answer001', `${SECRET} asked`, ANSWER, now, now);
      const picture = makePictures({ db, dir: path.join(dir, 'pictures') }).add(ME, 'picture01', PICTURE);
      assert.ok(picture);
      answer.run(ME, 'picture01', `${SECRET} asked`, picture, now, now);
      db.prepare('INSERT INTO desk_api_got VALUES (?, ?, ?, 200, ?, ?)').run(
        ...[ME, 'weather01', askedKey(asks), '{ "sky": "Light rain", "degrees": 3.5 }', now],
      );
      fs.mkdirSync(path.join(dir, 'shots'), { recursive: true });
      fs.copyFileSync(path.join(FILES, 'film.mp4'), path.join(dir, 'shots', clip));
      db.prepare("INSERT INTO desk_shots VALUES (?, 'clip00001', ?, 4, '16:9', '720p', ?, 0)").run(ME, SECRET, clip);
      db.prepare(
        "INSERT INTO desk_shot_runs VALUES (?, ?, 'clip00001', ?, ?, 4, '16:9', '720p', 0, 'done', '', 0, 0, '', ?, ?, 0)",
      ).run(clip, ME, now, SECRET, fs.statSync(path.join(FILES, 'film.mp4')).size, now);
    },
    env: (base, dir) => {
      mails = path.join(dir, 'mails.jsonl');
      return {
        FRIENDS_HOST: `${base}/friends`,
        SITES_HOST: 'hetu.example.com',
        SMTP2GO_API_KEY: 'api-0123456789abcdef',
        ...Object.fromEntries(Object.values(DETAILS).map((name) => [name, 'x'])),
        NODE_OPTIONS: `--import data:text/javascript,${encodeURIComponent(`import fs from 'node:fs';const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(!String(u).includes('smtp2go'))return f(u,o);const b=JSON.parse(o.body);fs.appendFileSync(${JSON.stringify(mails)},JSON.stringify({text:b.text_body})+'\\n');return new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}});};`)}`,
      };
    },
  });
  const { page, browser, errors } = w,
    kind = together ? 'together' : 'watch';
  const shot = async (p, name) => {
    if (!process.env.SHOTS) return;
    for (const look of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: look });
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${process.env.SHOTS}/${kind}-${name}-${look}.png` });
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  const mail = async (n) => {
    const got = () => (fs.existsSync(mails) ? fs.readFileSync(mails, 'utf8').trim().split('\n').map(JSON.parse) : []);
    await until('the email', got, (x) => x.length >= n);
    return got()[n - 1].text;
  };
  await tab(page, 'b').click();
  await card(page, 'answer001').getByText('Pip is late again').waitFor();
  await shot(page, 'owner');
  await card(page, 'answer001').locator('.pane-bar').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share live…' }).click();
  const win = page.locator('dialog.show-look');
  await win.getByLabel('Friends', { exact: true }).fill('mira@example.com');
  await win.getByRole('button', { name: 'Add' }).click();
  await win.getByLabel('Your name').fill('Fran');
  // One press from Present takes in the cards that only Work together has.
  if (together) {
    await win.getByText('Cards they see').waitFor();
    await win.getByRole('radio', { name: 'Edit all' }).check();
    await win.getByText('Wave, live').waitFor();
    assert.equal(await win.getByText('Not shown').count(), 0);
  }
  await win.getByRole('radio', { name: 'See all' }).check();
  await win.getByText('Live, its last answer, only to look at').first().waitFor();
  await until('it may start', () => win.getByRole('button', { name: 'Show live' }).isEnabled(), Boolean);
  await shot(page, 'window');
  await win.locator('details[data-key="row answer001"] summary').first().click();
  await win.getByText('What you asked stays with you.').first().waitFor();
  await win.getByText('What they read').first().click();
  await win.locator('details[data-key="row answer001"]').scrollIntoViewIfNeeded();
  await shot(page, 'window-row');
  const more = win.getByRole('button', { name: 'About what stays with you' }).first();
  await more.click();
  await win.getByText('So does which AI answered. A new answer shows as soon as it’s there.').first().waitFor();
  await shot(page, 'window-more');
  await more.click();
  await win.getByRole('button', { name: 'Show live' }).click();
  await page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await win.getByText('Nobody is watching yet').waitFor();
  await win.getByRole('button', { name: 'Close' }).click();

  const friend = await (
      await browser.newContext({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 2 })
    ).newPage(),
    got = [];
  friend.setDefaultTimeout(8000);
  friend.on('pageerror', (e) => errors.push(`friend: ${e.stack || e}`));
  friend.on('console', (m) => m.type() === 'error' && console.log('friend says', m.text(), m.location().url));
  friend.on('response', async (r) => {
    if (r.status() >= 400) console.log('friend got', r.status(), r.url());
    if (r.url().includes('/friends/') && !/\.(js|css)$/.test(r.url()) && !r.url().endsWith('/live'))
      got.push(await r.text().catch(() => ''));
  });
  await friend.goto(/http\S+#\S+/.exec(await mail(1))[0]);
  await friend.getByLabel('Code').fill(/code is (\d{6})/.exec(await mail(2))[1]);
  await friend.getByRole('button', { name: 'Open' }).click();
  /** A card's new answer, as when its run ended. */
  const answers = (id, text) => {
    const db = new DatabaseSync(path.join(path.dirname(mails), 'auth.db'), { timeout: 5000 });
    db.prepare(
      'INSERT OR REPLACE INTO desk_ai (email, card, ask, answer, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(ME, id, SECRET, text, Date.now(), Date.now());
    db.close();
  };
  return { ...w, friend, got, shot, answers, win };
}

/** Each kind shows what it came to, with its picture and clip loaded, and nothing of what was asked. */
async function seen({ friend, got }) {
  await friend.getByText('Pip is late again').waitFor();
  await friend.getByText('Light rain').waitFor();
  await friend.getByRole('cell', { name: 'Friday' }).waitFor();
  await until(
    'the picture',
    () => friend.locator('img[alt="Harbour"]').evaluate((n) => n.naturalWidth),
    (n) => n > 0,
  );
  await until(
    'the clip',
    () => friend.locator('video[aria-label="Harbour moves"]').evaluate((n) => n.videoWidth || n.error?.code || 0),
    (n) => n > 0,
  );
  await until(
    'the sound',
    () =>
      friend
        .locator('audio')
        .first()
        .evaluate((n) => n.duration || 0),
    (n) => n > 0,
  );
  const all = `${got.join('\n')}\n${await friend.content()}`;
  for (const x of [SECRET, API, 'secret-rain', 'secret-tone', 'answer001', ME]) assert.ok(!all.includes(x), x);
}

test('friends who work together see answers, pictures, clips and files, and play the sound cards in their stack', async (t) => {
  const w = await begun(t, { together: true }),
    { friend, shot, errors } = w;
  await seen(w);
  await friend.locator('.pane', { hasText: 'Slow wave' }).first().waitFor();
  await friend.waitForTimeout(800);
  await shot(friend, 'friend');
  // Nothing on a card of theirs to look at says it costs money, and its menu has nothing that runs it.
  assert.equal(await friend.locator('.risks').count(), 0);
  await friend.locator('.pane', { hasText: 'Pip is late' }).first().locator('.pane-bar').click({ button: 'right' });
  await friend.getByRole('menu').waitFor();
  const items = await friend.getByRole('menuitem').allTextContents();
  assert.ok(!items.some((x) => /Run|Prompt|Chat|AI|Share|Settings|Freeze|history/i.test(x)), items.join());
  await shot(friend, 'friend-menu');
  await friend.keyboard.press('Escape');
  // A new answer shows by itself.
  w.answers('slim00001', 'Less salt.\n\n```\nsoup --salt 1\n```');
  await w.agent('artifact_make', {
    board: 'b',
    name: 'New',
    about: 'x',
    width: 240,
    height: 120,
    x: 1600,
    y: 0,
    code: '<p>Hi</p>',
  });
  await friend.getByText('Less salt.').waitFor();
  await shot(friend, 'friend-new');
  // Once they may edit, what they set on a signal card is set for both.
  await w.page.locator('.show-pill').click();
  await w.win.locator('.show-people select').first().selectOption('edit');
  await w.page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();
  await friend.getByText('You can look here').waitFor({ state: 'detached' });
  await friend.locator('.pane', { hasText: 'Slow wave' }).last().locator('select').first().selectOption({ index: 1 });
  const wave = async () => (await w.saved('b')).layout.panes.find((p) => p.id === 'wave00001').shape;
  await until('the wave', wave, (x) => x && x !== 'sine');
  await friend.setViewportSize({ width: 390, height: 844 });
  await friend.getByText('Dialogue writer').click();
  await friend.getByText('Pip is late again').waitFor();
  await friend.waitForTimeout(600);
  await shot(friend, 'friend-phone');
  assert.deepEqual(errors, []);
});

test('friends who watch see answers, pictures, clips and files too, and keep them in a copy of their own', async (t) => {
  const w = await begun(t, { together: false }),
    { friend, shot, errors } = w;
  await seen(w);
  await friend.waitForTimeout(500);
  await shot(friend, 'friend');
  await friend
    .getByRole('button', { name: /Try it yourself|copy|yourself/i })
    .first()
    .click();
  await friend.getByText('This copy is yours').waitFor();
  await friend.getByText('Pip is late again').waitFor();
  await friend.setViewportSize({ width: 390, height: 844 });
  await friend.waitForTimeout(600);
  await shot(friend, 'friend-phone');
  assert.deepEqual(errors, []);
});
