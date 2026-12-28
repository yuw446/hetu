// A board on its website (src/site/board.js), as a visitor gets it: cards that hear each other along the cords only, moving around, and no way out. And the window
// that puts it there.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { framePage } from '../src/custom/made.js';
import { buildBoard } from '../src/cards/site-board.js';
import { SITES_HEADERS } from '../src/cards/site.js';
import { openDesk, playwright } from './open.js';

const socket = (name, type) => ({ name, type, label: name });
/** A card that shows what comes in. */
const LISTENS = `<main><p id="said">nothing</p><p id="n"></p><p id="hits">0</p><canvas id="c" width="4" height="4"></canvas></main><script>
const at = (id) => document.getElementById(id); let hits = 0;
hetu.on('words', (t) => { at('said').textContent = t; });
hetu.on('level', (n) => { at('n').textContent = n; });
hetu.on('go', () => { at('hits').textContent = ++hits; hetu.save({ hits }); });
hetu.on('video', (v) => { at('c').getContext('2d').drawImage(v, 0, 0); at('c').dataset.colour = at('c').getContext('2d').getImageData(1, 1, 1, 1).data.join(); });
hetu.ready.then((s) => { if (s?.said) at('said').dataset.saved = s.said; });</script>`;
const DRAWS = `<canvas id="d" width="4" height="4"></canvas><script>const d = document.getElementById('d'), x = d.getContext('2d');
(function go() { x.fillStyle = '#ff0000'; x.fillRect(0, 0, 4, 4); hetu.send('video', d); requestAnimationFrame(go); })();</script>`;

async function visit(t, cards, cords, options = {}) {
  const asked = [],
    page = () =>
      buildBoard({
        title: 'Neotype Lab',
        by: 'fran',
        cards: cards.map((c, i) => ({
          name: c.id,
          x: 312 * i,
          y: 0,
          w: 288,
          h: 240,
          colour: '',
          in: [],
          out: [],
          ...c,
          ...(c.code
            ? {
                code: undefined,
                saved: c.saved ?? null,
                framed: { kind: 'part', page: framePage(c.code.replaceAll('OUR-ADDRESS', base)) },
              }
            : {}),
        })),
        cords,
      });
  const s = http.createServer((q, r) => {
    asked.push(q.url);
    r.writeHead(200, SITES_HEADERS);
    r.end(page());
  });
  await new Promise((go) => s.listen(0, '127.0.0.1', go));
  const base = `http://127.0.0.1:${s.address().port}/`;
  const b = await (await playwright()).chromium.launch({ args: ['--no-proxy-server'] });
  t.after(async () => {
    await b.close();
    s.close();
    s.closeAllConnections();
  });
  const p = await b.newPage({ viewport: { width: 1400, height: 800 }, ...options }),
    errors = [];
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base);
  return { p, errors, asked, base, frame: (name) => p.frameLocator(`iframe[title="${name}"]`) };
}
const has = (locator, text) => locator.filter({ hasText: text }).waitFor();

test('what a card gives reaches the cards it’s plugged into: words, numbers, triggers and pictures', async (t) => {
  const inlets = [
      socket('words', 'text'),
      socket('level', 'number'),
      socket('go', 'trigger'),
      socket('video', 'video'),
    ],
    { p, errors, frame } = await visit(
      t,
      [
        { id: 'c1', kind: 'note', text: 'hello', out: [socket('text', 'text')] },
        { id: 'c2', kind: 'slider', value: 0.25, out: [socket('level', 'number')] },
        { id: 'c3', kind: 'button', out: [socket('trigger', 'trigger')] },
        { id: 'c4', kind: 'made', code: DRAWS, out: [socket('video', 'video')] },
        { id: 'c5', kind: 'made', code: LISTENS, saved: { said: 'before' }, in: inlets },
        { id: 'c6', kind: 'made', code: LISTENS, in: [] },
        { id: 'c7', kind: 'note', text: 'mine', in: [socket('text', 'text')], out: [] },
      ],
      [
        ['c1', 'text', 'c5', 'words', 'text'],
        ['c2', 'level', 'c5', 'level', 'number'],
        ['c3', 'trigger', 'c5', 'go', 'trigger'],
        ['c4', 'video', 'c5', 'video', 'video'],
        ['c1', 'text', 'c7', 'text', 'text'],
      ],
    ),
    c5 = frame('c5');
  await has(c5.locator('#said'), 'hello');
  assert.equal(await c5.locator('#said').getAttribute('data-saved'), 'before');
  await has(c5.locator('#n'), '0.25');
  await c5.locator('#c[data-colour="255,0,0,255"]').waitFor();
  await p.locator('textarea').first().fill('hello you');
  await has(c5.locator('#said'), 'hello you');
  await has(p.locator('.came'), 'hello you');
  await p.locator('input[type="range"]').fill('0.75');
  await has(c5.locator('#n'), '0.75');
  await p.getByRole('button', { name: 'c3' }).click();
  await has(c5.locator('#hits'), '1');
  assert.equal(await frame('c6').locator('#said').textContent(), 'nothing', 'no cord, no words');
  await p.getByRole('button', { name: 'Start over' }).click();
  await has(c5.locator('#hits'), '0');
  assert.equal(await p.locator('textarea').first().inputValue(), 'hello');
  assert.deepEqual(errors, []);
});

test('moving around: a card by its name, the board by its ground, the wheel, keys and two fingers, over a card too', async (t) => {
  const { p, errors } = await visit(
      t,
      [
        { id: 'c1', kind: 'note', text: 'a', out: [socket('text', 'text')] },
        { id: 'c2', kind: 'made', code: LISTENS, in: [socket('words', 'text')] },
      ],
      [['c1', 'text', 'c2', 'words', 'text']],
    ),
    view = () =>
      p.evaluate(() => new DOMMatrix(document.getElementById('world').style.transform)).then((m) => [m.e, m.f, m.a]),
    settled = async (was) => {
      await p.waitForFunction(
        (x) => new DOMMatrix(document.getElementById('world').style.transform).toString() !== x,
        was,
      );
    },
    now = () => p.evaluate(() => new DOMMatrix(document.getElementById('world').style.transform).toString());
  await p.frameLocator('iframe').locator('#said').filter({ hasText: 'a' }).waitFor();
  const name = p.getByRole('heading', { name: 'c1' }),
    cord = () => p.locator('svg path').getAttribute('d'),
    [a, d] = [await name.boundingBox(), await cord()];
  await p.mouse.move(a.x + 40, a.y + 10);
  await p.mouse.down();
  await p.mouse.move(a.x - 56, a.y + 58, { steps: 4 });
  await p.mouse.up();
  const b = await name.boundingBox();
  assert.deepEqual([b.x - a.x, b.y - a.y], [-96, 48]);
  assert.notEqual(await cord(), d, 'its cord comes along');

  const [x, y, k] = await view();
  await p.mouse.move(60, 700);
  await p.mouse.down();
  await p.mouse.move(110, 660, { steps: 3 });
  await p.mouse.up();
  assert.deepEqual(await view(), [x + 50, y - 40, k]);
  const over = await p.locator('iframe').boundingBox();
  await p.mouse.move(over.x + 100, over.y + 180);
  let was = await now();
  await p.mouse.wheel(0, 60);
  await settled(was);
  assert.equal((await view())[1], y - 100, 'the wheel over a card moves the board');
  was = await now();
  await p.keyboard.down('Control');
  await p.mouse.wheel(0, 30);
  await p.keyboard.up('Control');
  await settled(was);
  assert.ok((await view())[2] < k);
  await p.locator('main').focus();
  was = await now();
  await p.keyboard.press('ArrowRight');
  await settled(was);
  await name.click();
  assert.ok((await view())[2] > 1, 'a press on its name shows a card large');
  await p.getByRole('button', { name: 'Whole board' }).click();
  assert.ok((await view())[2] <= 1);
  assert.deepEqual(errors, []);
});

test('no way out: a card that tries can’t ask, leave, open, read its neighbours or the page, nor stop it by sending without end', async (t) => {
  const TRIES = `<a id="link" href="https://out.example/">x</a><p id="got"></p><script>
const BASE = 'OUR-ADDRESS', got = [], note = (k) => { got.push(k); document.getElementById('got').textContent = got.join(' '); };
(async () => {
  try { await fetch(BASE + 'fetch'); note('fetch'); } catch {}
  new Image().src = BASE + 'img';
  try { parent.document.title; note('parent'); } catch {}
  try { parent.frames[1].document.title; note('neighbour'); } catch {}
  try { top.location = BASE + 'top'; note('sent-top'); } catch {}
  try { if (open(BASE + 'open')) note('open'); } catch {}
  try { localStorage.x = 1; note('storage'); } catch {}
  parent.postMessage({ hetu: 'hello' }, '*');
  try { await hetu.ask(BASE + 'ask'); note('ask'); } catch {}
  for (let i = 0; i < 5000; i++) hetu.send('words', 'n' + i);
  hetu.send('nothere', 'x');
  document.getElementById('link').click();
  setTimeout(() => { location = BASE + 'self'; }, 300);
})();</script>`;
  // The address is only known once it's served, so the card takes it from where the page is.
  const { p, asked, base, frame } = await visit(
    t,
    [
      {
        id: 'c1',
        kind: 'made',
        code: TRIES,
        out: [socket('words', 'text')],
      },
      { id: 'c2', kind: 'made', code: LISTENS, in: [socket('words', 'text')] },
    ],
    [['c1', 'words', 'c2', 'words', 'text']],
  );
  await has(frame('c2').locator('#said'), /^n\d+$/);
  await p.waitForTimeout(1000);
  assert.deepEqual(
    asked.filter((u) => u !== '/favicon.ico'),
    ['/'],
    'only the page itself was asked for',
  );
  assert.equal(p.url(), base);
  assert.equal(p.context().pages().length, 1);
  const said = await p
    .frames()
    .find((f) => f.parentFrame())
    ?.evaluate(() => document.getElementById('got')?.textContent)
    .catch(() => '');
  assert.ok(!/fetch|parent|neighbour|open|storage|ask/.test(said || ''), said);
  await p.getByRole('button', { name: 'Larger' }).click();
  assert.deepEqual(
    await p.locator('iframe').evaluateAll((l) => l.map((f) => [f.getAttribute('sandbox'), f.hasAttribute('allow')])),
    [
      ['allow-scripts', false],
      ['allow-scripts', false],
    ],
  );
});

test('a card out of sight goes on drawing for one in sight, through others too, and rests when nothing in sight needs it', async (t) => {
  // It counts what it draws, and passes on what comes in.
  const TURNS = `<canvas id="d" width="8" height="8"></canvas><script>const x = d.getContext('2d'); let n = 0, came = null;
hetu.on('video', (v) => { came = v; x.drawImage(v, 0, 0); });
(function go() { n++; if (!came) { x.fillStyle = 'rgb(' + (n * 8) % 256 + ',0,0)'; x.fillRect(0, 0, 8, 8); } d.dataset.n = n; hetu.send('video', d); requestAnimationFrame(go); })();</script>`,
    V = [socket('video', 'video')],
    far = { w: 288, h: 240, kind: 'made' };
  const { p, frame, errors } = await visit(
    t,
    [
      { ...far, id: 'c1', x: -9000, code: TURNS, out: V },
      { ...far, id: 'c2', x: -8000, code: TURNS, in: V, out: V },
      { ...far, id: 'c3', x: -7000, code: TURNS, out: V },
      { ...far, id: 'c4', x: 0, code: LISTENS, in: V },
    ],
    [
      ['c1', 'video', 'c2', 'video', 'video'],
      ['c2', 'video', 'c4', 'video', 'video'],
    ],
    { viewport: { width: 390, height: 780 } },
  );
  const count = (name) => frame(name).locator('#d').getAttribute('data-n').then(Number),
    colour = () => frame('c4').locator('#c').getAttribute('data-colour');
  const box = await p.getByRole('region', { name: 'c4' }).boundingBox();
  assert.ok(box.x >= 0 && box.width > 200, 'it starts at c4');
  await frame('c4').locator('#c[data-colour]').waitFor();
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    seen.add(await colour());
    await p.waitForTimeout(60);
  }
  assert.ok(seen.size > 3, [...seen].join(' '));
  const idle = await count('c3');
  await p.waitForTimeout(600);
  assert.ok((await count('c3')) - idle <= 1, 'nothing in sight needs c3');
  assert.deepEqual(errors, []);
});

test('a phone starts at the last card, and two fingers make the board larger', async (t) => {
  const { p, errors } = await visit(
    t,
    [
      { id: 'c1', kind: 'note', text: 'a', out: [socket('text', 'text')] },
      ...[2, 3, 4, 5].map((i) => ({ id: `c${i}`, kind: 'note', text: '' })),
      { id: 'c6', kind: 'note', text: 'last', in: [socket('text', 'text')] },
    ],
    [['c1', 'text', 'c6', 'text', 'text']],
    { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true },
  );
  const box = await p.getByRole('region', { name: 'c6' }).boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.width > 200, JSON.stringify(box));
  const touch = await p.context().newCDPSession(p),
    send = (type, ...points) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const k = () => p.evaluate(() => new DOMMatrix(document.getElementById('world').style.transform).a),
    was = await k();
  await send('touchStart', [150, 660], [250, 660]);
  for (const d of [20, 40, 60]) await send('touchMove', [150 - d, 660], [250 + d, 660]);
  await send('touchEnd');
  assert.ok((await k()) > was * 1.5, `${was} ${await k()}`);
  assert.deepEqual(errors, []);
});

test('the window for a board: ticks, a name that makes the address, and the press sends just what was shown', async (t) => {
  const { page, errors } = await openDesk(t, [['main', 'My secret board', { panes: [] }]]);
  await page.locator('.tab[data-board="main"]').first().waitFor();
  const asked = [];
  let sent = null;
  await page.route('**/desk/api/site/board', async (route) => {
    const b = route.request().postDataJSON();
    asked.push(b);
    const on = new Set(b.cards || ['a']),
      cards = [
        { id: 'a', name: 'Camera', kind: 'Custom card', near: true, on: on.has('a') },
        { id: 'n', name: 'Words', kind: 'Note', near: true, on: on.has('n') },
        { id: 'w', name: 'Webcam', kind: 'Webcam', near: true, why: 'This kind of card can’t go on a website yet.' },
      ];
    if (on.has('n')) cards[1].words = 'NEO LAB';
    if (on.has('a'))
      Object.assign(cards[0], {
        by: 'you',
        saved: { x: 1 },
        after: on.has('n') ? [] : ['Words'],
        keeps: b.saved?.a ?? on.has('n'),
      });
    const chosen = {
      board: 'main',
      cards: [...on],
      title: b.title || '',
      by: b.by || '',
      spread: b.spread ?? true,
      saved: { a: cards[0].keeps },
    };
    await route.fulfill({
      json: {
        host: 'hetu.example.com',
        name: b.name || '',
        sites: [],
        live: null,
        board: true,
        stays: [],
        ...chosen,
        cards,
        chosen,
        ...(b.title ? { hash: `h${asked.length}` } : { hold: 'Give the page a name.' }),
      },
    });
  });
  await page.route('**/desk/api/site/online', async (route) => {
    sent = route.request().postDataJSON();
    const live = { name: sent.name, title: sent.title, card: 'board:main', at: Date.now(), hash: sent.hash };
    await route.fulfill({ json: { live, sites: [live] } });
  });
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
      board: 'main',
      name: 'My secret board',
    });
  });
  const go = page.getByRole('button', { name: 'Put online', exact: true }),
    ready = () => page.waitForFunction(() => !document.querySelector('.site-look .save').disabled),
    tick = (name) => page.getByRole('checkbox', { name, exact: true });
  assert.equal(await page.locator('#site-called').inputValue(), '', 'the board’s own name isn’t offered');
  assert.equal(await go.isDisabled(), true);
  await page.locator('#site-called').fill('Neotype Lab!');
  assert.equal(await page.locator('#site-name').inputValue(), 'neotype-lab');
  await ready();
  await page.locator('.site-row', { hasText: 'Camera' }).locator('summary').first().click();
  assert.equal(await page.getByLabel('Take along what it saved').isChecked(), false);
  await tick('Words').check();
  await page.getByText('NEO LAB').first().waitFor();
  assert.equal(
    await tick('Words').evaluate((n) => n === document.activeElement),
    true,
    'the keyboard stays where it was',
  );
  await ready();
  assert.equal(
    await page.getByLabel('Take along what it saved').isChecked(),
    true,
    'nothing that stays leads to it now',
  );
  await page.locator('#site-by').fill('fran');
  await page.locator('#site-name').fill('lab');
  await page.locator('#site-called').fill('Neotype');
  assert.equal(await page.locator('#site-name').inputValue(), 'lab', 'an address that was typed stays');
  await ready();
  await go.click();
  await page.locator('.toast').filter({ hasText: 'lab.hetu.example.com is online' }).waitFor();
  assert.deepEqual(sent, {
    board: 'main',
    cards: ['a', 'n'],
    title: 'Neotype',
    by: 'fran',
    spread: true,
    saved: { a: true },
    name: 'lab',
    hash: `h${asked.length}`,
  });
  assert.deepEqual(errors, []);
});
