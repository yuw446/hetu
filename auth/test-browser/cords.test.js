// The second round of parts taken out of desk.js, each used on a desk in a real browser: cords and sockets, a card's frame, the room round it, and
// what the pointer and the keys do. The first round is in parts.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y, more = {}) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168, ...more });
const filter = (id, x, y) => ({ id, app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x, y, w: 336, h: 288 });
const JOINED = [
  'joined',
  'Joined',
  {
    panes: [slider('one', 0, 0), slider('two', 0, 240), filter('hue', 480, 0), slider('apart', 960, 480)],
    cables: [{ from: 'one', out: 'level', to: 'hue', in: 'amount' }],
  },
];
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
const has = (at, name) => at.evaluate((n, c) => n.classList.contains(c), name);
async function opened(t, boards = [JOINED]) {
  const got = await openDesk(t, boards);
  await tab(got.page, boards[0][0]).click();
  await card(got.page, boards[0][2].panes[0].id).waitFor();
  await got.page.waitForTimeout(500); // the board has come in
  return { ...got, layout: async () => (await got.saved(boards[0][0])).layout };
}

test('a cord is drawn between its cards, and follows one that moves (cords/drawing.js)', async (t) => {
  const { page, errors } = await opened(t);
  const cord = page.locator('.cord .cord-line').first(),
    box = () => cord.boundingBox(),
    near = async (side, id) => middle(card(page, id).locator(`.port[data-side="${side}"]`).first());
  await cord.waitFor({ state: 'attached' });
  const spans = async () => {
    const b = await box();
    if (!b) return false; // it's being drawn again
    const ends = [await near('out', 'one'), await near('in', 'hue')];
    return ends.every((p) => p.x > b.x - 12 && p.x < b.x + b.width + 12 && p.y > b.y - 12 && p.y < b.y + b.height + 12);
  };
  await until('it reaches both', spans, (x) => x);
  const was = await until('it’s drawn', box, (b) => b),
    from = await middle(title(page, 'hue'));
  await drag(page, from, { x: from.x + 90, y: from.y + 180 });
  await until('it goes along', box, (b) => b && Math.abs(b.width - was.width) + Math.abs(b.height - was.height) > 60);
  await until('and still reaches both', spans, (x) => x);
  assert.deepEqual(errors, []);
});

test('a cord is as thick as its look says, at rest and while a card moves (cords/cords.css)', async (t) => {
  const { page, errors } = await opened(t);
  await page.locator('.cord .cord-line').first().waitFor({ state: 'attached' });
  // What the browser draws, beside what drawing.js asked for. A name that's registered elsewhere (@property) isn't inherited, and then its first value is drawn.
  const drawn = () =>
    page.locator('.cord-line').evaluateAll((all) =>
      all.map((x) => ({
        width: parseFloat(getComputedStyle(x).strokeWidth),
        asked: parseFloat(x.closest('[style*="--wide"]')?.style.getPropertyValue('--wide')),
      })),
    );
  const right = (all) => all.length > 0 && all.every((x) => x.width === x.asked && x.width > 0.5 && x.width < 12);
  assert.ok(right(await drawn()), JSON.stringify(await drawn()));
  const from = await middle(title(page, 'hue'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 60, { steps: 4 });
  const moving = await drawn();
  await page.mouse.up();
  assert.ok(right(moving), JSON.stringify(moving));
  assert.deepEqual(errors, []);
});

test('a cord shows while it’s pulled from a socket, up to the pointer, and goes when it’s let go (cords/wiring.js)', async (t) => {
  const ai = { id: 'ask', app: 'ai', title: 'Ask', prompt: 'Kind and short', x: 0, y: 480, w: 624, h: 288 };
  const [id, name, layout] = JOINED;
  const { page, errors } = await opened(t, [[id, name, { ...layout, panes: [...layout.panes, ai] }]]);
  const pulled = () =>
    page.locator('svg.drawing > g').evaluateAll((all) =>
      all
        .flatMap((g) => [...g.querySelectorAll('.cord-line')])
        .filter((x) => x.getTotalLength() > 0)
        .map((x) => {
          const look = getComputedStyle(x),
            m = x.getScreenCTM(),
            ends = [0, x.getTotalLength()].map((v) => x.getPointAtLength(v).matrixTransform(m));
          return {
            ends: ends.map((p) => [p.x, p.y]),
            width: parseFloat(look.strokeWidth),
            asked: parseFloat(x.closest('g').style.getPropertyValue('--wide')),
            core: getComputedStyle(x.nextElementSibling).display !== 'none',
            shown:
              look.stroke !== 'none' && look.visibility === 'visible' && x.closest('g').getAttribute('opacity') !== '0',
          };
        }),
    );
  // From an outlet, from an inlet, and one that streams, which is a tube.
  const pulls = [
    ['ask', 'out', false],
    ['ask', 'in', false],
    ['two', 'out', true],
  ];
  for (const [from, side, tube] of pulls) {
    const start = await middle(card(page, from).locator(`.port[data-side="${side}"]`).first()),
      end = { x: 900, y: 640 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y + 40, { steps: 4 });
    await page.mouse.move(end.x, end.y, { steps: 6 });
    const far = (p, q) => Math.hypot(p[0] - q.x, p[1] - q.y);
    const [line] = await until(`it’s drawn from ${from}, ${side}`, pulled, (all) => {
      const ends = all[0]?.ends || [];
      return all.length === 1 && ends.some((p) => far(p, end) < 3) && ends.some((p) => far(p, start) < 20);
    });
    assert.ok(line.shown && line.width > 0.5 && line.width === line.asked, JSON.stringify(line));
    assert.equal(line.core, tube);
    await page.mouse.up();
    await until(
      'it’s gone',
      () => page.locator('svg.drawing > *').count(),
      (n) => n === 0,
    );
  }
  assert.deepEqual(errors, []);
});

test('a card that moves puts nothing new into the drawing of the cords (cords/keep.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.locator('.cord .cord-line').first().waitFor({ state: 'attached' });
  const line = () => page.locator('.cord .cord-line').first().getAttribute('d'),
    was = await line();
  await page.evaluate(() => {
    window.put = 0;
    new MutationObserver((all) => {
      for (const m of all) window.put += m.addedNodes.length;
    }).observe(document.querySelector('svg.cords'), { childList: true, subtree: true });
  });
  const from = await middle(title(page, 'hue'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(from.x + i, from.y + i);
    await page.waitForTimeout(16);
  }
  await until('the cord goes along', line, (d) => d !== was);
  assert.equal(await page.evaluate(() => window.put), 0);
  await page.mouse.up();
  assert.deepEqual(errors, []);
});

test('a cord’s menu makes it wireless, brings its line back, and unplugs it (cords/wiring.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  const cords = async () => (await layout()).cables,
    menu = async (name) => page.getByRole('menuitem', { name }).last().click();
  // On its line, where nothing else lies.
  const at = await page
    .locator('.cord .cord-line')
    .first()
    .evaluate((p) => {
      const m = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM());
      return { x: m.x, y: m.y };
    });
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await menu('Make wireless');
  await until('it is', cords, ([c]) => c.wireless === true);
  const tag = page.locator('.air button').first();
  await tag.waitFor();
  await tag.click({ button: 'right' });
  await menu('Show its line');
  await until('and has a line', cords, ([c]) => !c.wireless);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await menu(/^Unplug/);
  await until('it’s out', cords, (all) => all.length === 0);
  assert.deepEqual(errors, []);
});

test('a socket says what it’s for (cords/sockets.js)', async (t) => {
  const { page, errors } = await opened(t);
  const port = card(page, 'hue').locator('.port[data-port="amount"]').first();
  await port.hover();
  const note = page.locator('.port-note');
  await note.waitFor();
  assert.ok((await note.textContent()).length > 10);
  await page.mouse.move(1300, 850);
  await until(
    'the note goes',
    () => note.count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});

test('a press on a card’s bar shows what it’s joined to (cords/tracing.js)', async (t) => {
  const { page, errors } = await opened(t);
  await title(page, 'one').click();
  await until(
    'the others fade',
    () => has(card(page, 'apart'), 'away'),
    (x) => x,
  );
  assert.equal(await has(card(page, 'hue'), 'away'), false);
  assert.equal(await has(card(page, 'one'), 'traced'), true);
  await page.keyboard.press('Escape');
  await until(
    'and come back',
    () => has(card(page, 'apart'), 'away'),
    (x) => !x,
  );
  assert.deepEqual(errors, []);
});

test('a card folds into its bar and opens again, and one that’s pressed lies on top (cards/framing.js)', async (t) => {
  const over = ['over', 'Over', { panes: [slider('under', 0, 0), slider('top', 96, 48)], cables: [] }];
  const { page, errors, layout } = await opened(t, [over]);
  const z = async (id) => Number(await card(page, id).evaluate((n) => getComputedStyle(n).zIndex)),
    folded = async () => (await layout()).panes.find((p) => p.id === 'under').collapsed;
  assert.ok((await z('top')) > (await z('under')));
  await title(page, 'under').click({ position: { x: 5, y: 5 }, force: true });
  await until(
    'it comes up',
    async () => (await z('under')) > (await z('top')),
    (x) => x,
  );
  const high = (await card(page, 'under').boundingBox()).height;
  await card(page, 'under').locator('[data-act="fold"]').click();
  await until('it’s folded', folded, (x) => !!x);
  await until(
    'and smaller',
    async () => (await card(page, 'under').boundingBox()).height,
    (h) => h < high - 10,
  );
  await card(page, 'under').locator('[data-act="open"]').click();
  await until('and open', folded, (x) => !x);
  assert.deepEqual(errors, []);
});

test('closing a card takes its cords, and can close the gap it leaves (cards/fitting.js)', async (t) => {
  const row = [
    'row',
    'Row',
    {
      panes: [slider('one', 0, 0), slider('mid', 0, 192), slider('last', 0, 384)],
      cables: [{ from: 'one', out: 'level', to: 'mid', in: 'in' }],
    },
  ];
  const { page, errors, layout } = await opened(t, [row]);
  await page.evaluate(() =>
    fetch('/desk/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stableLayout: false }),
    }),
  );
  await page.reload();
  await card(page, 'mid').waitFor();
  const was = (await layout()).panes.find((p) => p.id === 'last').y;
  await card(page, 'mid').locator('[data-act="close"]').first().click();
  const now = await until('it’s closed', layout, (l) => l.panes.length === 2);
  assert.deepEqual(now.cables, []);
  await until('the one below comes up', layout, (l) => l.panes.find((p) => p.id === 'last').y < was);
  await page.mouse.click(1000, 800);
  await page.keyboard.press('Control+z');
  await until(
    'undo brings it back',
    layout,
    (l) => l.panes.length === 3 && l.panes.find((p) => p.id === 'last').y === was,
  );
  assert.deepEqual(errors, []);
});

test('the board pans and zooms, and keys choose and close cards (boards/gestures.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  const at = () => card(page, 'one').boundingBox();
  const was = await at();
  await drag(page, { x: 700, y: 700 }, { x: 760, y: 740 });
  await until('it’s panned', at, (b) => Math.abs(b.x - was.x - 60) < 3 && Math.abs(b.y - was.y - 40) < 3);
  await page.keyboard.press('+');
  await until('and nearer', at, (b) => b.width > was.width * 1.1);
  await page.keyboard.press('-');
  await until('and as it was', at, (b) => Math.abs(b.width - was.width) < 2);
  await page.mouse.move(700, 700);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await until('the wheel zooms', at, (b) => b.width > was.width * 1.05);
  await page.keyboard.press('0');
  await title(page, 'apart').click();
  await page.keyboard.press('Delete');
  await until(
    'the chosen card is closed',
    layout,
    (l) => l.panes.length === 3 && !l.panes.some((p) => p.id === 'apart'),
  );
  assert.deepEqual(errors, []);
});
