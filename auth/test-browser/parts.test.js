// The first parts taken out of desk.js (the others are in cords.test.js, desk-parts.test.js and boards.test.js), each used on a desk in a real browser: what they need from the desk shows only there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const filter = (id, x, y) => ({ id, app: 'filter', filter: { kind: 'hue', amount: 0.4 }, x, y, w: 336, h: 288 });
const MESS = [
  'mess',
  'Mess',
  { panes: [slider('one', 0, 0), slider('two', 95, 60), filter('hue', 210, 111)], cables: [] },
];

/** Answer the desk's own requests with something added, as if the server had it. */
const adds = (page, path, more) =>
  page.route(path, async (route) => {
    const r = await route.fetch();
    if (!r.ok()) return route.fulfill({ response: r });
    await route.fulfill({ response: r, json: { ...(await r.json()), ...more() } });
  });

test('tidying up moves the cards, and they go back where they were (boards/tidying.js)', async (t) => {
  const { page, errors, saved } = await openDesk(t, [MESS]);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const places = async () => (await saved('mess')).layout.panes.map((p) => [p.id, p.x, p.y].join());
  const was = await places();
  await page.locator('.zoom').first().hover(); // it opens under a mouse
  await page.locator('[data-act="tidy"]').first().click();
  const asks = page.locator('dialog[open]');
  await asks.getByRole('heading', { name: 'Tidy up this board?' }).waitFor();
  assert.deepEqual(await places(), was, 'nothing moves before they say so');
  await asks.getByRole('button', { name: 'Tidy up', exact: true }).click();
  await until('the cards moved', places, (now) => now.join() !== was.join());
  await page.getByRole('button', { name: 'Put it back' }).click();
  await until('and are back', places, (now) => now.join() === was.join());
  assert.deepEqual(errors, []);
});

test('cards far apart come together in a new stack, a stack is tidied from its menu, and undo puts both back (boards/insides.js)', async (t) => {
  const far = [slider('one', 0, 0), slider('two', 1440, 720), filter('hue', 2400, 0)];
  const pile = [
    { id: 'pile', app: 'folder', title: 'Pile', x: 0, y: 960, w: 360, h: 288 },
    { ...slider('p1', 0, 960), folder: 'pile' },
    { ...slider('p2', 2400, 2400), folder: 'pile' },
  ];
  const { page, errors, saved } = await openDesk(t, [['far', 'Far', { panes: [...far, ...pile], cables: [] }]]);
  await tab(page, 'far').click();
  await card(page, 'pile').waitFor();
  const places = async () => (await saved('far')).layout.panes.map((p) => [p.id, p.x, p.y].join());
  const at = async (id) => (await saved('far')).layout.panes.find((p) => p.id === id);
  const was = await places();
  await card(page, 'pile')
    .locator('.pane-bar')
    .click({ button: 'right', force: true, position: { x: 30, y: 12 } });
  await page.getByRole('menuitem', { name: 'Tidy up inside…' }).click();
  const asks = page.locator('dialog[open]');
  await asks.getByRole('heading', { name: 'Tidy up inside this stack?' }).waitFor();
  assert.deepEqual(await places(), was, 'nothing moves before they say so');
  await asks.getByRole('button', { name: 'Tidy up', exact: true }).click();
  await until(
    'its cards are together',
    () => at('p2'),
    (p) => p.x < 720 && p.y < 1500,
  );
  const now = await places();
  assert.deepEqual(
    now.filter((x) => !x.startsWith('p2')),
    was.filter((x) => !x.startsWith('p2')),
    'and nothing else moved',
  );
  await page.keyboard.press('Control+z');
  await until('undone', places, (x) => x.join() === was.join());

  for (const id of ['one', 'two'])
    await card(page, id)
      .locator('.pane-bar')
      .click({ modifiers: ['Shift'], position: { x: 60, y: 12 } });
  await page.keyboard.press('Control+g');
  await until(
    'stacked, and together',
    () => at('two'),
    (p) => p.folder && p.x < 720 && p.y < 720,
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await until('one undo takes it all back', places, (x) => x.join() === was.join());

  await card(page, 'pile')
    .locator('.pane-bar')
    .click({ button: 'right', force: true, position: { x: 30, y: 12 } });
  await page.getByRole('menuitem', { name: /^Take the stack apart/ }).click();
  await until(
    'taken apart, its cards stay',
    async () => (await saved('far')).layout.panes,
    (all) => !all.some((p) => p.id === 'pile' || p.folder) && all.length === 5,
  );
  assert.deepEqual(errors, []);
});

test('X-ray points at a card without working it, and ends (agents/xraying.js)', async (t) => {
  const { page, errors, saved } = await openDesk(t, [MESS]);
  await adds(page, '**/desk/api/state*', () => ({ ai: true }));
  await page.reload();
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const on = () => page.evaluate(() => document.body.classList.contains('xraying'));
  await page.locator('.board-xray').click();
  await until('it’s on', on, (x) => x);
  await page.locator('.xray').first().waitFor();
  const { x, y } = await middle(card(page, 'one').locator('.pane-bar'));
  await page.mouse.click(x, y);
  await until(
    'the card is pointed at',
    () => card(page, 'one').getAttribute('class'),
    (c) => /\bxray-on\b/.test(c),
  );
  const value = (await saved('mess')).layout.panes.find((p) => p.id === 'one').value;
  await card(page, 'one')
    .locator('.pane-body')
    .click({ position: { x: 200, y: 60 }, force: true });
  assert.equal((await saved('mess')).layout.panes.find((p) => p.id === 'one').value, value, 'a press doesn’t work it');
  await page.locator('.board-xray').click();
  await until('it’s off', on, (x) => !x);
  assert.equal(await page.locator('.pane.xray-on').count(), 0);
  assert.deepEqual(errors, []);
});

test('an agent’s tour shows a card on another board, and a press takes over (agents/touring.js)', async (t) => {
  const { page, errors } = await openDesk(t, [
    MESS,
    ['far', 'Far', { panes: [slider('there', 4000, 3000)], cables: [] }],
  ]);
  const steps = [{ n: 1, board: 'far', cards: ['there'], near: [], caption: 'Look here' }];
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const told = [];
  await page.route('**/desk/api/tour', (route) => {
    told.push(route.request().postDataJSON().what);
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/desk/api/tour/next', async (route) => {
    const step = steps.shift();
    if (!step)
      await new Promise((r) => {
        setTimeout(r, 1500);
      });
    if (route.request().postDataJSON().done) told.push(route.request().postDataJSON().done.said);
    await route.fulfill({ json: step ? { step } : {} }).catch(() => {}); // the test may be over
  });
  await adds(page, '**/desk/api/changes*', () => ({ tour: { id: 't-1', about: 'a card' } }));
  const allow = page.getByRole('button', { name: 'Allow' });
  await allow.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1000); // it takes no press right after it appears
  await allow.click();
  await until(
    'it’s marked',
    () => page.locator('.pane[data-id="there"].toured').count(),
    (n) => n === 1,
  );
  await until(
    'and in the middle of the view',
    async () => {
      const at = await middle(card(page, 'there')),
        view = await middle(page.locator('.stage'));
      return Math.hypot(at.x - view.x, at.y - view.y);
    },
    (d) => d < 120,
  );
  await until(
    'and the server hears so',
    async () => told.join(),
    (x) => x === 'allow,shown',
  );
  await page.mouse.click(300, 500);
  await page.getByText('You have the view').waitFor();
  assert.deepEqual(told, ['allow', 'shown', 'pause']);
  assert.equal(await page.locator('.toured').count(), 0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  assert.deepEqual(errors, []);
});

test('the zoom bar opens under a mouse, and a bar at the bottom stays clear of it (boards/bars.js)', async (t) => {
  const { page, errors } = await openDesk(t, [MESS]);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const zoom = page.locator('.zoom').first(),
    open = async () => /\bopen\b/.test(await zoom.getAttribute('class'));
  assert.equal(await open(), false);
  await zoom.hover();
  await until('it opens', open, (x) => x);
  await page.mouse.move(700, 200);
  await until('and folds', open, (x) => !x);
  for (const id of ['one', 'hue'])
    await card(page, id)
      .locator('.pane-bar .title')
      .click({ modifiers: ['Shift'], force: true });
  const bar = page.locator('.picked:visible').first();
  await bar.waitFor();
  for (const width of [1440, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await until(
      `nothing overlaps at ${width}`,
      async () => {
        const [a, b] = [await bar.boundingBox(), await zoom.boundingBox()];
        return (
          a && b && (a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
        );
      },
      (x) => x,
    );
  }
  assert.deepEqual(errors, []);
});

/** Right-click something and press a line of its menu, or lines one after another. */
async function pick(page, at, ...lines) {
  await at.click({ button: 'right', force: true });
  for (const name of lines) await page.getByRole('menuitem', { name }).last().click();
}
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
const ids = async (saved, id) => (await saved(id)).layout.panes.map((p) => p.id);
const TWO = [MESS, ['other', 'Other', { panes: [slider('there', 0, 0)], cables: [] }]];

test('a card’s menu duplicates it and moves it to another board (boards/menus.js, boards/passing.js)', async (t) => {
  const { page, errors, saved } = await openDesk(t, TWO);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  await pick(page, title(page, 'one'), 'Duplicate');
  await until(
    'there are four',
    () => ids(saved, 'mess'),
    (all) => all.length === 4,
  );
  await pick(page, title(page, 'one'), 'Move', 'To another board', 'Other');
  await until(
    'it left',
    () => ids(saved, 'mess'),
    (all) => all.length === 3 && !all.includes('one'),
  );
  await until(
    'and is there',
    () => ids(saved, 'other'),
    (all) => all.length === 2,
  );
  assert.deepEqual(errors, []);
});

test('a card can be frozen and woken (cards/freezing.js)', async (t) => {
  const { page, errors, saved } = await openDesk(t, TWO);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const frozen = async () => !!(await saved('mess')).layout.panes.find((p) => p.id === 'hue').frozen;
  await pick(page, title(page, 'hue'), /^Freeze/);
  await until('it’s frozen', frozen, (x) => x);
  await pick(page, title(page, 'hue'), /^Unfreeze/);
  await until('and awake', frozen, (x) => !x);
  assert.deepEqual(errors, []);
});

test('the + panel puts a card on the board (cards/adding.js)', async (t) => {
  const { page, errors, saved } = await openDesk(t, TWO);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page
    .locator('.panel')
    .getByRole('button', { name: /^Slider/ })
    .first()
    .click();
  await until(
    'there are four',
    () => ids(saved, 'mess'),
    (all) => all.length === 4,
  );
  assert.equal(await page.locator('.panel').isVisible(), false);
  assert.deepEqual(errors, []);
});

test('a new board gets a name, and can be deleted (boards/keeping.js)', async (t) => {
  const { page, base, errors } = await openDesk(t, TWO);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  const names = async () => (await (await page.request.get(`${base}/desk/api/state`)).json()).boards.map((b) => b.name);
  await page.getByRole('button', { name: 'New board' }).first().click();
  const name = page.getByRole('textbox', { name: 'Board name' });
  await name.fill('Fresh');
  await name.press('Enter');
  await until('it has its name', names, (all) => all.includes('Fresh'));
  await page.getByRole('button', { name: /^Delete the board Fresh/ }).click();
  await page.getByRole('button', { name: 'Delete board', exact: true }).click();
  await until('it’s gone', names, (all) => !all.includes('Fresh') && all.includes('Mess'));
  assert.deepEqual(errors, []);
});

test('an address opens a board at its card, or a window (boards/addresses.js)', async (t) => {
  const { page, base, errors } = await openDesk(t, TWO);
  await page.goto(`${base}/?card=there`);
  await card(page, 'there').waitFor();
  assert.equal(await page.locator('.tabs [aria-current="page"]').first().getAttribute('data-board'), 'other');
  await page.goto(`${base}/?settings=boards`);
  await page.locator('dialog[open], .settings').first().waitFor();
  assert.deepEqual(errors, []);
});

test('a card’s chat opens beside it (agents/chats.js)', async (t) => {
  const { page, errors } = await openDesk(t, TWO);
  await tab(page, 'mess').click();
  await card(page, 'hue').waitFor();
  await card(page, 'hue').locator('[data-act="talk"]').click();
  await page.locator('.leaf .chat-field').first().waitFor();
  assert.deepEqual(errors, []);
});

test('a board that an agent sent is looked at, and added or not (agents/ais.js, boards/boardfile.js)', async (t) => {
  const { page, errors, agent } = await openDesk(t, [MESS], { ai: true }),
    file = (name) => ({
      format: 'hetu-board',
      version: 3,
      about: 'Two sliders.',
      code: [],
      boards: [
        {
          id: 'b1',
          name,
          cords: [],
          cards: [1, 2].map((n) => ({ id: `c${n}`, kind: 'slider', x: n * 400, y: 0, w: 336, h: 168 })),
        },
      ],
    }),
    send = (name) => agent('board_send', { file: file(name) });
  const first = await send('First');
  assert.equal(first.waiting, true, JSON.stringify(first));
  await page.locator('.who-face.ask').click();
  await page.getByText('It sent you a board').waitFor();
  await page.waitForTimeout(700); // a press right after it came isn't taken
  await page.getByRole('button', { name: 'Look at it' }).click();
  const shown = page.locator('dialog[open]');
  await shown.getByText('Sent by “Claude”, one of your AIs').waitFor();
  await shown.getByText('It says: “Two sliders.”').waitFor();
  assert.equal(await page.locator('.tab', { hasText: 'First' }).count(), 0);
  await page.waitForTimeout(700); // nor one right after the window opened
  await shown.getByRole('button', { name: 'Add this board' }).click();
  await page.locator('.tab', { hasText: 'First' }).first().waitFor();
  assert.equal((await agent('board_send', { sent: first.sent })).is, 'added');

  const second = await send('Second');
  await page.locator('.who-face.ask').click();
  await page.getByText('It sent you a board').waitFor();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'No thanks' }).click();
  await until(
    'it went',
    () => page.getByText('It sent you a board').count(),
    (n) => !n,
  );
  assert.equal((await agent('board_send', { sent: second.sent })).is, 'not wanted');
  assert.equal(await page.locator('.tab', { hasText: 'Second' }).count(), 0);
  assert.deepEqual(errors, []);
});

test('an agent asks for something it was refused, and a yes lets it do that once (agents/ais.js)', async (t) => {
  const { page, errors, agent } = await openDesk(t, [MESS], { ai: true }),
    call = ['board_remove_card', { board: 'mess', card: 'one' }];
  await tab(page, 'mess').click();
  await card(page, 'one').waitFor();
  const refusal = /refusal "([\w-]+)"/.exec((await agent(...call)).message)[1];
  assert.equal((await agent('access_ask', { refusal, why: 'It’s there twice' })).waiting, true);
  await page.locator('.who-face.ask').click();
  await page.getByText('Take “Slider” off “Mess”?').waitFor();
  await page.getByText('It says why: “It’s there twice”').waitFor();
  assert.ok((await agent(...call)).message, 'nothing before the yes');
  await page.waitForTimeout(700); // a press right after it came isn't taken
  await page.getByRole('button', { name: 'Allow once' }).click();
  await page.getByText('Allowed once').waitFor();
  assert.equal((await agent(...call)).removed, 'one');
  await until(
    'it’s off the open board',
    () => card(page, 'one').count(),
    (n) => !n,
    15_000,
  );
  assert.deepEqual(errors, []);
});
