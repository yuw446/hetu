// The same presses on a Website card and on the page made from its board, by mouse and by finger: each has to do the same on both (desk/cards/site-press.js,
// desk/custom/visit.js, src/site/page.js). A card in the middle of the chain has arrows of its own over the page, as a card with channels does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPage } from '../src/cards/site.js';
import { eventsOf, wiresOf } from '../src/cards/site-events.js';
import { chainInto } from '../desk/cards/shaping.js';
import { openDesk, playwright } from './open.js';

const V = { name: 'video', type: 'video', label: 'Picture' },
  C = { name: 'colors', type: 'text', label: 'Colors' },
  NEXT = { name: 'next', type: 'trigger', label: 'Next' },
  CLICK = { name: 'click', type: 'trigger', label: 'Click' };
const LETTERS = `<canvas id="view" width="320" height="180"></canvas><script>const view = document.getElementById('view'), pen = view.getContext('2d'); let color = 'red';
  hetu.on('colors', (t) => { color = t || 'red'; });
  const tick = () => { pen.fillStyle = color; pen.fillRect(0, 0, 320, 180); hetu.send('video', view); requestAnimationFrame(tick); }; tick();</script>`;
const PALETTE = `<p>Palette</p><script>const all = ['red', 'lime', 'blue']; let n = 0; hetu.on('next', () => { n = (n + 1) % all.length; hetu.send('colors', all[n]); }); hetu.send('colors', all[n]);</script>`;
/** Four things to press over the picture, which draws how often each was: up keeps its press, the left one lets it go on too, the right one is a link, and down is off. A place in the middle has nothing. */
const ARROWS = `<main class="card-root"><div class="card-look full"><canvas id="view" hidden></canvas>
    <div id="hands"><button type="button" id="up"></button><button type="button" id="down" disabled></button><button type="button" id="left"></button><a id="right" href="https://example.org/there"></a><button type="button" id="away"></button></div></div>
  <div class="card-bar"><button type="button" id="own">Settings</button></div></main>
<style>:host { z-index: 1; } #hands { position: absolute; inset: 0; visibility: visible; pointer-events: none; }
  #hands > * { position: absolute; padding: 0; border: 0; min-height: 0; opacity: 0; pointer-events: auto; transition: all 0.3s; } #up, #down { left: 30%; right: 30%; height: 30%; } #up { top: 0; } #down { bottom: 0; } #left, #right { top: 0; bottom: 0; width: 18%; } #left { left: 0; } #right { right: 0; } #hands > #right { top: 20%; } #away { right: 0; top: 0; width: 18%; height: 20%; }</style>
<script>const $ = (id) => document.getElementById(id), view = $('view'), n = { up: 0, left: 0, click: 0 };
  $('up').addEventListener('click', (e) => { e.stopPropagation(); n.up++; }); $('left').addEventListener('click', () => { n.left++; }); $('right').addEventListener('click', (e) => e.stopPropagation()); $('away').addEventListener('click', (e) => { e.stopPropagation(); location.href = 'https://example.org/away'; });
  if (typeof SIDES === 'undefined') document.querySelector('.card-look').style.position = 'relative'; // on the page it's laid over all of it
  hetu.on('click', () => { n.click++; });
  hetu.on('video', (v) => { view.width = v.width; view.height = v.height; const pen = view.getContext('2d'); pen.drawImage(v, 0, 0); pen.fillStyle = 'rgb(' + [n.up * 20, n.left * 20, n.click * 20] + ')'; pen.fillRect(0, 0, 40, 40); hetu.send('video', view); });</script>`;
const LAST = `<main class="card-root"><div class="card-look full"><canvas id="view" style="width:100%;height:100%;object-fit:contain"></canvas></div><div class="card-bar"><button type="button">More</button></div></main><script>const view = document.getElementById('view');
  hetu.on('video', (v) => { view.width = v.width; view.height = v.height; view.getContext('2d').drawImage(v, 0, 0); hetu.send('video', view); });</script>`;

const until = async (what, get, ok) => {
  let last;
  for (let i = 0; i < 80; i++) {
    last = await get();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${what}: ${JSON.stringify(last)}`);
};
/** What a picture says: the color, and how often each was pressed. In the page. */
const read = (c) => {
  if (!c?.width) return '';
  const at = (x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
  const color = { '1,0,0': 'red', '0,1,0': 'lime', '0,0,1': 'blue' }[at(160, 90).map((x) => (x > 128 ? 1 : 0))],
    [up, left, click] = at(5, 5).map((x) => Math.round(x / 20));
  return `${color} up ${up} left ${left} click ${click}`;
};
/** Where to press on the picture, across and down it, and what it then says. */
const PRESSES = [
  ['the middle', 0.5, 0.5, 'lime up 0 left 0 click 1'],
  ['up', 0.5, 0.1, 'lime up 1 left 0 click 1'],
  ['the link', 0.88, 0.5, 'lime up 1 left 0 click 1'],
  ['one that lets it go on', 0.12, 0.5, 'blue up 1 left 1 click 2'],
  ['one that’s off', 0.5, 0.9, 'blue up 1 left 1 click 2'],
  ['beside them', 0.25, 0.1, 'red up 1 left 1 click 3'],
];

/** press: 'mouse' or 'finger'. */
const by = {
  mouse: (page, x, y) => page.mouse.click(x, y),
  finger: async (page, x, y) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  },
};
/** Presses each place and compares. box(): the picture's element. says(): what it says now. */
async function pressAll(page, how, box, says, after = async () => {}) {
  await until('it plays', says, (s) => s === 'red up 0 left 0 click 0');
  for (const [what, at, down, wants] of PRESSES) {
    const r = await box(),
      k = Math.min(r.width / 320, r.height / 180);
    await by[how](page, r.x + r.width / 2 + (at - 0.5) * 320 * k, r.y + r.height / 2 + (down - 0.5) * 180 * k);
    await after(what);
    await page.waitForTimeout(700); // a click on the page fades for 600 ms, and what shouldn't happen has time to
    assert.equal(await says(), wants, `${how}, ${what}`);
  }
}

/** A board with the chain, open. */
async function board(t, arrange = () => ({})) {
  const desk = await openDesk(
    t,
    [['b', 'B', { panes: [{ id: 'web', app: 'site', x: 0, y: 420, w: 480, h: 420 }], cables: [] }]],
    { ai: true, env: () => ({ SITES_HOST: 'hetu.example.com' }) },
  );
  const make = (name, code, inlets, outlets, cords) =>
    desk.agent('artifact_make', { about: name, board: 'b', name, code, inlets, outlets, cords });
  const letters = await make('Letters', LETTERS, [C], [V]),
    arrows = await make(
      'Arrows',
      ARROWS,
      [V, CLICK],
      [V],
      [
        { from: letters.card, out: 'video', to: 'this', in: 'video' },
        { from: 'web', out: 'click', to: 'this', in: 'click' },
      ],
    );
  await make(
    'Last',
    LAST,
    [V],
    [V],
    [
      { from: arrows.card, out: 'video', to: 'this', in: 'video' },
      { from: 'this', out: 'video', to: 'web', in: 'video' },
    ],
  );
  const palette = await make(
    'Palette',
    PALETTE,
    [NEXT],
    [C],
    [
      { from: 'this', out: 'colors', to: letters.card, in: 'colors' },
      { from: 'web', out: 'click', to: 'this', in: 'next' },
    ],
  );
  assert.ok(palette.card, JSON.stringify([letters, arrows, palette]));
  await arrange(desk, arrows.card);
  await desk.page.reload();
  await desk.page.locator('.tab[data-board="b"]').first().click();
  return { ...desk, arrows };
}
/** On the board. */
async function onCard(t, how, arrange) {
  const { page, errors, saved } = await board(t, arrange),
    canvas = page.locator(CANVAS);
  await pressAll(
    page,
    how,
    () => canvas.boundingBox(),
    () => canvas.evaluate(read),
    async (what) => {
      if (what === 'the link') await page.getByText('On the website this opens example.org.').waitFor();
    },
  );
  assert.deepEqual(errors, []);
  return (await saved('b')).layout;
}

for (const how of ['mouse', 'finger'])
  test(`the same presses do the same on the card and on its page, by ${how}`, async (t) => {
    const layout = await onCard(t, how),
      ids = chainInto(layout, 'web'),
      { sides, cords } = eventsOf(layout, 'web', ids),
      code = { Letters: LETTERS, Arrows: ARROWS, Last: LAST, Palette: PALETTE },
      card = (id) => {
        const p = layout.panes.find((x) => x.id === id);
        return { name: p.title, code: code[p.title], saved: null, texts: {}, takes: 'video', gives: 'video' };
      };
    const b = await (await playwright()).chromium.launch();
    t.after(() => b.close());
    const page = await b.newPage({ viewport: { width: 500, height: 400 }, hasTouch: how === 'finger' }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let opened = 0;
    page.context().on('page', () => opened++);
    await page.context().route('https://example.org/**', (r) => r.fulfill({ body: 'There' }));
    const html = buildPage(ids.map(card), [], sides.map((id) => ({ ...card(id), to: 0 })), 'T', wiresOf(cords, ids, sides)); // prettier-ignore
    await page.setContent(html);
    await pressAll(
      page,
      how,
      () => page.locator('#stage').boundingBox(),
      () => page.evaluate(`(${read})(document.querySelectorAll('#stage > div')[2].shadowRoot.getElementById('view'))`),
    );
    assert.equal(opened, 1, 'the link opens there, in a new tab');
    assert.deepEqual(errors, []);
  });

test('the arrows work the same while their card is collapsed or in a closed stack', async (t) => {
  await Promise.all(
    ['bar', 'stack'].map((where) =>
      onCard(t, 'mouse', async ({ page, base, saved }, id) => {
        const b = await saved('b'),
          p = b.layout.panes.find((x) => x.id === id);
        if (where === 'bar') p.collapsed = true;
        else {
          p.folder = 'pile';
          b.layout.panes.push({
            id: 'pile',
            app: 'folder',
            title: 'Pile',
            view: 'none',
            x: 480,
            y: 480,
            w: 320,
            h: 240,
          });
        }
        const r = await page.request.put(`${base}/desk/api/boards/b`, {
          data: { ...b, rev: b.rev },
          headers: { origin: base },
        });
        assert.ok(r.ok(), await r.text());
      }),
    ),
  );
});

/** The page inside the card, once it runs. box and says are as for pressAll. */
async function inCard(page) {
  await page.locator('.site-ways').getByRole('button', { name: 'Page', exact: true }).click();
  const at = page.locator('.site-real iframe');
  const again = page.locator('.site-real').getByRole('button', { name: 'Try again' });
  const inside = async () => ((await at.count()) ? (await at.elementHandle()).contentFrame() : null);
  await until(
    'the page plays in the card',
    async () => {
      if (await again.count()) await again.click(); // a card goes online only once it has run, and the desk says so a moment after
      return (await inside())?.evaluate(() => document.body.classList.contains('plays')).catch(() => false);
    },
    (x) => x === true,
  );
  return {
    at,
    inside,
    says: async () =>
      (await inside())
        ?.evaluate(`(${read})(document.querySelectorAll('#stage > div')[2].shadowRoot.getElementById('view'))`)
        .catch(() => ''),
  };
}
const CANVAS = '.site-card .video-screen canvas';

for (const how of ['mouse', 'finger'])
  test(`the real page in the card does the same by ${how}, and the board gets none of it`, async (t) => {
    const { page, errors } = await board(t),
      canvas = page.locator(CANVAS);
    await until('the board plays', () => canvas.evaluate(read), (s) => s === 'red up 0 left 0 click 0'); // prettier-ignore
    const { at, says } = await inCard(page);
    assert.equal(await canvas.isVisible(), false, 'one of the two at a time');
    const size = await at.evaluate((f) => [f.clientWidth, f.clientHeight]);
    assert.deepEqual(size, [1280, 800], 'at the size of a computer');
    const link = PRESSES.findIndex(([what]) => what === 'the link'),
      all = PRESSES.splice(link, 1); // it leaves the page: the next test
    try {
      await pressAll(page, how, () => at.boundingBox(), says);
    } finally {
      PRESSES.splice(link, 0, ...all);
    }
    await page.getByRole('button', { name: 'Board', exact: true }).click();
    assert.equal(await at.count(), 0, 'the page is gone, so nothing of it runs on');
    await until('the board’s own picture', () => canvas.evaluate(read), (s) => s === 'red up 0 left 0 click 0'); // prettier-ignore
    await canvas.click();
    await until('and its cords', () => canvas.evaluate(read), (s) => s === 'lime up 0 left 0 click 1'); // prettier-ignore
    assert.deepEqual(errors, []);
  });

test('the real page follows a link nowhere, says when the board changed, turns with the shape and rests unseen', async (t) => {
  const { page, agent, arrows } = await board(t),
    card = page.locator('.pane[data-id="web"]');
  await page.locator(CANVAS).waitFor();
  const { at, inside, says } = await inCard(page);
  await until('it plays', says, (s) => s === 'red up 0 left 0 click 0');
  const first = await inside();
  const r = await at.boundingBox();
  await page.mouse.click(r.x + r.width * 0.88, r.y + r.height * 0.5);
  await first.getByText('This link goes to another site').waitFor();
  await page.waitForTimeout(700); // a press right after the question comes in doesn't count
  await first.getByRole('link', { name: 'Open' }).click();
  await first.getByText('The preview opens no links.').waitFor();
  await first.getByRole('button', { name: 'Close' }).click();
  assert.equal(page.context().pages().length, 1, 'no tab');
  assert.ok(first === (await inside()), 'the page goes on');
  await page.mouse.click(r.x + r.width * 0.88, r.y + r.height * 0.1);
  await page.getByText('On the website that link opens its page').waitFor();
  await until('it starts over', says, (s) => s === 'red up 0 left 0 click 0');
  assert.ok(first !== (await inside()), 'a new frame');

  await card.getByRole('button', { name: 'Upright' }).click();
  assert.deepEqual(await at.evaluate((f) => [f.clientWidth, f.clientHeight]), [390, 844]);

  const made = await agent('artifact_update', { artifact: arrows.artifact, code: ARROWS.replace('n.up * 20', 'n.up * 20 + 60'), from_version: 1 }); // prettier-ignore
  assert.equal(made.version, 2, JSON.stringify(made));
  await card.getByText('Out of date').waitFor({ timeout: 25_000 });
  assert.equal(await says(), 'red up 0 left 0 click 0', 'what plays isn’t taken away');
  await card.getByRole('button', { name: 'Load the page again' }).click();
  await until('the new one', says, (s) => s === 'red up 3 left 0 click 0');
  assert.equal(await card.getByText('Out of date').count(), 0);

  await card.locator('.pane-bar').click({ button: 'right', position: { x: 60, y: 10 } });
  await page.locator('.ctx-item', { hasText: 'View' }).click();
  await page.locator('.ctx-item', { hasText: 'Collapse' }).first().click();
  await until('collapsed, it stops', () => at.count(), (n) => n === 0); // prettier-ignore
});

test('a page that leaves by itself is loaded three times at most, and a person’s presses that lead away as often as they like', async (t) => {
  const { page, agent, arrows } = await board(t);
  await page.locator(CANVAS).waitFor();
  const { at, says } = await inCard(page),
    starts = async () => until('it plays', says, (s) => s === 'red up 0 left 0 click 0');
  let asked = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/desk/api/site/preview') && !r.postDataJSON().check) asked++;
  });
  for (let i = 1; i <= 4; i++) {
    await starts();
    const r = await at.boundingBox();
    await page.mouse.click(r.x + r.width * 0.88, r.y + r.height * 0.1);
    await until(`press ${i}`, async () => asked, (n) => n === i); // prettier-ignore
  }
  await starts();

  const room = page.locator('.site-real'),
    code = ARROWS.replace('</script>', `if (typeof SIDES !== 'undefined') setTimeout(() => $('away').click(), 60);</script>`), // prettier-ignore
    made = await agent('artifact_update', { artifact: arrows.artifact, code, from_version: 1 });
  assert.equal(made.version, 2, JSON.stringify(made));
  await page.locator('.pane[data-id="web"]').getByText('Out of date').waitFor({ timeout: 25_000 });
  await page.waitForTimeout(3000); // the new code runs on the board, and Hetu hears of it
  const stops = async (press) => {
    asked = 0;
    await press.click();
    await room.getByText('This page kept leaving by itself, so it was closed.').waitFor({ timeout: 20_000 });
    assert.equal(asked, 3);
    await page.waitForTimeout(2500);
    assert.equal(asked, 3, 'and it stays closed');
    assert.equal(await at.count(), 0);
  };
  await stops(page.getByRole('button', { name: 'Load the page again' }));
  await stops(room.getByRole('button', { name: 'Try again' }));
});
