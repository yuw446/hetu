// The preview in the window for websites (desk/settings/site-preview.js): the page runs in the window, sealed, and a link leads to it only once it's asked for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES_HEADERS } from '../src/cards/site.js';
import { inWindow } from '../src/cards/site-preview.js';
import { openDesk } from './open.js';

const KEY = 'k'.repeat(32),
  LINK = `https://preview.hetu.example.com/${'l'.repeat(32)}`;

/** The window for websites on a real desk, with a stand-in for the server's part. page: what the preview has in it. */
async function start(t, html, { hash = 'a'.repeat(64) } = {}) {
  const { page, errors } = await openDesk(t, [['main', 'Main', { panes: [] }]]);
  await page.locator('.tab[data-board="main"]').first().waitFor();
  const is = { hash, asked: [], refuse: '' };
  await page.route('**/desk/api/site**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/desk/api/site', '');
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          host: 'hetu.example.com',
          name: 'lamps',
          hash: is.hash,
          also: '',
          aliases: [],
          alone: true,
          stays: [],
          notices: [],
          cards: [],
          live: null,
          sites: [],
        },
      });
    is.asked.push([path, route.request().postDataJSON()]);
    if (is.refuse) return route.fulfill({ status: 409, json: { error: is.refuse } });
    return route.fulfill({
      json: path === '/preview/link' ? { link: LINK } : { frame: `/desk/site/preview/${KEY}`, key: KEY, links: true },
    });
  });
  await page.route('**/desk/site/preview/*', (route) =>
    route.fulfill({ headers: inWindow(SITES_HEADERS), body: html }),
  );
  await page.evaluate(async () => {
    const desk = performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .find((n) => /\/desk\/v\/[^/]+\/desk\.js/.test(n)),
      { openSite } = await import(desk.replace('desk.js', 'settings/site.js'));
    const el = (tag, at = {}, ...kids) => {
      const n = document.createElement(tag);
      for (const [k, v] of Object.entries(at))
        if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, '');
        else if (v !== null && v !== false && v !== undefined) n.setAttribute(k, v);
      n.append(...kids.filter((x) => x !== null && x !== undefined));
      return n;
    };
    await openSite({
      el,
      fill: (n, ...kids) => n.replaceChildren(...kids.flat().filter(Boolean)),
      iconButton: (name, label, onclick) =>
        el('button', { type: 'button', class: 'icon', 'aria-label': label, onclick }),
      card: 'c1',
      name: 'Lamps',
    });
  });
  const win = page.locator('.site-look'),
    button = (name) => win.getByRole('button', { name, exact: true });
  return { page, errors, is, win, button, frame: win.frameLocator('.site-room iframe') };
}

test('the page runs in the window at both sizes, takes clicks, and stops when one goes back', async (t) => {
  const { errors, is, win, button, frame } = await start(
    t,
    '<!doctype html><button onclick="this.textContent = `${innerWidth} x ${innerHeight}`">Press</button>',
  );
  await button('Preview the page').click();
  await frame.getByRole('button').click();
  assert.equal(await frame.getByRole('button').innerText(), '1280 x 800');
  const inside = async () => {
    const [room, f] = await Promise.all([win.locator('.site-room').boundingBox(), win.locator('iframe').boundingBox()]);
    assert.ok(f.x >= room.x - 1 && f.y >= room.y - 1 && f.width <= room.width + 1 && f.height <= room.height + 1);
  };
  await inside();
  await button('Phone').click();
  await frame.getByRole('button').click();
  assert.equal(await frame.getByRole('button').innerText(), '390 x 844', 'the same page, still running');
  await inside();
  assert.deepEqual(
    is.asked.map(([p, b]) => [p, b.card, b.name, b.hash]),
    [['/preview', 'c1', 'lamps', is.hash]],
  );
  assert.equal(await button('Put online').isEnabled(), true, 'the press is right there');
  await button('Back to what goes out').click();
  assert.equal(await win.locator('iframe').count(), 0);
  assert.equal(await win.locator('.site-main').isVisible(), true);
  assert.deepEqual(errors, []);
});

test('a link is made only when it’s asked for', async (t) => {
  const { is, win, button, frame } = await start(t, '<!doctype html><p>Hi</p>');
  await button('Preview the page').click();
  await frame.getByText('Hi').waitFor();
  assert.equal(is.asked.length, 1);
  await button('Open elsewhere').click();
  const a = win.getByRole('link', { name: 'Open in a tab' });
  assert.equal(await a.getAttribute('href'), LINK);
  assert.equal(await a.getAttribute('rel'), 'noopener noreferrer');
  assert.ok(
    (await win.getByRole('img', { name: 'QR code of the preview' }).boundingBox()).width > 120,
    'large enough for a camera',
  );
  assert.deepEqual(
    await win
      .locator('.site-code path')
      .evaluateAll((l) => l.map((x) => [getComputedStyle(x).fill, getComputedStyle(x).stroke])),
    [
      ['rgb(255, 255, 255)', 'none'],
      ['rgb(0, 0, 0)', 'none'],
    ],
    'black on white, and no lines around its squares',
  );
  assert.deepEqual([is.asked[1][0], is.asked[1][1].key], ['/preview/link', KEY]);
});

test('no way out: the page can’t move its frame to Hetu or elsewhere, nor reach the desk', async (t) => {
  const { page, win, button } = await start(
    t,
    `<!doctype html><p id="got"></p><script>
      const got = [], at = location.origin === 'null' ? new URL(location.href).origin : '';
      try { parent.document.title; got.push('parent'); } catch {}
      try { document.cookie; got.push('cookie'); } catch {}
      try { top.location = at + '/desk/api/moved-top'; } catch {}
      try { if (open(at + '/desk/api/opened')) got.push('open'); } catch {}
      fetch(at + '/desk/api/fetched').then(() => got.push('fetch'), () => {});
      document.getElementById('got').textContent = 'tried ' + got.join(' ');
      setTimeout(() => { location = at + '/desk/api/state'; }, 200);
      setTimeout(() => { location = 'https://out.example/'; }, 500);
    </script>`,
  );
  const gone = [];
  page.context().on('request', (r) => {
    if (/moved-top|opened|fetched|desk\/api\/state|out\.example/.test(r.url()) && r.frame().parentFrame())
      gone.push(r.url());
  });
  const answered = [];
  page.context().on('response', (r) => {
    if (/moved-top|opened|fetched|out\.example/.test(r.url())) answered.push(r.url());
  });
  const at = page.url();
  await button('Preview the page').click();
  assert.equal(await win.frameLocator('.site-room iframe').locator('#got').innerText(), 'tried');
  await page.waitForTimeout(1200);
  assert.equal(page.url(), at);
  assert.equal(page.context().pages().length, 1);
  assert.deepEqual(answered, []);
  assert.deepEqual(gone, []);
});

test('what can’t be shown is said, and can be tried again', async (t) => {
  const { is, win, button, frame } = await start(t, '<!doctype html><p>Hi</p>');
  is.refuse = 'Something on the board changed since.';
  await button('Preview the page').click();
  await win.locator('.site-room').getByText(is.refuse).waitFor();
  assert.equal(await button('Open elsewhere').isVisible(), false);
  is.refuse = '';
  await button('Try again').click();
  await frame.getByText('Hi').waitFor();
});
