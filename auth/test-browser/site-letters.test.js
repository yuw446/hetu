// What visitors of a website wrote, on its Website card (desk/cards/letters.js), with a real server behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SITES_HEADERS, buildPage, makeSite } from '../src/cards/site.js';
import { letterFrame, letterRules, makeLetters } from '../src/cards/site-letters.js';
import { openDesk, playwright, ME } from './open.js';

const LONG =
  'I saw the letters on a friend’s screen and stayed for an hour. How do you make the dots glow like that?\n\nIs there a way to try it with my own words?';
export const LETTERS = [
  { words: 'Lovely page. The tube makes me think of my grandfather’s television.', answer: '', ago: 26 * 3600_000 },
  { words: '你好！字很好看。', answer: 'lin@example.com', ago: 3 * 3600_000 },
  { words: `${LONG}\nhttps://example.com/a <b>bold</b>`, answer: 'ana.long.address.of.hers@example.com', ago: 60_000 },
];
/** A board with a Website card that's online as "neotype", and what came in its box. */
export async function start(t, { on = true, letters = LETTERS, w = 480, h = 420, ...more } = {}) {
  const got = await openDesk(
    t,
    [
      [
        'b',
        'B',
        { camera: { x: 40, y: 60, scale: 1 }, panes: [{ id: 'web', app: 'site', x: 0, y: 0, w, h }], cables: [] },
      ],
    ],
    {
      env: () => ({ SITES_HOST: 'hetu.example.com' }),
      seed(db, desk) {
        const site = makeSite({ db, desk, made: {}, host: 'hetu.example.com' });
        db.prepare(
          "INSERT INTO desk_site (name, email, card, title, page, hash, codes, at) VALUES ('neotype', ?, 'web', 'x', '<p>', 'h', '{}', 1)",
        ).run(ME);
        if (!on) return;
        site.letters.change(ME, 'neotype', 'on');
        site.letters.there(ME, 'neotype', 'web', true);
        const add = db.prepare(
          "INSERT INTO site_letters (email, site, words, answer, at) VALUES (?, 'neotype', ?, ?, ?)",
        );
        for (const x of letters) add.run(ME, x.words, x.answer, Date.now() - x.ago);
      },
      ...more,
    },
  );
  await got.page.locator('.tab[data-board="b"]').first().click();
  return got;
}

test('the envelope says how many are new, and opens the messages as plain text', async (t) => {
  const { page, errors } = await start(t),
    post = page.locator('.site-post');
  await page.locator('.site-post', { hasText: '3' }).waitFor();
  assert.equal(await post.getAttribute('title'), '3 new messages');
  await post.click();
  const rows = page.locator('.site-letters li');
  await rows.nth(2).waitFor();
  assert.match(await rows.first().locator('p').innerText(), /<b>bold<\/b>$/);
  assert.equal(await rows.first().locator('p a, p b').count(), 0, 'no link and no markup of theirs');
  assert.equal(await rows.nth(1).locator('a').getAttribute('href'), 'mailto:lin@example.com');
  await page.locator('.site-post[title="Messages from visitors"]').waitFor();
  assert.equal(await page.locator('.site-letters li.fresh').count(), 3, 'they stay marked while it’s open');
  const bin = rows.nth(1).locator('button');
  await bin.click();
  assert.equal(await rows.count(), 3, 'one press deletes nothing');
  await bin.click();
  await page.waitForFunction(() => document.querySelectorAll('.site-letters li').length === 2);
  const all = page.getByRole('button', { name: 'Delete all' });
  await all.click();
  await all.click();
  await page.getByText('No messages yet.').waitFor();
  assert.deepEqual(errors, []);
});

test('the switch: on says to press Update, off counts at once', async (t) => {
  const { page, errors } = await start(t, { on: false });
  await page.locator('.site-post').click();
  const may = page.getByLabel('Visitors can write to me');
  await may.waitFor();
  assert.equal(await may.isChecked(), false);
  await may.click();
  await page.getByText('Press Update to put the box on the page.').waitFor();
  await may.click();
  await page.waitForFunction(() => !document.querySelector('.site-letters p[role=status]').textContent);
  const { on } = await page.evaluate(() => fetch('/desk/api/site/letters?name=neotype').then((r) => r.json()));
  assert.equal(on, false);
  assert.deepEqual(errors, []);
});

/** A page with a box, at an address that sends what nginx does (deploy/nginx-sites.conf). html: what its card has in it. */
async function visit(t, html, { touch = false } = {}) {
  const AT = 'neotype.hetu.example.com',
    letters = makeLetters({
      db: new DatabaseSync(':memory:'),
      to: 'Fran',
      owner: () => ME,
      now: () => Date.now() + later,
    }),
    draw = `const v = document.getElementById('view'), p = v.getContext('2d'); const tick = () => { p.fillRect(0, 0, 32, 18); hetu.send('video', v); requestAnimationFrame(tick); }; tick();`,
    page = buildPage(
      [
        {
          name: 'A',
          code: `<canvas id="view" width="32" height="18"></canvas>${html}<script>${draw}</script>`,
          saved: null,
          texts: {},
          takes: '',
          gives: 'video',
        },
      ],
      [],
      [],
      'neotype',
      [],
      [],
      'Fran',
    );
  let later = 0;
  letters.change(ME, 'neotype', 'on');
  letters.there(ME, 'neotype', 'web', true);
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({
      viewport: touch ? { width: 390, height: 844 } : { width: 900, height: 600 },
      hasTouch: touch,
    }),
    asked = [];
  p.setDefaultTimeout(8000);
  await p.route('**/*', async (route) => {
    const q = route.request(),
      u = new URL(q.url());
    asked.push(`${q.method()} ${u.host}${u.pathname}${u.search}`);
    if (u.host !== AT) return route.abort();
    const csp = (rules) => ({ ...SITES_HEADERS, 'Content-Security-Policy': rules });
    if (u.pathname === '/')
      return route.fulfill({
        headers: csp(`${SITES_HEADERS['Content-Security-Policy']}; ${letterFrame(AT)}`),
        body: page,
      });
    if (q.method() === 'GET') return route.fulfill({ headers: csp(letterRules(AT)), body: letters.page('neotype') });
    const { status, stamp = '' } = letters.take('neotype', q.postData(), '192.0.2.1');
    return route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' }, body: stamp });
  });
  await p.goto(`https://${AT}/`);
  await p.locator('body.plays').waitFor();
  return { p, asked, letters, wait: () => (later = 5000), frame: () => p.frameLocator('iframe') };
}

test('on the page: a button of its own, and what a visitor writes arrives', async (t) => {
  const { p, letters, wait, frame, asked } = await visit(t, '');
  assert.deepEqual(asked, ['GET neotype.hetu.example.com/'], 'the box is asked for only once it opens');
  await p.getByRole('button', { name: 'Write to Fran' }).click();
  await frame().getByLabel('Write to Fran', { exact: true }).last().fill('Hello');
  wait();
  await frame().getByRole('button', { name: 'Send' }).click();
  await frame().getByText('Sent. Thank you for writing.').waitFor();
  assert.equal(letters.list(ME, 'neotype').letters[0].words, 'Hello');
  await p.keyboard.press('Escape');
  await p.locator('#letter').waitFor({ state: 'hidden' });
});

test('in a card’s own place, where its code can’t read it, send anything, or put another address in a frame', async (t) => {
  const { p, asked, letters, frame } = await visit(
    t,
    '<div data-letter style="position: absolute; left: 10px; top: 10px; width: 250px; visibility: visible"></div>',
    { touch: true },
  );
  await frame().locator('#words').waitFor();
  assert.equal(await p.locator('#write').count(), 0);
  assert.equal(await p.locator('#stage').getAttribute('aria-hidden'), null);
  const tried = await p.evaluate(async () => {
    const f = document.querySelector('#stage > div').shadowRoot.querySelector('iframe'),
      other = document.createElement('iframe');
    let read = 'read';
    try {
      read = f.contentWindow.document.title;
    } catch (e) {
      read = e.name;
    }
    other.src = 'https://example.com/?leak';
    document.body.append(other);
    const post = await fetch('/letter', { method: 'POST', body: '{"words":"x"}' }).then(
      () => 'sent',
      () => 'refused',
    );
    await new Promise((r) => {
      setTimeout(r, 300);
    });
    return { read, post, doc: f.contentDocument };
  });
  assert.deepEqual(tried, { read: 'SecurityError', post: 'refused', doc: null });
  assert.deepEqual(asked, ['GET neotype.hetu.example.com/', 'GET neotype.hetu.example.com/letter']);
  assert.equal(letters.list(ME, 'neotype').letters.length, 0);
});
