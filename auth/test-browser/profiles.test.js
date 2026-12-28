// Personal and Work in two tabs of one browser: the tab that still has the first one's boards saves nothing into the other (desk/shared/whose.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id) => ({ id, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 });
const openIn = (page, which) =>
  page.evaluate(
    (open) =>
      fetch('/desk/api/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ open }),
      }).then((r) => r.status),
    which,
  );
const names = (page) =>
  page.evaluate(async () => (await (await fetch('/desk/api/state')).json()).boards.map((b) => b.name));
async function move(page) {
  const from = await middle(card(page, 'a').locator('.pane-bar .title').first());
  await drag(page, from, { x: from.x + 40, y: from.y + 200 });
}
/** Until this page has loaded again since mark(). */
const mark = (page) => page.evaluate(() => (window.first = true));
const again = (page) =>
  until(
    'the tab loads again',
    () => page.evaluate(() => !!window.first).catch(() => true),
    (first) => !first,
  );

test('a tab that has the other profile’s boards keeps what it has, saves none of it there, and loads again', async (t) => {
  const { page, saved, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    second = await page.context().newPage(),
    y = async () => (await saved('diary')).layout.panes.find((p) => p.id === 'a').y;
  await second.goto(page.url());
  await tab(second, 'diary').click();
  await page.bringToFront();
  await tab(page, 'diary').click();
  await card(page, 'a').waitFor();
  const was = await y();
  // The first tab changes its board, and Work opens in the other one before that's sent.
  let hold = true;
  await page.route('**/desk/api/boards/**', (route) => (hold ? route.abort() : route.continue()));
  await mark(page);
  await move(page);
  await page.waitForTimeout(1500);
  assert.equal(await openIn(second, 'work'), 200);
  hold = false;
  await second.reload();
  await again(page);
  await page.locator('.tab').first().waitFor();
  assert.ok(!(await names(page)).includes('My diary'));
  assert.equal(await tab(page, 'diary').count(), 0);
  assert.equal(await saved('diary'), undefined, 'Work has none of it');
  // Back in Personal, the change it made is there and goes to the server.
  await mark(page);
  assert.equal(await openIn(second, 'personal'), 200);
  await second.reload();
  await again(page);
  await until('the change is saved in Personal', y, (now) => now > was + 100);
  assert.deepEqual(errors, []);
});

test('without word from the other tab, the server’s answer is enough', async (t) => {
  const { page, base, saved } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true });
  await tab(page, 'diary').click();
  await card(page, 'a').waitFor();
  await mark(page);
  // Not through the page, so nobody tells it. It finds out by the next thing it asks.
  const { whose } = await (await page.request.get(`${base}/desk/api/state`)).json(),
    r = await page.request.put(`${base}/desk/api/profile`, {
      headers: { origin: base, 'x-hetu-whose': whose },
      data: { open: 'work' },
    });
  assert.equal(r.status(), 200);
  await move(page).catch(() => {}); // it may load again meanwhile
  await again(page);
  await page.locator('.tab').first().waitFor();
  assert.ok(!(await names(page)).includes('My diary'));
  assert.equal(await saved('diary'), undefined);
});

test('what takes no headers says it in its address', async (t) => {
  const { page } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    asked = [];
  await tab(page, 'diary').click();
  page.on('request', (r) => asked.push(r.url()));
  await page.evaluate(() => {
    navigator.sendBeacon('/desk/api/uses/next', '{}');
    new EventSource('/desk/api/ais').close();
    const x = new XMLHttpRequest();
    x.open('GET', '/desk/api/changes');
    x.send();
  });
  for (const at of ['uses/next', 'changes'])
    await until(
      at,
      () => asked.filter((u) => u.includes(`/${at}?whose=`)),
      (all) => all.length > 0,
    );
});

/** Open the menu and the other profile, and wait for its page. */
async function choose(page, which, first = false) {
  await page.locator('.mark').click();
  await page.locator(`.profile-pick [data-profile="${which}"]`).click();
  if (first) await page.locator('.profile-go').click();
  await page.locator(which === 'work' ? '.mark.in-work' : '.mark:not(.in-work)').waitFor();
  await page.locator('.tab').first().waitFor();
}

test('Work is opened in the menu, has boards of its own, and Personal is as it was', async (t) => {
  const { page, saved, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    second = await page.context().newPage(),
    missing = [];
  page.on('response', (r) => r.status() === 404 && missing.push(r.url()));
  await second.goto(page.url());
  await tab(second, 'diary').click();
  await tab(page, 'diary').click();
  await card(page, 'a').waitFor();
  // Not now leaves everything as it is.
  await page.locator('.mark').click();
  await page.locator('[data-profile="work"]').click();
  await page.getByRole('menuitem', { name: 'Not now' }).click();
  await page.keyboard.press('Escape');
  const y = async () => (await saved('diary')).layout.panes.find((p) => p.id === 'a').y,
    was = await y();
  // A change just before is saved in Personal first, in the other tab too.
  await second.bringToFront();
  await card(second, 'a').waitFor();
  await move(second);
  await page.bringToFront();
  await mark(second);
  await choose(page, 'work', true);
  await again(second);
  assert.equal(await tab(page, 'diary').count(), 0);
  assert.match(await page.locator('.mark').getAttribute('aria-label'), /Work is open/);
  await page.getByRole('button', { name: 'New board' }).click();
  await page.keyboard.type('Plans');
  await page.keyboard.press('Enter');
  await until(
    'the board is saved in Work',
    () => names(page),
    (all) => all.includes('Plans'),
  );
  await page.locator('.mark').click();
  assert.match(await page.locator('.menu-who').innerText(), /fran@example\.com/);
  for (const name of ['Send feedback…', 'Install a board from a file…'])
    assert.equal(await page.getByRole('menuitem', { name }).count(), 0, name);
  await page.getByRole('menuitem', { name: 'Settings…' }).click();
  await page.locator('dialog').getByText('Theme').first().waitFor();
  await page.keyboard.press('Escape');
  await choose(page, 'personal');
  assert.ok((await y()) > was + 100, 'what the other tab had not sent yet');
  assert.ok(!(await names(page)).includes('Plans'));
  await choose(page, 'work');
  assert.ok((await names(page)).includes('Plans'));
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});

test('in Work, no card is offered that would find nothing on the server', async (t) => {
  const { page, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], {
      work: true,
      ai: true,
      pieces: await notesService(t),
    }),
    missing = [];
  await tab(page, 'diary').waitFor();
  await choose(page, 'work', true);
  page.on('response', (r) => r.status() === 404 && missing.push(r.url()));
  const add = page.getByRole('button', { name: 'Open an app on this board' }),
    rows = page.locator('.panel li button .name');
  await add.click();
  const all = (await rows.allInnerTexts()).filter((n) => !['Closed cards', 'Screen', 'Paste an artifact'].includes(n));
  assert.ok(all.length > 15, all.join());
  for (const [i, name] of all.entries()) {
    // A board takes 40 cards, so half of them go on another.
    if (i === Math.ceil(all.length / 2)) {
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'New board' }).click();
      await until(
        'the new board is open',
        () => page.locator('.pane').count(),
        (n) => !n,
      );
    }
    if (!(await rows.first().isVisible())) await add.click();
    await rows.getByText(name, { exact: true }).first().click();
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1000);
  assert.ok((await page.locator('.pane').count()) > 15);
  // Copying one works too, which the server does.
  const n = await page.locator('.pane').count();
  await page.locator('.pane[data-id] .pane-bar .title').last().click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await until(
    'the copy is there',
    () => page.locator('.pane').count(),
    (now) => now > n,
  );
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});

test('in Work a card is pasted, keeps what it saves and asks a site once it may, and Personal has none of it', async (t) => {
  const { page, base, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], { work: true }),
    missing = [];
  await tab(page, 'diary').waitFor();
  await choose(page, 'work', true);
  page.on('response', (r) => r.status() === 404 && missing.push(r.url()));
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page.locator('.panel').getByText('Paste an artifact').first().click();
  await page.locator('dialog textarea').first().fill(`<title>Plan</title><p id="n"></p><button>Count</button><script>
    let n = 0;
    const show = () => { document.getElementById('n').textContent = 'counted ' + n; };
    hetu.ready.then((old) => { n = old?.n ?? 0; show(); });
    document.querySelector('button').onclick = () => { n++; hetu.save({ n }); show(); };
    hetu.fetch('https://api.example.com/').catch(() => {});
  </script>`);
  await page.locator('dialog button.primary, dialog button[type=submit]').last().click();
  const pane = page.locator('.pane[data-app="made"], .pane:has(iframe)').first();
  await pane.waitFor();
  await pane.getByText(/read and change things at api\.example\.com\?/).waitFor();
  await page.waitForTimeout(1200); // a question takes no press just after another
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/work-card.png` });
  const allowed = page.waitForResponse((r) => /sites\/cards\//.test(r.url()) && r.request().method() === 'PUT');
  await pane.getByRole('button', { name: 'Allow' }).click();
  assert.equal((await allowed).status(), 200);
  const kept = page.waitForResponse(
    (r) => /made\/cards\//.test(r.url()) && r.request().postData().includes('{\\"n\\":1}'),
  );
  await pane.frameLocator('iframe').getByRole('button', { name: 'Count' }).click();
  await pane.frameLocator('iframe').getByText('counted 1').waitFor();
  assert.equal((await kept).status(), 200);
  await page.reload();
  await pane.frameLocator('iframe').getByText('counted 1').waitFor();
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'API keys…' }).click();
  await page.locator('dialog[open]').first().waitFor();
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/work-keys.png` });
  await page.keyboard.press('Escape');
  await choose(page, 'personal');
  const { made } = await (await page.request.get(`${base}/desk/api/state`)).json();
  assert.ok(!made.some((m) => m.name === 'Plan'));
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});

/** A stand-in for the notes' service: notes by whose they are, as ../../pieces keeps them. NOTES_AT=address tries a real one. */
async function notesService(t) {
  if (process.env.NOTES_AT) return process.env.NOTES_AT;
  const kept = new Map(),
    service = http.createServer(async (req, res) => {
      const whose = req.headers['x-pieces-email'],
        [, id] = /^\/desk\/notes\/(\w+)$/.exec(req.url) || [],
        mine = [...kept.values()].filter((n) => n.whose === whose),
        say = (code, body) => {
          res.writeHead(code, { 'content-type': 'application/json' });
          res.end(JSON.stringify(body));
        };
      let sent = '';
      for await (const part of req) sent += part;
      const b = sent ? JSON.parse(sent) : {},
        now = new Date().toISOString();
      if (req.url === '/desk/sizes') return say(200, { now: { bytes: 0 }, old: { bytes: 0 }, files: { bytes: 0 } });
      if (/^\/desk\/notes(\?|$)/.test(req.url) && req.method === 'GET') return say(200, { notes: mine });
      if (req.url === '/desk/notes') {
        const note = { id: `n${kept.size + 1}`.padEnd(12, '0'), whose, tags: [], version: 1, updated: now, ...b };
        kept.set(note.id, note);
        return say(201, { note });
      }
      const note = mine.find((n) => n.id === id);
      if (!note) return say(404, { error: 'No such note.' });
      if (req.method === 'PUT') Object.assign(note, b, { version: note.version + 1, updated: now });
      say(200, { note });
    });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  t.after(() => {
    service.closeAllConnections();
    service.close();
  });
  return `http://127.0.0.1:${service.address().port}`;
}

test('a note written in Work is there again, and Personal can’t find it', async (t) => {
  const { page, errors } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]], {
      work: true,
      pieces: await notesService(t),
    }),
    missing = [],
    notes = () => page.evaluate(async () => (await (await fetch('/desk/api/notes')).json()).notes.map((n) => n.title));
  await tab(page, 'diary').waitFor();
  await page.evaluate(() =>
    fetch('/desk/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Heron', body: 'mine' }),
    }),
  );
  assert.deepEqual(await notes(), ['Heron']);
  await choose(page, 'work', true);
  page.on('response', (r) => r.status() === 404 && missing.push(r.url()));
  assert.deepEqual(await notes(), []);
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page.locator('.panel li button', { hasText: 'Markdown, every version kept' }).first().click();
  const pane = page.locator('.pane[data-id]').last();
  await pane.waitFor();
  await page.waitForTimeout(800);
  await page.keyboard.type('Otters at work');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(3000);
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/work-note.png` });
  await page.reload();
  await page.getByText('Otters at work').first().waitFor();
  assert.equal((await notes()).length, 1);
  await choose(page, 'personal');
  assert.deepEqual(await notes(), ['Heron']);
  assert.equal(await page.getByText('Otters at work').count(), 0);
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
});

test('without a Work profile the menu says nothing of it', async (t) => {
  const { page } = await openDesk(t, [['diary', 'My diary', { panes: [slider('a')] }]]);
  await tab(page, 'diary').waitFor();
  await page.locator('.mark').click();
  await page.locator('.mode-pick').waitFor();
  assert.equal(await page.locator('.profile-pick').count(), 0);
});
