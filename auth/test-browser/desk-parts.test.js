// The third round of parts taken out of desk.js, each used on a desk in a real browser: the Hetu menu, what they chose in Settings, finding cards,
// undo, stacks, and the cards that ask an AI, keep rows or have code. The rounds before are in parts.test.js and cords.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const THREE = ['three', 'Three', { panes: [slider('one', 0, 0), slider('two', 0, 240), slider('far', 960, 480)] }];
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
async function opened(t, boards = [THREE]) {
  const got = await openDesk(t, boards);
  await tab(got.page, boards[0][0]).click();
  await card(got.page, boards[0][2].panes[0].id).waitFor();
  await got.page.waitForTimeout(500); // the board has come in
  return { ...got, layout: async () => (await got.saved(boards[0][0])).layout };
}
test('the Hetu menu opens, and so do Settings and API keys (settings/hetu-menu.js)', async (t) => {
  const { page, errors } = await opened(t);
  for (const name of ['Settings…', 'API keys…']) {
    await page.keyboard.press('Escape');
    await page.locator('[aria-haspopup="menu"][aria-label*="Hetu"], .menu-button').first().click();
    await page.getByRole('menuitem', { name }).click();
    const window = page.locator('dialog[open]');
    await window.waitFor();
    assert.match(await window.textContent(), name === 'Settings…' ? /Stable layout/ : /key/i);
    await page.keyboard.press('Escape');
    await until(
      'it closes',
      () => window.count(),
      (n) => n === 0,
    );
  }
  assert.deepEqual(errors, []);
});

test('a choice in Settings shows at once and is kept (settings/choices.js)', async (t) => {
  const { page, base, errors } = await opened(t);
  await page.goto(`${base}/?settings=board`);
  const window = page.locator('dialog[open]'),
    scheme = () => page.evaluate(() => document.documentElement.dataset.scheme),
    marks = () => page.evaluate(() => document.body.classList.contains('no-marks'));
  await window.waitFor();
  await page.waitForTimeout(700); // it takes no press right after it appears
  await window.locator('button[data-value="dark"]').first().click();
  await until('it’s dark', scheme, (x) => x === 'dark');
  await window.locator('#set-marks').click();
  await until('the sockets are plain', marks, (x) => x);
  await page.waitForTimeout(500);
  await page.goto(base);
  await page.locator('.stage').first().waitFor();
  await until('dark after a reload', scheme, (x) => x === 'dark');
  await until('and plain', marks, (x) => x);
  assert.deepEqual(errors, []);
});

test('A opens a menu that makes a card, and a board is found by its name (cards/finding.js)', async (t) => {
  const { page, errors, layout } = await opened(t, [THREE, ['other', 'Garden plans', { panes: [] }]]);
  await page.mouse.move(900, 700);
  await page.keyboard.press('a');
  const ring = page.getByRole('menu', { name: 'Make a card here' });
  await ring.waitFor();
  await ring.getByRole('menuitem').first().click();
  await until('there are four', layout, (l) => l.panes.length === 4);
  await page.mouse.click(1000, 850);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Find a board' }).fill('garden');
  await page.keyboard.press('Enter');
  await until(
    'it’s open',
    () => page.locator('.tabs [aria-current="page"]').first().getAttribute('data-board'),
    (x) => x === 'other',
  );
  assert.deepEqual(errors, []);
});

test('the double-click menu is off until it’s turned on in Settings, and A opens it either way (settings/choices.js)', async (t) => {
  const { page, errors } = await opened(t);
  const ring = page.getByRole('menu', { name: 'Make a card here' }),
    knob = page.getByRole('switch', { name: 'Double-click menu' });
  const turn = async (on) => {
    await page.goto(`${new URL(page.url()).origin}/?settings=menu`);
    await knob.waitFor();
    await page.waitForTimeout(700); // it takes no press right after it appears
    await knob.click();
    await until(
      'it’s saved',
      () => knob.getAttribute('aria-busy'),
      (x) => x === null,
    );
    assert.equal(await knob.getAttribute('aria-checked'), String(on));
    await page.keyboard.press('Escape');
  };
  const nothing = async (when) => {
    await page.mouse.dblclick(900, 700);
    await page.waitForTimeout(400);
    assert.equal(await ring.count(), 0, when);
  };
  await nothing('off at first');
  await page.keyboard.press('a');
  await ring.waitFor();
  await page.keyboard.press('Escape');
  await turn(true);
  await page.reload();
  await page.locator('.stage').first().waitFor();
  await page.mouse.dblclick(900, 700);
  await ring.waitFor();
  await page.keyboard.press('Escape');
  await turn(false);
  await nothing('off again');
  assert.deepEqual(errors, []);
});

test('undo and redo take a move back and do it again (boards/undoing.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  const y = async () => (await layout()).panes.find((p) => p.id === 'two').y,
    was = await y(),
    from = await middle(title(page, 'two'));
  await drag(page, from, { x: from.x + 300, y: from.y + 200 });
  const now = await until('it moved', y, (v) => v > was + 100);
  await page.mouse.click(1000, 800);
  await page.keyboard.press('Control+z');
  await until('undo', y, (v) => v === was);
  await page.keyboard.press('Control+Shift+z');
  await until('redo', y, (v) => v === now);
  assert.deepEqual(errors, []);
});

test('cards go into a stack, and it opens (boards/folding.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  for (const id of ['one', 'two']) await title(page, id).click({ modifiers: ['Shift'], force: true });
  await page.locator('.picked-fold:visible').first().click();
  const stack = await until(
    'they’re in one',
    async () => {
      const { panes } = await layout();
      return panes.find((p) => panes.filter((q) => q.folder === p.id).length === 2);
    },
    (x) => x,
  );
  await card(page, stack.id).waitFor();
  await card(page, stack.id).locator('[data-act="folder"]').first().click();
  await until('and it opens', layout, (l) => l.panes.find((p) => p.id === stack.id).open === true);
  assert.deepEqual(errors, []);
});

test('a Semantic card keeps its prompt, and leads to the keys it needs (agents/answering.js)', async (t) => {
  const ask = { id: 'ask', app: 'ai', x: 0, y: 0, w: 480, h: 432 };
  const { page, errors, layout } = await opened(t, [['asks', 'Asks', { panes: [ask] }]]);
  await card(page, 'ask').getByLabel('What it should do').fill('Say it shorter');
  await until('it’s kept', layout, (l) => JSON.stringify(l.panes[0]).includes('Say it shorter'));
  await card(page, 'ask').getByRole('button', { name: 'Add a key' }).click();
  await page.locator('dialog[open]').waitFor();
  assert.match(await page.locator('dialog[open]').textContent(), /key/i);
  assert.deepEqual(errors, []);
});

test('a Records card keeps a row (cards/own-apps.js)', async (t) => {
  const rows = { id: 'rows', app: 'records', x: 0, y: 0, w: 480, h: 432 };
  const { page, errors } = await opened(t, [['kept', 'Kept', { panes: [rows] }]]);
  const add = card(page, 'rows').getByLabel('Add a row');
  await add.fill('A first row');
  await add.press('Enter');
  const row = card(page, 'rows').getByLabel('Name, A first row');
  await row.waitFor();
  await page.reload();
  await row.waitFor();
  assert.deepEqual(errors, []);
});

test('a custom card’s code opens in the editor beside it (custom/workshop.js)', async (t) => {
  const { page, errors, saved } = await opened(t);
  // The server has a new card and a board with it on, as an agent leaves them.
  const { made, put } = await page.evaluate(
    async ([html, b]) => {
      const zip = await new Response(new Blob([html]).stream().pipeThrough(new CompressionStream('gzip'))).blob(),
        as = (type) => ({ 'content-type': type }),
        one = await fetch('/desk/api/made/paste?name=Hello', {
          method: 'POST',
          headers: as('application/gzip'),
          body: zip,
        }),
        got = await one.json(),
        pane = { id: 'own', app: 'made', made: (got.made || got).id, title: 'Hello', x: 480, y: 0, w: 384, h: 288 },
        layout = { ...b.layout, panes: [...b.layout.panes, pane] },
        body = JSON.stringify({ name: b.name, position: b.position, version: b.version, layout }),
        two = await fetch('/desk/api/boards/three', { method: 'PUT', headers: as('application/json'), body });
      return { made: got, put: { status: two.status, ...(await two.json()) } };
    },
    ['<!doctype html><title>Hello</title><p id="hello">Hello from a card</p>', await saved('three')],
  );
  assert.ok(made, 'there is a card');
  assert.equal(put.status, 200, JSON.stringify(put));
  await page.reload();
  await card(page, 'own').waitFor();
  await title(page, 'own').click({ button: 'right', force: true });
  await page.getByRole('menuitem', { name: /code/i }).first().click();
  await until(
    'its code is there',
    () => page.locator('body').textContent(),
    (x) => x.includes('Hello from a card'),
  );
  assert.deepEqual(errors, []);
});
