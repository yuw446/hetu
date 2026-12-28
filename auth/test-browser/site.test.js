// What the window for websites says at the top of the screen: that it's under way, that it worked, and that it didn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isPicture } from '../src/cards/site-picture.js';
import { openDesk } from './open.js';

/** What nginx lets through to an address of the desk that has no place of its own, in bytes. */
const CONF = fs.readFileSync(new URL('../../deploy/nginx-hetu.conf', import.meta.url), 'utf8'),
  ROOM = 1024 * Number(CONF.split('location ^~ /desk/ {')[1].match(/client_max_body_size (\d+)k;/)[1]);
assert.ok(!CONF.includes('/desk/api/site'), 'the website’s address has a limit of its own: read that one here');

/** The desk, with a stand-in for the server's part of websites. is: what's online there, and what goes wrong. */
async function start(t) {
  const { page, errors } = await openDesk(t, [['main', 'Main', { panes: [] }]]);
  await page.locator('.tab[data-board="main"]').first().waitFor();
  const is = {
    live: null,
    no: '',
    cut: false,
    deaf: false,
    sent: 0,
    changes: undefined,
    cards: [],
    late: 0,
    aliases: [],
    also: '',
  }; // no: refused, with this. cut: done, but the answer gets lost. deaf: looking fails. late: looking takes this long. aliases: second addresses there are, and also: the one it has
  const slow = () =>
    new Promise((r) => {
      setTimeout(r, 400);
    });
  // The server's part, in its own words: src/cards/site.js has its own tests.
  await page.route('**/desk/api/site**', async (route) => {
    const how = route.request().method(),
      asked = new URL(route.request().url()).searchParams.get('name') ?? 'lamps';
    if (how === 'GET') {
      if (is.deaf) return route.abort();
      if (is.late)
        await new Promise((r) => {
          setTimeout(r, is.late);
        });
      const also = new URL(route.request().url()).searchParams.get('also') ?? is.also;
      const now = {
        host: 'hetu.example.com',
        name: asked,
        hash: also ? `new ${also}` : 'new',
        also,
        aliases: is.aliases,
        alone: true,
        stays: [],
        notices: [],
        cards: is.cards,
        changes: is.changes,
      };
      return route.fulfill({
        json: { ...now, live: asked === 'lamps' ? is.live : null, sites: is.live ? [is.live] : [] },
      });
    }
    await slow();
    is.sent++;
    // nginx is in front of Hetu, and stops what's too big with a page of its own.
    if ((route.request().postDataBuffer()?.length ?? 0) > ROOM)
      return route.fulfill({ status: 413, contentType: 'text/html', body: '<h1>413 Request Entity Too Large</h1>' });
    is.body = how === 'POST' ? route.request().postDataJSON() : null;
    if (is.no) return route.fulfill({ status: 409, json: { error: is.no } });
    is.live = how === 'POST' ? { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'new' } : null;
    if (is.cut) return route.abort();
    return route.fulfill({ json: { live: is.live, sites: is.live ? [is.live] : [] } });
  });
  const open = (how = {}) =>
    page.evaluate(async (more) => {
      const desk = performance
          .getEntriesByType('resource')
          .map((r) => r.name)
          .find((n) => /\/desk\/v\/[^/]+\/desk\.js/.test(n)),
        { openSite } = await import(desk.replace('desk.js', 'settings/site.js')),
        { icon } = await import(desk.replace('desk.js', 'shared/icons.js'));
      const el = (tag, at = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(at))
          if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
          else if (v === true) n.setAttribute(k, '');
          else if (v !== null && v !== false && v !== undefined) n.setAttribute(k, v);
        n.append(...kids.filter((x) => x !== null && x !== undefined));
        return n;
      };
      const iconButton = (name, label, onclick, extra = {}) =>
        el('button', { type: 'button', class: 'icon', 'aria-label': label, onclick, ...extra }, icon(name));
      await openSite({
        el,
        fill: (n, ...kids) => n.replaceChildren(...kids.flat().filter(Boolean)),
        iconButton,
        card: 'c1',
        name: 'Lamps',
        other: () => {
          window.wholeBoard = (window.wholeBoard || 0) + 1;
        },
        ...(more.shows ? { picture: async () => window.shot } : {}),
        ...more,
      });
    }, how);
  const toast = page.locator('.toast'),
    press = (name) => page.locator('.site-look footer').getByRole('button', { name, exact: true }).click(),
    says = (text) => toast.filter({ hasText: text }).waitFor();
  return { page, errors, is, open, toast, press, says };
}

test('putting a website online, updating it and taking it offline each say so, in the window and after it', async (t) => {
  const { page, errors, is, open, toast, press, says } = await start(t);
  await open();
  await press('Put online');
  await says('Putting lamps.hetu.example.com online…');
  await says('lamps.hetu.example.com is online');
  assert.equal(await toast.count(), 1, 'one at a time');
  assert.equal(await toast.getByRole('link', { name: 'Open' }).getAttribute('href'), 'https://lamps.hetu.example.com/');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.site-look').waitFor({ state: 'detached' });
  assert.equal(await toast.isVisible(), true, 'still there on the board, once the window has closed');

  is.live = { ...is.live, hash: 'old' };
  await open();
  is.no = 'Something on the board changed since.';
  await press('Update');
  await says('Updating lamps.hetu.example.com…');
  await says('lamps.hetu.example.com wasn’t updated');
  await says(is.no);
  assert.equal(await toast.getAttribute('role'), 'alert');
  await toast.getByRole('button', { name: 'Close this notice' }).click(); // it can be pressed although a window is open
  await toast.waitFor({ state: 'detached' });

  is.no = '';
  await press('Update');
  await page.keyboard.press('Escape'); // closed before the answer: it's said on the board
  await says('lamps.hetu.example.com is updated');
  await page.locator('body > .toast').waitFor();

  await open();
  await press('Take offline');
  await says('lamps.hetu.example.com is offline');
  assert.deepEqual(errors, []);
});

test('an answer that got lost: it says what is really online, or that nobody knows', async (t) => {
  const { errors, is, open, toast, press, says } = await start(t);
  is.cut = true;
  await open();
  await press('Put online');
  await says('lamps.hetu.example.com is online');
  await press('Take offline');
  await says('lamps.hetu.example.com is offline');

  is.deaf = true;
  await press('Put online');
  await says('lamps.hetu.example.com may not be online');
  assert.equal(await toast.getByRole('link', { name: 'Open' }).getAttribute('href'), 'https://lamps.hetu.example.com/');
  assert.ok(is.live, 'and it is online');
  assert.deepEqual(errors, []);
});

test('a yes counts when another address was typed meanwhile, and that one couldn’t be looked up', async (t) => {
  const { page, errors, is, open, press, says } = await start(t);
  await open();
  await press('Put online');
  is.deaf = true;
  await page.locator('#site-name').fill('other');
  await says('lamps.hetu.example.com is online');
  assert.deepEqual(errors, []);
});

test('what’s in the list can be taken offline after a look that failed', async (t) => {
  const { page, errors, is, open, says } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'new' };
  await open();
  await page.locator('#site-name').fill('other');
  await page.getByRole('button', { name: 'Take lamps offline' }).waitFor();
  is.deaf = true;
  await page.locator('#site-name').fill('other-2');
  await page.locator('.site-look .said.bad').waitFor();
  await page.getByRole('button', { name: 'Take lamps offline' }).click();
  await says('lamps.hetu.example.com is offline');
  assert.equal(is.sent, 1);
  assert.equal(is.live, null);
  assert.deepEqual(errors, []);
});

test('before Update, the window says what it changes in the cards’ own words, or that nothing did', async (t) => {
  const { page, errors, is, open } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'new' };
  await open();
  const news = page.locator('dialog:not(.fading) .site-news'),
    go = page.locator('.site-look footer').getByRole('button', { name: 'Update', exact: true });
  await page.locator('.site-out').getByText('Nothing changed since the last time.').waitFor();
  assert.equal(await go.isDisabled(), true);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  is.live.hash = 'old';
  const code =
    '<label><span>Look</span><select id="look-of"><option value="a">Invert</option><option value="b">Force field</option></select></label><img src=x onerror="window.ran = 1"><script>window.ran = 1; hetu.control("dots", { label: "Grain size" })</script>';
  is.changes = {
    foot: {
      was: { label: '', links: [], buttons: false },
      now: { label: 'by fran', links: [{ text: 'projects', url: 'https://example.com/' }], buttons: false },
    },
    leaving: { was: null, now: 'away' },
    cards: [
      {
        name: 'Camera',
        kind: 'changed',
        words: code,
        saved: { was: { dots: 1, softEdge: false }, now: { dots: 2.00049, softEdge: true } },
        code: { was: 'one\ntwo', now: 'one\n<b>three</b>', from: 6, to: 7 },
        texts: [
          {
            inlet: 'layers',
            label: 'Layers',
            from: 'Mouse trail',
            was: '{"mouse":{"look":"a"}}',
            now: '{"mouse":{"look":"b"}}',
            code,
          },
        ],
      },
      { name: 'Stroke', kind: 'added' },
    ],
  };
  await open();
  await news.waitFor();
  for (const row of await news.locator('.site-row > details').all())
    await row.evaluate((n) => {
      n.open = true;
    });
  const words = (await news.innerText()).replace(/\s+/g, ' ');
  for (const say of [
    'Label added: by fran',
    'Link added: projects to https://example.com/',
    'Open in from the same tab to a new tab',
    'Ask first from never to before other sites',
    'Mouse trail, in Layers',
    'Look from Invert to Force field',
    'Grain size from 1 to 2',
    '1 value it keeps for itself',
    'New code, version 7 instead of 6',
    'Stroke New on the website',
  ])
    assert.ok(words.includes(say), `${say} in ${words}`);
  assert.equal(await go.isDisabled(), false);
  assert.ok(words.includes('Camera New code'), 'the row says so before it’s opened');
  const line = news.locator('.site-lines', { hasText: 'Compare the code' }).locator('.line-in');
  assert.equal(await line.isVisible(), false);
  await news.getByText('Compare the code').click();
  assert.equal(await line.innerText(), '+<b>three</b>');
  assert.equal(await page.evaluate(() => window.ran), undefined, 'a card’s code is only read');
  assert.deepEqual(errors, []);
});

test('a card with thousands of settings doesn’t hold the window up, and a long line shows where it differs', async (t) => {
  const { page, errors, is, open } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'old' };
  const long = 'x'.repeat(900);
  is.changes = {
    cards: [
      {
        name: 'Big',
        kind: 'changed',
        words: '<p>'.repeat(60000),
        saved: {
          was: Object.fromEntries(Array.from({ length: 7900 }, (_, i) => [`k${i}`, 1])),
          now: Object.fromEntries(Array.from({ length: 7900 }, (_, i) => [`k${i}`, 2])),
        },
        code: { was: `${long}1`, now: `${long}2`, from: 1, to: 2 },
      },
    ],
  };
  const from = Date.now();
  await open();
  const news = page.locator('dialog:not(.fading) .site-news');
  await news.getByText('7,900 values it keeps for itself').first().waitFor({ timeout: 20000 });
  assert.ok(Date.now() - from < 15000, `${Date.now() - from} ms`);
  await news.locator('.site-row summary').first().click();
  await news.getByText('Compare the code').click();
  assert.match(await news.locator('.site-lines').last().locator('.line-in').innerText(), /^\+…x+2$/);
  assert.deepEqual(errors, []);
});

const card = (name, texts = []) => ({
  name,
  card: `p-${name}`,
  source: `<p>${name}</p>`,
  by: 'agent',
  saved: { size: 2 },
  texts,
  code: 'same',
});

test('a card with texts plugged in: the window shows them, and offers its cards too', async (t) => {
  const { page, errors, is, open } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'old' };
  is.cards = [
    card('Camera', [
      { inlet: 'layers', text: '{"kind":"layer","name":"Stroke"}' },
      { inlet: 'words', text: 'NEO LAB' },
    ]),
    card('Stroke'),
  ];
  await open();
  const out = page.locator('.site-out');
  assert.match(await out.getByLabel('Text plugged into “layers”').textContent(), /^\{\n "kind": "layer",/);
  assert.equal(await out.getByLabel('Text plugged into “words”').textContent(), 'NEO LAB');
  assert.equal(await out.getByText('Looking at what would go out').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Update', exact: true }).isEnabled(), true);
  assert.equal(await page.evaluate(() => window.wholeBoard), undefined, 'not before it’s pressed');
  await page.getByRole('button', { name: 'The board with its cards' }).click();
  assert.equal(await page.evaluate(() => window.wholeBoard), 1);
  assert.deepEqual(errors, []);
});

test('a first look that fails says why in place of “Looking…”, and can be tried again', async (t) => {
  const { page, errors, is, open, press, says } = await start(t);
  const out = page.locator('.site-out'),
    go = page.getByRole('button', { name: 'Put online', exact: true }),
    again = out.getByRole('button', { name: 'Try again' });
  is.deaf = true;
  await open();
  await out.getByText('Hetu can’t be reached').waitFor();
  assert.equal(await out.getByText('Looking at').count(), 0);
  assert.equal(await go.isDisabled(), true);

  // An answer the window can't show, whatever the cause
  is.deaf = false;
  is.cards = [{ ...card('Camera'), texts: null }];
  await again.click();
  await out.getByText('This is a fault in Hetu').waitFor();
  assert.equal(await go.isDisabled(), true, 'what can’t be shown can’t go out');

  is.cards = [card('Camera')];
  await again.click();
  await out.getByLabel('What Camera saved').waitFor({ state: 'attached' });
  assert.equal(await again.count(), 0);
  await press('Put online');
  await says('lamps.hetu.example.com is online');
  assert.deepEqual(errors, []);
});

test('a look that takes long says what it waits for, and stops by itself', async (t) => {
  const { page, errors, is, open } = await start(t);
  is.late = 1500;
  const opened = open({ limits: { slow: 300, look: 900 } });
  const out = page.locator('.site-out');
  await out.getByText('Hetu is still reading the cards').waitFor();
  await opened;
  await out.getByText('Hetu gave no answer').waitFor();
  is.late = 0;
  await out.getByRole('button', { name: 'Try again' }).click();
  await page.waitForFunction(() => !document.querySelector('.site-look .save').disabled);
  assert.deepEqual(errors, []);
});

test('fonts that came with a computer: a warning that names them, and a press that says so', async (t) => {
  const { page, errors, is, open } = await start(t);
  const letters = { 0: 'x'.repeat(200) },
    fonts = (...names) => ({ kind: 'pixel-font', fonts: names.map((name) => ({ name, g: letters })) });
  is.cards = [
    { ...card('Words', [{ inlet: 'font', text: JSON.stringify(fonts('Brick', 'Lucida Grande 10', 'Helvetica 10')) }]) },
    { ...card('Look'), saved: { font: 'Helvetica', size: 3 } },
  ];
  await open();
  const care = page.locator('.site-care');
  await care.getByText('2 fonts from your computer would go public').waitFor();
  assert.match(await care.innerText(), /Lucida Grande 10 and Helvetica 10, in Words\./);
  await page.getByRole('button', { name: 'Put online anyway', exact: true }).waitFor();
  assert.equal(
    await page.locator('.site-row', { hasText: 'Look' }).locator('strong').count(),
    0,
    'a name isn’t a font',
  );
  assert.deepEqual(errors, []);
});

test('a picture full of detail still fits through nginx, and one that doesn’t stays behind', async (t) => {
  const { page, errors, is, open, press, says } = await start(t);
  const src = await page.evaluate(async () => {
    const at = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .find((n) => /\/desk\/v\/[^/]+\/desk\.js/.test(n));
    const { pictureOf } = await import(at.replace('desk.js', 'settings/site-look.js'));
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const g = c.getContext('2d'),
      all = g.createImageData(c.width, c.height);
    for (let i = 0; i < all.data.length; i++) all.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
    g.putImageData(all, 0, 0);
    window.shot = pictureOf(c);
    return window.shot;
  });
  assert.ok(isPicture(src) && src.length < 50_000, String(src.length));
  is.cards = [card('Camera')];
  await open({ shows: true });
  await press('Put online');
  await says('is online');
  assert.equal(is.body.picture, src);

  await page.keyboard.press('Escape');
  await page.locator('.site-look').waitFor({ state: 'detached' });
  is.live = { ...is.live, hash: 'old' };
  await page.evaluate((n) => (window.shot = `data:image/jpeg;base64,/9j/${'A'.repeat(n)}`), ROOM);
  await open({ shows: true });
  await press('Update');
  await says('lamps.hetu.example.com is updated');
  assert.equal(is.body.picture, undefined);
  assert.equal(is.body.hash, 'new');
  assert.deepEqual(
    errors.filter((e) => !/413/.test(e)),
    [],
  );
});

test('the window shows what the page looks like, and sends that picture along to keep', async (t) => {
  const { page, errors, is, open, press, says } = await start(t);
  const src = await page.evaluate(async () => {
    const at = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .find((n) => /\/desk\/v\/[^/]+\/desk\.js/.test(n));
    const { pictureOf } = await import(at.replace('desk.js', 'settings/site-look.js'));
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 400;
    window.shot = pictureOf(c);
    return window.shot;
  });
  assert.ok(isPicture(src), src.slice(0, 40));
  is.cards = [card('Camera')];
  await open({ shows: true });
  assert.equal(await page.locator('.site-looks img').getAttribute('src'), src);
  await press('Put online');
  await says('is online');
  assert.equal(is.body.picture, src);
  assert.deepEqual(errors, []);
});

test('a second address: one that’s free can be picked, and Update says what it does', async (t) => {
  const { page, errors, is, open, press, says } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'new', also: '' };
  await open();
  const pick = page.getByLabel('Also at'),
    update = page.locator('.site-look footer').getByRole('button', { name: 'Update', exact: true });
  await page.locator('.site-look footer').getByRole('link', { name: 'Open lamps.hetu.example.com' }).waitFor();
  assert.equal(await pick.isVisible(), false, 'nothing to pick from, nothing to see');
  await page.keyboard.press('Escape');
  await page.locator('.site-look').waitFor({ state: 'detached' });

  is.aliases = [
    { address: 'neotype.example.com', site: '' },
    { address: 'shop.example.com', site: 'shop' },
  ];
  is.changes = { cards: [] };
  await open();
  await pick.waitFor();
  assert.equal(await pick.inputValue(), '');
  assert.equal(await update.isDisabled(), true, 'the same page as online');
  assert.equal(await pick.locator('option', { hasText: 'shows “shop”' }).isDisabled(), true);
  /** How far the second address stands under the first, in pixels, both measured at once. */
  const apart = () =>
    pick.evaluate((second) => {
      const middle = (n) => (n.getBoundingClientRect().top + n.getBoundingClientRect().bottom) / 2;
      return middle(second) - middle(document.querySelector('#site-name'));
    });
  assert.ok(Math.abs(await apart()) <= 1, 'both addresses on one row');
  await pick.selectOption('neotype.example.com');
  await page.getByText('neotype.example.com shows this page too.').waitFor();
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/also.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/also-phone.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok((await apart()) > 20, 'one under the other on a phone');
  const [box, room] = [await pick.boundingBox(), await page.locator('.site-look').boundingBox()];
  assert.ok(box.x + box.width <= room.x + room.width, 'it fits on a phone');
  await press('Update');
  await says('neotype.example.com shows it too.');
  assert.equal(is.body.also, 'neotype.example.com');
  assert.equal(is.body.hash, 'new neotype.example.com');
  assert.deepEqual(errors, []);
});

test('what’s known of the address is behind its icon, and only what’s in the way stands in the open', async (t) => {
  const { page, errors, is, open } = await start(t);
  is.live = { name: 'lamps', title: 'Lamps', card: 'c1', at: Date.now(), hash: 'old' };
  await open();
  const foot = page.locator('.site-look footer'),
    about = foot.getByRole('button', { name: 'About this address' }),
    tip = foot.getByRole('tooltip', { includeHidden: true }),
    said = foot.locator('.said'),
    tall = () => foot.evaluate((n) => n.offsetHeight);
  await about.waitFor();
  assert.equal(await tip.isVisible(), false);
  assert.equal(await said.isVisible(), false);
  const usual = await tall();
  await about.hover();
  await tip.filter({ hasText: 'It changes when you press Update.' }).waitFor();
  await tip.and(page.locator(':visible')).waitFor();
  await page.mouse.move(5, 5);
  await tip.waitFor({ state: 'hidden' });
  await about.click();
  await page.mouse.move(5, 5);
  assert.equal(await tip.isVisible(), true, 'a tap keeps it open');
  await page.keyboard.press('Escape');
  await tip.waitFor({ state: 'hidden' });
  assert.equal(await foot.isVisible(), true, 'Escape closes only that');

  // Another card's page is about to be replaced: that isn't hidden behind an icon.
  is.live = { ...is.live, title: 'Shop', card: 'c2' };
  await page.locator('#site-name').fill('other');
  await foot.getByRole('link').waitFor({ state: 'hidden' });
  await page.locator('#site-name').fill('lamps');
  await said.filter({ hasText: 'in place of “Shop”.' }).waitFor();
  assert.equal(await tall(), usual, 'the foot keeps its height');
  assert.deepEqual(errors, []);
});
