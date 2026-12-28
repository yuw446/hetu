// A Website card on the desk (desk/cards/website.js), and the page made from it (src/site/page.js): a press goes along the cords that are plugged in, and nowhere else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDesk, playwright } from './open.js';

const src = (f) => fs.readFileSync(new URL(`../src/site/${f}`, import.meta.url), 'utf8');
const V = { name: 'video', type: 'video', label: 'Picture' },
  C = { name: 'colors', type: 'text', label: 'Colors' },
  NEXT = { name: 'next', type: 'trigger', label: 'Next' },
  HAND = { name: 'hand', type: 'touch', label: 'Hand' };
/** Draws the color it's given, and a black block where the pointer is. */
const LETTERS = `const view = document.getElementById('view'), pen = view.getContext('2d'); let color = 'red', hand = null;
  hetu.on('colors', (t) => { color = t || 'red'; });
  hetu.on('hand', (e) => { hand = e.kind === 'up' ? null : e; });
  const tick = () => { pen.fillStyle = color; pen.fillRect(0, 0, 320, 180); if (hand) { pen.fillStyle = 'black'; pen.fillRect(hand.at * 320 - 20, hand.press * 180 - 20, 40, 40); } hetu.send('video', view); requestAnimationFrame(tick); };
  tick();`;
const PALETTE = `const all = ['red', 'lime', 'blue']; let n = 0; hetu.on('next', () => { n = (n + 1) % all.length; hetu.send('colors', all[n]); }); hetu.send('colors', all[n]);`;
const VIEW = '<canvas id="view" width="320" height="180" style="width:100%;height:100%"></canvas>';

const until = async (what, get, ok) => {
  let last;
  for (let i = 0; i < 80; i++) {
    last = await get();
    if (ok(last)) return last;
    await new Promise((r) => {
      setTimeout(r, 100);
    });
  }
  throw new Error(`${what}: ${JSON.stringify(last)}`);
};

test('on the board a press on the page goes to the card it’s plugged into, and the picture comes back changed', async (t) => {
  const { page, errors, agent, saved } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', x: 0, y: 420, w: 480, h: 360 }], cables: [] }]],
    { ai: true, env: () => ({ SITES_HOST: 'hetu.example.com' }) },
  );
  const letters = await agent('artifact_make', {
      about: 'Letters',
      board: 'b',
      name: 'Letters',
      code: `${VIEW}<script>${LETTERS}</script>`,
      inlets: [C, HAND],
      outlets: [V],
      cords: [{ from: 'this', out: 'video', to: 'web', in: 'video' }],
    }),
    pal = await agent('artifact_make', {
      about: 'Palette',
      board: 'b',
      name: 'Palette',
      code: `<p>Palette</p><script>${PALETTE}</script>`,
      inlets: [NEXT],
      outlets: [C],
      cords: [
        { from: 'this', out: 'colors', to: letters.card, in: 'colors' },
        { from: 'web', out: 'click', to: 'this', in: 'next' },
      ],
    });
  assert.ok(letters.card && pal.card, JSON.stringify([letters, pal]));
  assert.equal((await saved('b')).layout.cables.length, 3, 'the cord that closes the circle is there');
  await page.reload();
  await page.locator('.tab[data-board="b"]').first().click();
  const canvas = page.locator('.site-card canvas');
  const color = () =>
    canvas.evaluate((c) =>
      [...c.getContext('2d').getImageData(4, 4, 1, 1).data]
        .slice(0, 3)
        .map((x) => (x > 128 ? 1 : 0))
        .join(''),
    );
  await until('red', color, (c) => c === '100');
  await canvas.click();
  await until('one press, one step', color, (c) => c === '010');
  await page.waitForTimeout(500);
  assert.equal(await color(), '010', 'the new picture sets nothing off');
  await canvas.press('Enter');
  await until('the keyboard does it too', color, (c) => c === '001');
  await canvas.evaluate((c) => c.click());
  await page.waitForTimeout(400);
  assert.equal(await color(), '001', 'a press made by code does nothing');
  await page.getByText('Not online').waitFor();
  assert.deepEqual(errors, []);
});

test('“Put on a website…” puts the card beside the picture, with the cords the page has had, and one undo takes it back', async (t) => {
  const { page, errors, agent, saved } = await openDesk(t, [['b', 'B', { panes: [], cables: [] }]], {
    ai: true,
    env: () => ({ SITES_HOST: 'hetu.example.com' }),
  });
  const letters = await agent('artifact_make', {
      about: 'Letters',
      board: 'b',
      name: 'Letters',
      code: `${VIEW}<script>${LETTERS}</script>`,
      inlets: [C, HAND],
      outlets: [V],
    }),
    pal = await agent('artifact_make', {
      about: 'Palette',
      board: 'b',
      name: 'Palette',
      code: `<p>Palette</p><script>${PALETTE}</script>`,
      inlets: [NEXT],
      outlets: [C],
      cords: [{ from: 'this', out: 'colors', to: letters.card, in: 'colors' }],
    });
  await page.reload();
  await page.locator('.tab[data-board="b"]').first().click();
  const ask = async () => {
    await page
      .locator(`.pane[data-id="${letters.card}"] .pane-bar`)
      .click({ button: 'right', position: { x: 60, y: 10 } });
    await page.getByRole('menuitem', { name: 'Put on a website…' }).click();
    await page.locator('dialog[open]').waitFor();
  };
  await ask();
  await page.keyboard.press('Escape');
  await page.locator('.site-card canvas').waitFor();
  const cords = async () =>
    (await saved('b')).layout.cables.map(
      (c) => `${c.out} ${c.to === letters.card ? 'letters' : c.to === pal.card ? 'palette' : 'website'}`,
    );
  await until('its cords', cords, (c) => c.length === 4);
  assert.deepEqual(await cords(), ['colors letters', 'video website', 'click palette', 'mouse letters']);
  await ask();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.site-card').count(), 1, 'asked again, it opens the same one');
  await page.keyboard.press('Control+z');
  await until('one undo', cords, (c) => c.length === 1);
  await until(
    'and the card',
    async () => (await saved('b')).layout.panes.length,
    (n) => n === 2,
  );
  assert.deepEqual(errors, []);
});

const card = (run, more) =>
  `{ saved: null, texts: {}, takes: '', gives: '', css: '', html: ${JSON.stringify(VIEW)}, ${more} run(hetu, document, requestAnimationFrame) {${run}\n} }`;
async function online(t, wires, options, side = PALETTE) {
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 400, height: 300 }, ...options }),
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const html = src('page.html')
    .replace(/<meta http-equiv[^>]*>/, '')
    .replace('FOOT', '')
    .replace('WORDS', 'words');
  await p.setContent(
    `${html}<script>const STEP = 1, CHAIN = [${card(LETTERS, '').replace("gives: ''", "gives: 'video'")}], SIDES = [${card(side, 'to: 0,')}], WIRES = ${JSON.stringify(wires)};\n${src('page.js')}</script>`,
  );
  await p.locator('body.plays').waitFor();
  const at = (x, y) =>
    p.evaluate(
      ([l, m]) =>
        [
          ...document
            .querySelector('#stage > div')
            .shadowRoot.getElementById('view')
            .getContext('2d')
            .getImageData(l, m, 1, 1).data,
        ]
          .slice(0, 3)
          .map((v) => (v > 128 ? 1 : 0))
          .join(''),
      [x, y],
    );
  return { p, at, errors };
}
const COLORS = ['s0', 'colors', 'c0', 'colors', 'text'];

test('online the same cords do the same, and a click with no cord does nothing', async (t) => {
  const { p, at, errors } = await online(t, [
    ['', 'click', 's0', 'next', 'trigger'],
    ['', 'mouse', 'c0', 'hand', 'touch'],
    COLORS,
  ]);
  await until(
    'red',
    () => at(2, 2),
    (c) => c === '100',
  );
  await p.mouse.click(200, 150);
  await until(
    'lime',
    () => at(2, 2),
    (c) => c === '010',
  );
  await p.mouse.move(100, 75, { steps: 3 });
  await until(
    'the pointer is a quarter across and down',
    () => at(80, 45),
    (c) => c === '000',
  );
  await p.getByRole('button', { name: 'Change colors' }).click();
  await until(
    'blue',
    () => at(2, 2),
    (c) => c === '001',
  );
  assert.deepEqual(errors, []);

  const bare = await online(t, [COLORS]);
  await bare.p.mouse.click(200, 150);
  await bare.p.waitForTimeout(400);
  assert.equal(await bare.at(2, 2), '100');
  assert.equal(await bare.p.locator('#next').isHidden(), true);
});

test('online, two cards that set each other off stop after one round', async (t) => {
  const { p, at, errors } = await online(t, [
    ['', 'click', 's0', 'next', 'trigger'],
    ['s0', 'colors', 's0', 'next', 'trigger'],
    COLORS,
  ]);
  await until(
    'it plays on',
    () => at(2, 2),
    (c) => c !== '000',
  );
  await p.mouse.click(200, 150);
  await p.waitForTimeout(300);
  assert.deepEqual(errors, []);
});

test('online, a music card’s button starts and stops it, and a click on the picture reaches it only by a cord', async (t) => {
  const MUSIC = `let on = false; hetu.on('play', () => { on = !on; hetu.send('music', JSON.stringify({ kind: 'music', on })); });
      hetu.on('change', () => hetu.send('colors', 'lime'));`,
    cords = [['s0', 'music', 'c0', 'music', 'text'], COLORS];
  const { p, at, errors } = await online(t, cords, {}, MUSIC),
    sound = p.locator('#sound'),
    red = [() => at(2, 2), (c) => c === '100'];
  await until('red', ...red);
  assert.equal(await sound.getAttribute('aria-pressed'), 'false', 'silent until it’s pressed');
  await sound.click();
  assert.equal(await sound.getAttribute('aria-pressed'), 'true');
  await sound.click();
  assert.equal(await sound.getAttribute('aria-pressed'), 'false');
  await p.mouse.click(200, 150);
  await p.waitForTimeout(400);
  assert.equal(await at(2, 2), '100', 'no cord, no change');
  assert.deepEqual(errors, []);

  const wired = await online(t, [['', 'click', 's0', 'change', 'trigger'], ...cords], {}, MUSIC);
  await until('red', () => wired.at(2, 2), red[1]);
  await wired.p.mouse.click(200, 150);
  await until(
    'the click reached it',
    () => wired.at(2, 2),
    (c) => c === '010',
  );
  assert.deepEqual(wired.errors, []);
});

test('how often the page was opened: in the bar, over it once pressed, and by Stats to other cards', async (t) => {
  const { page, agent, errors } = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', x: 0, y: 420, w: 480, h: 420 }], cables: [] }]],
    { ai: true, env: () => ({ SITES_HOST: 'hetu.example.com' }) },
  );
  const day = (i) => new Date(Date.UTC(2026, 10, 29 + i)).toISOString().slice(0, 10),
    seen = {
      since: day(0),
      today: 18,
      hour: 3,
      total: 1412,
      signed: 24,
      other: 160,
      days: Array.from({ length: 30 }, (_, i) => ({ day: day(i), visits: i === 29 ? 18 : i })),
    };
  let stats = '{"kind":"website stats","total":1409}';
  await page.route('**/desk/api/site/names', (r) =>
    r.fulfill({ json: { host: 'hetu.example.com', sites: [{ name: 'tube', card: 'web', seen, stats }] } }),
  );
  await agent('artifact_make', {
    about: 'Reader',
    board: 'b',
    name: 'Reader',
    code: `<p id="p">nothing</p><script>hetu.on('text', (x) => { document.getElementById('p').textContent = x || 'empty'; });</script>`,
    inlets: [{ name: 'text', type: 'text', label: 'Text' }],
    cords: [{ from: 'web', out: 'stats', to: 'this', in: 'text' }],
  });
  await page.reload();
  await page.locator('.tab[data-board="b"]').first().click();
  const chip = page.locator('.site-seen'),
    strip = page.locator('.site-visits');
  await until(
    'today',
    () => chip.textContent(),
    (x) => x === '18 today',
  );
  assert.equal(await strip.isVisible(), false);
  await chip.click();
  await strip.waitFor();
  assert.equal(await chip.getAttribute('aria-expanded'), 'true');
  // The messages open in the same place, so one shuts the other.
  await page.locator('.site-post').click();
  await page.locator('.site-letters').waitFor();
  await strip.waitFor({ state: 'hidden' }); // once it has faded
  await chip.click();
  await strip.waitFor();
  await page.locator('.site-letters').waitFor({ state: 'hidden' });
  const said = await strip.innerText();
  for (const x of [
    '18',
    'visits today',
    '3 this hour',
    '30 days',
    '1,412 since Nov 29',
    '24 signed in to Hetu, 160 by bots',
  ])
    assert.ok(said.includes(x), `${x}: ${said}`);
  const reads = async () => {
    for (const f of page.frames()) {
      const p = await f.$('#p').catch(() => null);
      if (p) return p.textContent();
    }
    return '';
  };
  await until('the card it’s plugged into', reads, (x) => x === stats);
  stats = '{"kind":"website stats","total":1500}';
  await page.evaluate(() => dispatchEvent(new Event('hetu:sites')));
  await until('and again when it changes', reads, (x) => x === stats);
  assert.deepEqual(errors, []);
});

test('online, a music card with several channels gets a list of them while it plays', async (t) => {
  const MUSIC = `let on = false, channel = 'tape'; const tell = () => hetu.send('music', JSON.stringify({ kind: 'music', on, channel, channels: ['tape', 'drift'] }));
      hetu.on('play', () => { on = !on; tell(); }); hetu.on('channel', (v) => { channel = v; tell(); if (v === 'drift') hetu.send('colors', 'lime'); });`;
  const { p, at, errors } = await online(t, [['s0', 'music', 'c0', 'music', 'text'], COLORS], {}, MUSIC),
    list = p.getByLabel('Music channel'),
    place = async () => (await p.locator('#sound').boundingBox()).x;
  await until(
    'red',
    () => at(2, 2),
    (c) => c === '100',
  );
  assert.equal(await list.isHidden(), true, 'nothing to choose until it plays');
  const before = await place();
  await p.locator('#sound').click();
  assert.deepEqual(await list.locator('option').allTextContents(), ['tape', 'drift']);
  assert.equal(await list.inputValue(), 'tape');
  assert.equal(await place(), before, 'the music button stays where it was');
  await list.selectOption('drift');
  await until(
    'the card got the choice',
    () => at(2, 2),
    (c) => c === '010',
  );
  assert.equal(await list.inputValue(), 'drift');
  await p.locator('#sound').click();
  assert.equal(await list.isHidden(), true);
  assert.deepEqual(errors, []);
});

/** A finger that goes down at the first place, along the others and up. */
async function finger(p, ...way) {
  const cdp = await p.context().newCDPSession(p);
  for (const [i, [x, y]] of way.entries()) {
    await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }] });
    await p.waitForTimeout(60);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(100);
}
const TOLD = `const v = document.getElementById('view'), c = v.getContext('2d'); let said = [];
  hetu.on('hand', (e) => { said.push([e.kind, Math.round(e.at * 100), Math.round(e.press * 100)]); window.said = said; });
  const tick = () => { c.fillStyle = 'red'; c.fillRect(0, 0, 320, 180); hetu.send('video', v); requestAnimationFrame(tick); }; tick();`;

test('online a finger’s place is told on the picture itself, not on the black around it', async (t) => {
  const b = await (await playwright()).chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 320, height: 380 }, hasTouch: true, isMobile: true }),
    html = src('page.html')
      .replace(/<meta http-equiv[^>]*>/, '')
      .replace('FOOT', '')
      .replace('WORDS', 'words')
      .replace('</style>', '#stage > div { position: absolute; inset: 0; }</style>');
  await p.setContent(
    `${html}<script>const STEP = 1, CHAIN = [${card(TOLD, '').replace("gives: ''", "gives: 'video'").replace('height:100%', 'height:100%;object-fit:contain')}], SIDES = [], WIRES = [["","mouse","c0","hand","touch"]];\n${src('page.js')}</script>`,
  );
  await p.locator('body.plays').waitFor();
  // The picture is 320 by 180 in the middle of 320 by 380, so it starts 100 down.
  await finger(p, [160, 50], [160, 145], [240, 235], [240, 330]);
  assert.deepEqual(await p.evaluate(() => window.said), [
    ['down', 50, 25],
    ['move', 75, 75],
    ['up', 75, 0],
  ]);
});
