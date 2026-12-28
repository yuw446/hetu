// Hetu's own open cards (desk/basics/): the same file run by the desk itself and as a custom card in its sealed page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basic } from '../src/basics/basics.js';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

test('a Slider does the same in the desk and sealed', async (t) => {
  const { page, agent, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 40, y: 80, scale: 1 },
          panes: [
            { id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168 },
            { id: 'r', app: 'range', x: 720, y: 0, w: 336, h: 288 },
          ],
          cables: [],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 's').waitFor();
  const { code, name, about, outlets, width, height } = basic('slider'),
    made = await agent('artifact_make', {
      board: 'own',
      name,
      about,
      code,
      outlets,
      width,
      height,
      at: { x: 0, y: 260 },
    });
  assert.ok(made.card, JSON.stringify(made));
  await card(page, made.card).waitFor();
  const inside = card(page, made.card).frameLocator('iframe'),
    ways = { s: card(page, 's'), [made.card]: inside };
  for (const [id, where] of Object.entries(ways)) {
    for (const [label, text] of [
      ['Min', '-12'],
      ['Max', '12'],
    ]) {
      const field = where.locator(`input[aria-label="${label}"]`);
      await field.click(); // a card that takes the keyboard without a press is stopped
      await field.fill(text);
      await field.press('Enter');
    }
    const track = where.locator('input[type="range"]');
    await track.click();
    await track.press('Home');
    assert.equal(await where.locator('output').textContent(), '−12.0', id);
    // Out of its cord comes the same, below zero too.
    await drag(
      page,
      await middle(card(page, id).locator('.port[data-side="out"]').first()),
      await middle(card(page, 'r').locator('.port[data-port="level"]').first()),
    );
    await until(
      `${id} gives its lowest`,
      () => card(page, 'r').locator('.card-figure').textContent(),
      (x) => Number(x) === 0,
    );
    await track.click();
    await track.press('End');
    await until(
      `${id} gives its highest`,
      () => card(page, 'r').locator('.card-figure').textContent(),
      (x) => Number(x) === 1,
    );
  }
  const looks = await Promise.all(
    Object.values(ways).map((w) =>
      w.locator('[data-end="low"]').evaluate((x) => {
        const s = getComputedStyle(x),
          b = x.getBoundingClientRect();
        return [s.fontSize, s.color, s.textAlign, Math.round(b.width), Math.round(b.height)];
      }),
    ),
  );
  assert.deepEqual(looks[0], looks[1]);
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/slider-both.png` });
  assert.deepEqual(errors, []);
});

test('a Range and a Wave do the same in the desk and sealed', async (t) => {
  const pane = (id, app, x, y, w, h, more = {}) => ({ id, app, x, y, w, h, ...more }),
    cord = (from, to, port = 'level') => ({ from, out: 'level', to, in: port });
  const { page, agent, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 20, y: 60, scale: 0.75 },
          panes: [
            pane('s', 'slider', 0, 0, 288, 168, { value: -6, low: -12, high: 12 }),
            pane('r', 'range', 360, 0, 336, 264, { low: 2, high: 4, flip: true }),
            pane('fast', 'slider', 0, 340, 288, 168, { value: 1 }),
            pane('w', 'wave', 360, 340, 288, 216, { shape: 'square' }),
          ],
          cables: [cord('s', 'r'), cord('fast', 'w', 'speed')],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 'w').locator('select').waitFor();
  const sealed = {};
  for (const [kind, y] of [
    ['range', 0],
    ['wave', 340],
  ]) {
    const { print, look, markup, script, kind: _, ...a } = basic(kind),
      made = await agent('artifact_make', { board: 'own', ...a, at: { x: 780, y } });
    assert.ok(made.card, JSON.stringify(made));
    sealed[kind] = card(page, made.card);
    await sealed[kind].waitFor();
    await drag(
      page,
      await middle(
        card(page, kind === 'range' ? 's' : 'fast')
          .locator('.port[data-side="out"]')
          .first(),
      ),
      await middle(sealed[kind].locator('.port[data-side="in"]').first()),
    );
  }
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/more-both.png` });
  const range = sealed.range.frameLocator('iframe'),
    wave = sealed.wave.frameLocator('iframe');
  for (const [label, text] of [
    ['Max', '4'],
    ['Min', '2'],
  ]) {
    const field = range.locator(`input[type="text"][aria-label="${label}"]`);
    await field.click();
    await field.fill(text);
    await field.press('Enter');
  }
  await range.locator('button[aria-label="Invert"]').click();
  // −6 is a quarter of the way from −12 to 12: inverted, three quarters of the way from 2 to 4.
  for (const [name, where] of Object.entries({ desk: card(page, 'r'), sealed: range }))
    await until(
      `the same number, ${name}`,
      () => where.locator('.card-figure').textContent(),
      (x) => x.trim() === '3.50',
    );
  await wave.locator('select').selectOption('square');
  for (const [name, where] of Object.entries({ desk: card(page, 'w'), sealed: wave })) {
    assert.equal(await where.locator('select').inputValue(), 'square');
    assert.equal(await where.locator('input[type="range"]').inputValue(), '1', `${name} is driven`);
    const dot = where.locator('.card-dot'),
      seen = new Set();
    for (let i = 0; i < 40 && seen.size < 2; i++) seen.add(await dot.evaluate((x) => x.style.top));
    assert.deepEqual([...seen].sort(), ['0%', '100%'], `${name} goes up and down`);
  }
  const d = (where) => where.locator('.card-line').getAttribute('d');
  assert.equal(await d(card(page, 'w')), await d(wave));
  assert.equal(await d(card(page, 'r')), await d(range));
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/more-both.png` });
  assert.deepEqual(errors, []);
});

test('a Filter does the same in the desk and sealed, one after the other too', async (t) => {
  const pane = (id, x, y, filter) => ({ id, app: 'filter', x, y, w: 360, h: 288, filter });
  const { page, agent, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 20, y: 60, scale: 0.75 },
          panes: [
            pane('f', 420, 0, { kind: 'invert', amount: 1 }),
            pane('last', 840, 0, { kind: 'mirror' }),
            { id: 's', app: 'slider', x: 0, y: 340, w: 288, h: 168, value: 1 },
          ],
          cables: [{ from: 'f', out: 'video', to: 'last', in: 'video' }],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 'last').waitFor();
  // Four corners of four colours, so a picture that's turned or mirrored shows.
  const source = await agent('artifact_make', {
    board: 'own',
    name: 'Corners',
    about: 'Four colours',
    code: `<main class="card-root"><div class="card-look full"><canvas width="320" height="180"></canvas></div></main>
<script>const c = document.querySelector('canvas'), x = c.getContext('2d');
function draw() { ['#ff0000', '#00ff00', '#0000ff', '#ffffff'].forEach((k, i) => { x.fillStyle = k; x.fillRect((i % 2) * 160, i > 1 ? 90 : 0, 160, 90); }); hetu.send('video', c); requestAnimationFrame(draw); }
draw();</script>`,
    outlets: [{ name: 'video', type: 'video', label: 'Video' }],
    width: 336,
    height: 264,
    at: { x: 0, y: 0 },
  });
  assert.ok(source.card, JSON.stringify(source));
  const { print, look, markup, script, kind: _, ...a } = basic('filter'),
    made = await agent('artifact_make', { board: 'own', ...a, at: { x: 420, y: 340 } });
  assert.ok(made.card, JSON.stringify(made));
  await card(page, made.card).waitFor();
  const plug = (from, out, to, into) => agent('board_cords', { board: 'own', plug: [{ from, out, to, in: into }] });
  await plug(source.card, 'video', 'f', 'video');
  await plug(source.card, 'video', made.card, 'video');
  const sealed = card(page, made.card).frameLocator('iframe'),
    corners = (where) =>
      where.locator('canvas').evaluate((c) => {
        const x = c.getContext('2d');
        return [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ].map(([l, t]) =>
          [...x.getImageData(c.width * l, c.height * t, 1, 1).data.slice(0, 3)].map((n) => Math.round(n / 51)).join(''),
        );
      }),
    shows = (name, where, want) =>
      until(
        name,
        async () => (await corners(where)).join(' '),
        (x) => x === want,
      );
  await shows('inverted in the desk', card(page, 'f'), '055 505 550 000');
  await shows('and mirrored after it', card(page, 'last'), '505 055 000 550');
  await sealed.locator('select').selectOption('invert');
  await shows('inverted when sealed', sealed, '055 505 550 000');
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/filter-both.png` });
  // The slider's number takes over: at 0 nothing is inverted.
  await card(page, 's').locator('input[type="range"]').press('Home');
  await plug('s', 'level', 'f', 'amount');
  await shows('moved by a number', card(page, 'f'), '500 050 005 555');
  await plug('s', 'level', made.card, 'amount');
  await shows('moved by a number when sealed', sealed, '500 050 005 555');
  for (const kind of [
    'trails',
    'glow',
    'edges',
    'pixels',
    'kaleidoscope',
    'hue',
    'mono',
    'threshold',
    'posterize',
    'blur',
  ])
    for (const where of [card(page, 'f'), sealed]) {
      await where.locator('select').selectOption(kind);
      await page.waitForTimeout(60);
    }
  assert.deepEqual(errors, []);
});

test('a Button does the same in the desk and sealed: it sets off, says how many wait, and what a new press does', async (t) => {
  const pane = (id, app, x, y, w, h) => ({ id, app, x, y, w, h }),
    cord = (from, to) => ({ from, out: 'trigger', to, in: 'run' });
  const { page, agent, errors } = await openDesk(
    t,
    [
      [
        'own',
        'Own',
        {
          camera: { x: 20, y: 60, scale: 0.9 },
          panes: [
            pane('go', 'button', 0, 0, 288, 192),
            pane('q', 'ask', 340, 0, 360, 240),
            pane('q2', 'ask', 340, 300, 360, 240),
          ],
          cables: [cord('go', 'q')],
        },
      ],
    ],
    { ai: true },
  );
  await tab(page, 'own').click();
  await card(page, 'go').locator('.card-press').waitFor();
  const { print, look, markup, script, kind: _, ...a } = basic('button'),
    made = await agent('artifact_make', { board: 'own', ...a, at: { x: 0, y: 300 } });
  assert.ok(made.card, JSON.stringify(made));
  await card(page, made.card).waitFor();
  const sealed = card(page, made.card).frameLocator('iframe');
  await agent('board_cords', { board: 'own', plug: [{ from: made.card, out: 'trigger', to: 'q2', in: 'run' }] });
  await page.getByRole('button', { name: 'Start', exact: true }).click(); // an agent set it up
  for (const [name, where, asks] of [
    ['desk', card(page, 'go'), 'q'],
    ['sealed', sealed, 'q2'],
  ]) {
    const press = where.locator('.card-press'),
      count = where.locator('.card-count'),
      says = (want) =>
        until(
          `${name}: ${want || 'none waits'}`,
          () => count.textContent(),
          (x) => x === want,
        ),
      again = async () => {
        await page.waitForTimeout(2100); // a custom card starts AI once every 2 seconds
        await press.click();
      };
    await press.click();
    await card(page, asks).locator('.ai-yes').first().waitFor();
    assert.equal(await count.textContent(), '', name);
    await again();
    await says('1 waiting for your yes');
    await again();
    await says('2 waiting for your yes');
    if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/button-${name}.png` });
    await where.locator('[data-tune]').click();
    await where.locator('select').selectOption('skip');
    await again();
    await page.waitForTimeout(500);
    assert.equal(await count.textContent(), '2 waiting for your yes', `${name}: left out`);
    await where.locator('select').selectOption('replace');
    await again();
    await says('');
    await card(page, asks).locator('.ai-yes').first().waitFor();
  }
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/button-both.png` });
  assert.deepEqual(errors, []);
});
