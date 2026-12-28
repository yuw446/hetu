// Cards over cards on a stack's front (boards/sheets.js, custom/sheet.js), as a hand on the page finds them.
/* global got, at -- what the cards in here keep on their pages */
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

// The lower card counts what it's given. The upper one has a dot to drag, and a button in its bar.
const PICTURE = `<main class="card-root"><section class="card-look full" id="look" style="background:#246;touch-action:none"></section>
<footer class="card-bar"><button class="icon" id="less" data-icon="minus" aria-label="Smaller"></button></footer></main><script>
  window.got = { wheel: 0, down: 0, move: 0, most: 0, less: 0, cancel: 0 }; const look = document.getElementById('look'), on = new Set();
  look.addEventListener('wheel', (e) => { e.preventDefault(); got.wheel += Math.sign(e.deltaY); }, { passive: false });
  look.addEventListener('pointerdown', (e) => { on.add(e.pointerId); got.down++; got.most = Math.max(got.most, on.size); look.setPointerCapture(e.pointerId); });
  look.addEventListener('pointermove', (e) => { if (look.hasPointerCapture(e.pointerId)) got.move++; });
  for (const t of ['pointerup', 'pointercancel']) look.addEventListener(t, (e) => on.delete(e.pointerId));
  document.getElementById('less').onclick = () => got.less++;
</script>`;
const LINES = `<main class="card-root"><section class="card-look full" id="look"><i id="dot" style="position:absolute;width:40px;height:40px;border-radius:50%;background:#fa3"></i></section>
<footer class="card-bar"><button class="icon" id="hide" data-icon="aim" aria-label="Hide the dot"></button></footer></main><script>
  window.got = { on: [], down: 0, cancel: 0, hide: 0, trusted: 0, wheel: 0, extra: 0 }; window.at = [100, 60]; const look = document.getElementById('look'), dot = document.getElementById('dot'); let held = null;
  const draw = () => { dot.style.left = at[0] - 20 + 'px'; dot.style.top = at[1] - 20 + 'px'; hetu.spots?.([{ x: at[0] - 20, y: at[1] - 20, w: 40, h: 40, cursor: 'grab' }]); };
  look.addEventListener('pointerdown', (e) => { got.down++; got.trusted += e.isTrusted; if (e.target !== dot) return void got.extra++; held = e.pointerId; look.setPointerCapture(held); });
  look.addEventListener('pointermove', (e) => { if (held !== e.pointerId) return; at = [e.clientX, e.clientY]; draw(); });
  look.addEventListener('pointerup', () => { if (held !== null) hetu.save({ at }); held = null; });
  look.addEventListener('pointercancel', () => { got.cancel++; held = null; });
  look.addEventListener('wheel', () => got.wheel++);
  document.getElementById('hide').onclick = () => got.hide++;
  hetu.sheet?.((on) => got.on.push(on)); draw();
</script>`;

/** A closed stack of the two, side by side unless front says otherwise. */
async function stack(t, front, codes = {}, colorScheme = 'light') {
  const got = await openDesk(
      t,
      [['own', 'Own', { panes: [{ id: 'in', app: 'enter', x: 0, y: 1600, w: 432, h: 408 }] }]],
      { ai: true },
    ),
    { agent, page, base, saved } = got,
    ids = {};
  for (const [name, code] of Object.entries({ picture: PICTURE, lines: LINES, ...codes })) {
    const r = await agent('artifact_make', { board: 'own', name, about: name, code });
    assert.ok(r.card, JSON.stringify(r));
    ids[name] = r.card;
  }
  await page.goto(`${base}/healthz`); // so the desk doesn't save over it
  const b = await saved('own');
  b.layout.camera = { x: 100, y: 120, scale: 1 };
  for (const id of Object.values(ids)) b.layout.panes.find((q) => q.id === id).folder = 'f';
  b.layout.panes.push({ id: 'f', app: 'folder', title: 'Room', x: 0, y: 0, w: 480, h: 442, front: front(ids) });
  const r = await page.request.put(`${base}/desk/api/boards/own`, {
    headers: { origin: base },
    data: { name: b.name, version: b.version, layout: b.layout },
  });
  assert.ok(r.ok(), await r.text());
  await page.emulateMedia({ colorScheme });
  await page.goto(base);
  await tab(page, 'own').click();
  await page.waitForTimeout(1200); // the board comes up with a little growing
  const inside = async (name, ask) =>
    (await (await card(page, ids[name]).locator('iframe').first().elementHandle()).contentFrame()).evaluate(ask);
  const zoom = () => page.evaluate(() => document.querySelector('.pane[data-id="f"]').getBoundingClientRect().width);
  const lies = (way) =>
    until(
      `it lies ${way || 'by itself'}`,
      () => card(page, ids.lines).getAttribute('class'),
      (c) => (way ? c.includes(`sheet-${way}`) : !/sheet-/.test(c)),
    );
  return { ...got, ids, inside, lies, zoom };
}
const OVER = (ids) => [{ pieces: [{ card: ids.picture, sheet: ids.lines }] }];
/** Where a place in the upper card is on the page. */
const spot = async (page, id, [x, y]) => {
  const r = await card(page, id).locator('iframe').boundingBox();
  return { x: r.x + x, y: r.y + y };
};

/** The colour on the screen at a place: the first dot of a picture of it. */
async function colourAt(page, { x, y }) {
  const png = await page.screenshot({ clip: { x, y, width: 2, height: 2 } }),
    parts = [];
  for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i))
    if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + png.readUInt32BE(i)));
  return [...zlib.inflateSync(Buffer.concat(parts)).subarray(1, 4)];
}

for (const scheme of ['light', 'dark'])
  test(`the lower card shows through, and the upper one's dot over it (${scheme})`, async (t) => {
    const { page, ids, lies } = await stack(t, OVER, {}, scheme);
    await lies('on');
    await page.waitForTimeout(300);
    assert.deepEqual(await colourAt(page, await spot(page, ids.lines, [260, 200])), [0x22, 0x44, 0x66]);
    assert.deepEqual(await colourAt(page, await spot(page, ids.lines, [100, 60])), [0xff, 0xaa, 0x33]);
  });

test('a hand reaches the right card: the dot the upper one, all else and the wheel the lower one', async (t) => {
  const { page, errors, ids, inside, lies, zoom } = await stack(t, OVER);
  await lies('on');
  const wide = await zoom();
  const [low, top] = [await card(page, ids.picture).boundingBox(), await card(page, ids.lines).boundingBox()];
  assert.deepEqual(top, low, JSON.stringify([top, low]));
  await until(
    'it has heard',
    () => inside('lines', () => got.on.at(-1)),
    (x) => x === true,
  );
  assert.equal(await inside('lines', () => getComputedStyle(document.body).backgroundColor), 'rgba(0, 0, 0, 0)');

  await drag(page, await spot(page, ids.lines, [100, 60]), await spot(page, ids.lines, [220, 150]));
  const at = await until(
    'the dot moved',
    () => inside('lines', () => at),
    (a) => a[0] > 200,
  );
  assert.ok(Math.abs(at[0] - 220) < 2 && Math.abs(at[1] - 150) < 2, String(at));
  assert.deepEqual(await inside('picture', () => [got.down, got.move]), [0, 0]);

  await drag(page, await spot(page, ids.lines, [40, 200]), await spot(page, ids.lines, [90, 220]));
  assert.ok((await inside('picture', () => got.move)) > 3);
  assert.equal(await inside('lines', () => got.down), 1);

  // On the dot's new place, and beside it.
  for (const p of [at, [40, 200]]) {
    const { x, y } = await spot(page, ids.lines, p);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 120);
  }
  await until(
    'both turns came',
    () => inside('picture', () => got.wheel),
    (n) => n === 2,
  );
  assert.equal(await inside('lines', () => got.wheel), 0);
  assert.equal(await zoom(), wide, 'the board stayed');

  await page.mouse.click(
    ...Object.values(await middle(card(page, ids.picture).frameLocator('iframe').locator('#less'))),
  );
  await page.mouse.click(...Object.values(await middle(card(page, ids.lines).frameLocator('iframe').locator('#hide'))));
  await until(
    'its button',
    () => inside('lines', () => got.hide),
    (n) => n === 1,
  );
  assert.equal(await inside('picture', () => got.less), 1);
  assert.equal(await inside('lines', () => got.trusted), 0);
  assert.deepEqual(errors, []);
});

test('two fingers are for the lower card, wherever they come down', async (t) => {
  const { page, errors, ids, inside, lies, zoom } = await stack(t, OVER);
  await lies('on');
  const wide = await zoom(),
    cdp = await page.context().newCDPSession(page),
    dot = await spot(page, ids.lines, [100, 60]),
    beside = await spot(page, ids.lines, [260, 200]),
    touch = (type, ...points) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  const by = (p, x, y) => ({ x: p.x + x, y: p.y + y });
  // One finger on the dot moves it.
  await touch('touchStart', dot);
  await touch('touchMove', by(dot, 20, 10));
  await touch('touchMove', by(dot, 40, 20));
  await touch('touchEnd');
  await until(
    'the dot moved',
    () => inside('lines', () => at[0]),
    (x) => Math.abs(x - 140) < 3,
  );
  assert.equal(await inside('picture', () => got.down), 0);
  // The first beside it, the second on it; then the other way round.
  const on = by(dot, 40, 20);
  for (const two of [
    [beside, on],
    [on, beside],
  ]) {
    await inside('picture', () => {
      got.most = 0;
    });
    await touch('touchStart', two[0]);
    await page.waitForTimeout(100);
    await touch('touchStart', ...two);
    await touch('touchMove', by(two[0], 5, 5), by(two[1], 9, 9));
    await until(
      'it has both',
      () => inside('picture', () => got.most),
      (n) => n === 2,
    );
    await touch('touchEnd');
    await page.waitForTimeout(400);
  }
  assert.ok(Math.abs((await inside('lines', () => at[0])) - 140) < 12, 'the dot stayed about where it was');
  assert.equal(await zoom(), wide, 'the board stayed');
  assert.deepEqual(errors, []);
});

test('a card with something to ask is no sheet, and a sheet covers nothing of Hetu’s', async (t) => {
  const { page, errors, ids, lies } = await stack(t, OVER, {
    lines: LINES.replace(
      'draw();\n</script>',
      'draw(); hetu.spots([null, 7, { x: -500, y: -500, w: 9999, h: 9999 }]);\n</script>',
    ),
  });
  await lies('on');
  // It wants every press: it gets those over the picture, and none on the lower card's bar.
  const pic = await card(page, ids.picture).frameLocator('iframe').locator('#look').boundingBox(),
    layer = await page.locator('.sheet-spots').boundingBox(),
    all = await page.locator('.sheet-spots > i').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().bottom));
  assert.ok(Math.abs(layer.height - pic.height) < 1 && Math.abs(layer.y - pic.y) < 1, JSON.stringify([layer, pic]));
  assert.ok(Math.max(...all) <= pic.y + pic.height + 1);
  const less = await middle(card(page, ids.picture).frameLocator('iframe').locator('#less'));
  assert.equal(
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.pane').dataset.id, less),
    ids.picture,
  );
  // Hetu writes under the lower card: the sheet makes room before that is drawn.
  const gap = await page.evaluate(async (id) => {
    const root = document.querySelector(`.pane[data-id="${id}"] .made-card`),
      row = root.querySelector('.made-asks');
    row.append(Object.assign(document.createElement('button'), { textContent: 'Allow' }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const said =
      row.getBoundingClientRect().top - document.querySelector('.sheet-spots').getBoundingClientRect().bottom;
    row.replaceChildren();
    return said;
  }, ids.picture);
  assert.ok(gap >= -1, `${gap}px`);
  // And under the upper one: it's an ordinary card then, with its question on it.
  const row = (text) =>
    page.evaluate(
      ([id, words]) => {
        const r = document.querySelector(`.pane[data-id="${id}"] .made-asks`);
        r.replaceChildren(...(words ? [Object.assign(document.createElement('button'), { textContent: words })] : []));
      },
      [ids.lines, text],
    );
  await row('Allow');
  await lies('');
  assert.ok(await card(page, ids.lines).getByRole('button', { name: 'Allow' }).isVisible());
  await row('');
  await lies('on');
  assert.deepEqual(errors, []);
});

test('a sheet that is out of sight rests, and draws again once it shows', async (t) => {
  const { ids, page, lies, inside } = await stack(t, OVER, {
    lines: LINES.replace(
      'draw();\n</script>',
      'draw(); window.n = 0; (function on() { n++; requestAnimationFrame(on); })();\n</script>',
    ),
  });
  await lies('on');
  const drawn = async () => {
    const was = await inside('lines', () => window.n);
    await page.waitForTimeout(700);
    return (await inside('lines', () => window.n)) - was;
  };
  assert.ok((await drawn()) > 5);
  // The lower card has a mark of trouble on it, as when it can't be opened.
  await page.evaluate((id) => {
    document
      .querySelector(`.pane[data-id="${id}"]`)
      .append(Object.assign(document.createElement('p'), { className: 'trouble' }));
  }, ids.picture);
  await lies('off');
  await until('it rests', drawn, (n) => n <= 1);
  await page.evaluate((id) => document.querySelector(`.pane[data-id="${id}"] > .trouble`).remove(), ids.picture);
  await lies('on');
  await until('it draws', drawn, (n) => n > 5);
});

const choose = async (page, ...lines) => {
  await card(page, 'f').locator('.pane-bar .title').first().click({ button: 'right' });
  for (const name of lines) await page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click();
};
for (const which of ['picture', 'lines'])
  for (const how of ['live', 'cards'])
    test(`no sheet where the ${which === 'lines' ? 'upper' : 'lower'} card is ${how === 'live' ? 'Live' : 'sensitive'}`, async (t) => {
      const { page, ids, base, lies } = await stack(t, OVER);
      await lies('on');
      // As the server says it of a card that's marked.
      await page.route('**/desk/api/state*', async (route) => {
        const r = await route.fetch(),
          all = await r.json(),
          was = all.sensitive;
        all.sensitive = { ...was, [how]: [...(was[how] || []), ids[which]] };
        await route.fulfill({ response: r, json: all });
      });
      await page.goto(base);
      await tab(page, 'own').click();
      await page.waitForTimeout(1500);
      await lies('');
      assert.equal(await page.locator('.sheet-spots').count(), 0);
      if (how === 'cards') return; // to change its front they have to unlock it first
      await choose(page, 'View', 'Choose what shows…');
      const where = page.getByLabel('Where lines lies');
      await where.selectOption({ label: 'In a place of its own' });
      await where.waitFor({ state: 'detached' }); // it isn't offered again
    });

test('a mark that’s set while a sheet lies there ends it at once', async (t) => {
  const { page, lies } = await stack(t, OVER);
  await lies('on');
  await choose(page, 'More', 'What AIs may do', 'Ask me before each use (Live)');
  await lies('');
  assert.equal(await page.locator('.sheet-spots').count(), 0);
});

test('the keyboard doesn’t reach a card that is out of sight', async (t) => {
  const { page, ids, lies } = await stack(t, OVER);
  await lies('on');
  await page.evaluate(
    (all) => {
      window.pressed = 0;
      for (const id of all) {
        const b = Object.assign(document.createElement('button'), { textContent: 'Allow', className: 'mine' });
        b.onclick = () => window.pressed++;
        document.querySelector(`.pane[data-id="${id}"] .made-asks`).append(b);
      }
    },
    [ids.lines, ids.picture],
  );
  await lies('off');
  const upper = card(page, ids.lines).locator('.mine');
  await upper.evaluate((b) => b.focus());
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [window.pressed, document.activeElement.className]), [0, '']);
  await page.evaluate(() => document.querySelectorAll('.mine').forEach((b) => b.remove()));
  await lies('on');
  assert.equal(await card(page, ids.lines).evaluate((n) => n.inert), false);
});

test('they lay a card over another in the panel, and gives it a place of its own again', async (t) => {
  const { page, errors, ids, lies, saved } = await stack(t, (i) => [
    { pieces: [{ card: i.picture }] },
    { pieces: [{ card: i.lines }] },
  ]);
  await card(page, 'f').locator('.pane-bar .title').first().click({ button: 'right' });
  for (const name of ['View', 'Choose what shows…'])
    await page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click();
  const where = page.getByLabel('Where lines lies');
  await where.selectOption({ label: 'On top of picture' });
  await lies('on');
  const front = async () => (await saved('own')).layout.panes.find((p) => p.id === 'f').front;
  await until('it’s kept', front, (f) => f.length === 1 && f[0].pieces[0].sheet === ids.lines);
  await where.selectOption({ label: 'In a place of its own' });
  await lies('');
  await until('that too', front, (f) => f.length === 2 && !f[0].pieces[0].sheet);
  assert.deepEqual(errors, []);
});

test('a board file says in its window that a card lies over another, before it’s added', async (t) => {
  const { page, agent, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { ai: true }),
    made = (id, code) => ({ id, kind: 'made', code, tag: id.slice(1).repeat(32), x: 0, y: 0, w: 360, h: 288 }),
    code = (id, name) => ({
      id,
      name,
      about: name,
      inlets: [],
      outlets: [],
      code: ['<main class="card-root"><p>Hello</p></main>'],
    });
  const file = {
    format: 'hetu-board',
    version: 15,
    boards: [
      {
        id: 'b1',
        name: 'Room',
        origin: { tag: 'a'.repeat(32), version: 1 },
        cards: [
          made('c1', 'a1'),
          { ...made('c2', 'a2'), folder: 'c3' },
          {
            id: 'c3',
            kind: 'folder',
            tag: '3'.repeat(32),
            title: 'Both',
            x: 0,
            y: 0,
            w: 480,
            h: 442,
            front: [{ pieces: [{ card: 'c1', sheet: 'c2' }] }],
          },
        ],
        cords: [],
      },
    ],
    code: [code('a1', 'Below'), code('a2', 'Above')],
  };
  file.boards[0].cards[0].folder = 'c3';
  const sent = await agent('board_send', { file });
  assert.equal(sent.waiting, true, JSON.stringify(sent));
  await page.locator('.who-face.ask').click();
  await page.waitForTimeout(700); // a press right after it came isn't taken
  await page.getByRole('button', { name: 'Look at it' }).click();
  const shown = page.locator('dialog[open]');
  await shown.getByRole('button', { name: /Above/ }).first().click();
  await shown.getByText('Below, see-through, while the stack is closed').waitFor();
  assert.deepEqual(errors, []);
});
