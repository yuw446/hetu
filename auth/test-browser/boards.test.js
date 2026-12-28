// The fourth round of parts taken out of desk.js, each used on a desk in a real browser: tabs, saving, boards in the background and as cards, play
// mode, the library, and what's in a card's frame. The rounds before are in parts.test.js, cords.test.js and desk-parts.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const MAIN = ['first', 'First', { panes: [slider('one', 0, 0), slider('two', 0, 240)] }];
const OTHER = ['other', 'Other', { panes: [slider('there', 0, 0)] }];
const title = (page, id) => card(page, id).locator('.pane-bar .title').first();
async function opened(t, boards = [MAIN, OTHER]) {
  const got = await openDesk(t, boards);
  await tab(got.page, boards[0][0]).click();
  await card(got.page, boards[0][2].panes[0].id).waitFor();
  await got.page.waitForTimeout(500); // the board has come in
  return { ...got, layout: async () => (await got.saved(boards[0][0])).layout };
}
const line = (page, name) => page.locator('.ctx [role^="menuitem"]').filter({ hasText: name }).last().click(); // one that's ticked has a role of its own
async function pick(page, at, ...lines) {
  await at.click({ button: 'right', force: true });
  for (const name of lines) await line(page, name);
}
/** Answer the desk's own request for its state with something added, and open the desk again. */
async function withState(page, more) {
  await page.route('**/desk/api/state*', async (route) => {
    const r = await route.fetch(),
      state = await r.json();
    await route.fulfill({ response: r, json: { ...state, ...more(state) } });
  });
  await page.reload();
}

test('boards go into a group, which has a name and keeps them (boards/tabbing.js)', async (t) => {
  const { page, errors } = await opened(t);
  await pick(page, tab(page, 'first'), 'Group', 'New group…');
  const name = page.locator('.tabs input, dialog[open] input').first();
  await name.fill('Mine');
  await name.press('Enter');
  const there = () => page.locator('.tabs, .side').getByText('Mine').count();
  await until('it’s there', there, (n) => n > 0);
  await page.waitForTimeout(800);
  await page.reload();
  await until('and after a reload', there, (n) => n > 0);
  assert.deepEqual(errors, []);
});

test('a change made on another device comes in, beside one made here (boards/syncing.js)', async (t) => {
  const { page, base, errors, saved } = await opened(t);
  const context = await page
      .context()
      .browser()
      .newContext({ viewport: { width: 1440, height: 900 } }),
    other = await context.newPage();
  await other.goto(`${base}/login?rd=/`);
  await tab(other, 'first').click();
  await card(other, 'two').waitFor();
  await other.waitForTimeout(500);
  const from = await middle(title(other, 'two')),
    was = (await saved('first')).layout.panes.find((p) => p.id === 'two').y,
    here = (await card(page, 'two').boundingBox()).y;
  await drag(other, from, { x: from.x + 300, y: from.y + 200 });
  await until(
    'it’s saved',
    () => saved('first'),
    (b) => b.layout.panes.find((p) => p.id === 'two').y > was,
  );
  await until(
    'and comes in',
    async () => (await card(page, 'two').boundingBox()).y,
    (y) => y > here + 50,
    40_000,
  );
  assert.deepEqual(errors, []);
});

test('a board marked so goes on in the background, and its switch says so, after a reload and in another tab too (boards/behind.js)', async (t) => {
  const { page, base, errors, agent } = await openDesk(t, [['first', 'First', { panes: [] }], OTHER], { ai: true }),
    runs = page.locator('.shelf-runs [data-top=first]');
  const own = await agent('artifact_make', {
    board: 'first',
    name: 'Own',
    about: 'Runs',
    code: '<main class="card-root"><p>here</p></main><script>window.x = 1;</script>',
  });
  assert.ok(own.card, JSON.stringify(own));
  const inside = card(page, own.card).frameLocator('iframe').getByText('here');
  await page.reload();
  /** What the switch in the board's menu says, before a press on it and after. */
  const look = async (on, { press = false } = {}) => {
    await pick(on, tab(on, 'first'), 'Settings');
    const turn = on.getByRole('menuitemcheckbox', { name: 'Run in background' }),
      says = [await turn.getAttribute('aria-checked')];
    assert.equal(await turn.locator('.ctx-switch').isVisible(), true);
    if (press) {
      await turn.click();
      says.push(await turn.getAttribute('aria-checked'));
    }
    if (press && process.env.PICTURES) {
      await on.waitForTimeout(400); // the switch fades
      await on.screenshot({ path: `${process.env.PICTURES}/switch-${says[1]}.png` });
    }
    await on.keyboard.press('Escape');
    return says.join(' ');
  };
  await tab(page, 'first').click();
  await inside.waitFor();
  assert.equal(await look(page, { press: true }), 'false true');
  await page.reload();
  await inside.waitFor();
  assert.equal(await look(page), 'true', 'after a reload');
  assert.equal(await runs.isVisible(), true, 'the open one that will go on is there already');
  await tab(page, 'other').click();
  await runs.getByRole('button', { name: 'Stop First' }).waitFor();
  const second = await page.context().newPage();
  await second.goto(base);
  await tab(second, 'first').waitFor();
  assert.equal(await look(second, { press: true }), 'true false', 'in another tab');
  await until(
    'it stops in the first tab',
    () => runs.isVisible(),
    (x) => !x,
  );
  await page.bringToFront();
  assert.equal(await look(page, { press: true }), 'false true');
  assert.equal(await look(page, { press: true }), 'true false', 'and off again');
  assert.deepEqual(errors, []);
});

test('in play mode a card can’t be moved, and it can when that ends (boards/playing.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  const x = async () => (await layout()).panes.find((p) => p.id === 'two').x,
    fixed = () => page.locator('.stage.fixed').count(),
    move = async () => {
      const from = await middle(title(page, 'two'));
      await drag(page, from, { x: from.x + 300, y: from.y + 120 });
      await page.waitForTimeout(1500);
    };
  await pick(page, tab(page, 'first'), 'Play mode');
  await until('it’s locked', fixed, (n) => n === 1);
  await move();
  assert.equal(await x(), 0, 'nothing moved');
  await pick(page, tab(page, 'first'), 'Edit the board');
  await until('it’s open', fixed, (n) => n === 0);
  await page.keyboard.press('0');
  await page.waitForTimeout(500);
  await move();
  assert.ok((await x()) > 0, 'and now it did');
  assert.deepEqual(errors, []);
});

test('a card goes into the library, and from there on a board (cards/shelving.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  await pick(page, title(page, 'one'), 'More', 'Save to library…');
  const window = page.locator('dialog[open]');
  await window.locator('input').first().fill('My slider');
  await window.locator('input').first().press('Enter');
  await until(
    'it closes',
    () => window.count(),
    (n) => n === 0,
  );
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page
    .locator('.panel')
    .getByRole('button', { name: /^My slider/ })
    .first()
    .click();
  await until('there are three', layout, (l) => l.panes.length === 3);
  assert.deepEqual(errors, []);
});

test('a new card lands beside the other cards, not on them (cards/placing.js, cards/frames.js)', async (t) => {
  const { page, errors, layout } = await opened(t);
  await page.getByRole('button', { name: 'Open an app on this board' }).click();
  await page
    .locator('.panel')
    .getByRole('button', { name: /^Timer/ })
    .first()
    .click();
  const { panes } = await until('there are three', layout, (l) => l.panes.length === 3);
  const made = panes.find((p) => p.app === 'timer');
  for (const p of panes.filter((q) => q !== made))
    assert.ok(made.x >= p.x + p.w || p.x >= made.x + made.w || made.y >= p.y + p.h || p.y >= made.y + made.h);
  await card(page, made.id).locator('.card-root').waitFor();
  assert.deepEqual(errors, []);
});

test('a card says how to use it, and can be marked as sensitive (cards/guarding.js)', async (t) => {
  const { page, errors } = await opened(t);
  await card(page, 'one').locator('[data-act="howto"]').click();
  await page.locator('.leaf').first().waitFor();
  await page.keyboard.press('Escape');
  const asked = page.waitForRequest((r) => /sensitive/.test(r.url()) && r.method() !== 'GET');
  await pick(page, title(page, 'one'), 'More', 'What AIs may do', 'Only read it (Locked)');
  await asked; // the server marks it, or wants to know first that it's their
  assert.deepEqual(errors, []);
});

test('making a card private first says which others that closes (cards/private-ask.js)', async (t) => {
  const at = (id, x) => ({ id, app: 'ai', title: id, x, y: 0, w: 336, h: 264 });
  const { page, errors } = await opened(t, [
    [
      'first',
      'First',
      { panes: [at('one', 0), at('two', 456)], cables: [{ from: 'one', out: 'text', to: 'two', in: 'text' }] },
    ],
    OTHER,
  ]);
  await pick(page, title(page, 'one'), 'More', 'What AIs may do', 'Neither (Private)');
  const ask = page.locator('dialog[open]');
  await ask.waitFor(); // the list is read at once, so the window has to be there
  assert.deepEqual(await ask.locator('li').allTextContents(), ['two']);
  let sent = 0;
  page.on('request', (r) => {
    if (/sensitive$/.test(r.url()) && r.method() === 'PUT') sent++;
  });
  await ask.getByText('Go back').click();
  await page.waitForTimeout(300);
  assert.equal(sent, 0, 'nothing is marked without the press');
  assert.deepEqual(errors, []);
});

test('a board that’s a card is gone into, and left again (boards/nesting.js)', async (t) => {
  const outer = [
    'outer',
    'Outer',
    { panes: [{ id: 'in', app: 'folder', board: 'other', title: 'Other', x: 0, y: 0, w: 480, h: 384 }] },
  ];
  const { page, errors } = await opened(t, [outer, OTHER]);
  await card(page, 'in').getByRole('button', { name: 'Go to the cards in it' }).first().click();
  await page.locator('.trail:visible').first().waitFor();
  assert.match(await page.locator('.trail:visible').first().textContent(), /Outer.*Other/s);
  await page.locator('.trail:visible').getByText('Outer').first().click();
  await until(
    'back',
    () => page.locator('.trail:visible').count(),
    (n) => n === 0,
  );
  assert.deepEqual(errors, []);
});

test('far away the cards are shapes, and near again they’re cards (boards/distance.js)', async (t) => {
  const { page, errors } = await opened(t);
  const far = () => page.locator('.stage.far-off').count();
  assert.equal(await far(), 0);
  await page.mouse.move(700, 600);
  for (let i = 0; i < 5; i++) await page.keyboard.press('-');
  await until('they’re shapes', far, (n) => n === 1);
  for (let i = 0; i < 5; i++) await page.keyboard.press('+');
  await until('and cards', far, (n) => n === 0);
  assert.deepEqual(errors, []);
});

test('a pinch that wavers where the cards become shapes doesn’t flip between the two (boards/far.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.mouse.move(700, 600);
  await page.evaluate(() => {
    const stage = document.querySelector('.stage');
    window.flips = 0;
    let was = stage.classList.contains('far-off');
    new MutationObserver(() => {
      const now = stage.classList.contains('far-off');
      if (now !== was) window.flips++;
      was = now;
    }).observe(stage, { attributeFilter: ['class'] });
  });
  const pinch = (by) =>
    page.evaluate((deltaY) => {
      const stage = document.querySelector('.stage');
      stage.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: 700, clientY: 600 }),
      );
      return new Promise((r) => {
        requestAnimationFrame(() => r(parseInt(document.querySelector('.zoom-text').textContent, 10)));
      });
    }, by);
  const at = await pinch(0);
  assert.equal(await pinch(100 * Math.log(at / 41)), 41);
  for (let i = 0; i < 6; i++) await pinch(i % 2 ? -10 : 10);
  assert.equal(await page.evaluate(() => window.flips), 0, 'about 37% to 41%, and cards all along');
  await pinch(30);
  await until(
    'further out they’re shapes, and only those are seen',
    () => page.evaluate(() => getComputedStyle(document.querySelector('.world')).opacity),
    (o) => o === '0',
  );
  for (let i = 0; i < 6; i++) await pinch(i % 2 ? 10 : -10);
  assert.equal(await page.evaluate(() => window.flips), 1, 'and they stay that');
  assert.deepEqual(errors, []);
});

test('a card fills the window, and goes back (boards/focusing.js)', async (t) => {
  const { page, errors } = await opened(t);
  const wide = async () => (await card(page, 'one').boundingBox()).width;
  const was = await wide();
  await card(page, 'one').locator('[data-act="focus"]').click();
  await until('it fills it', wide, (w) => w > 1000);
  await page.keyboard.press('Escape');
  await until('and is back', wide, (w) => Math.abs(w - was) < 2);
  assert.deepEqual(errors, []);
});

test('a board made of a repo says when the repo has newer code (repos/moving-on.js)', async (t) => {
  const { page, errors } = await opened(t);
  await page.route('**/desk/api/boards/first/repo*', (route) =>
    route.fulfill({ json: { behind: true, repo: 'someone/their-app' } }),
  );
  await withState(page, (s) => ({
    settings: { ...s.settings, canDev: true },
    boards: s.boards.map((b) =>
      b.id !== 'first'
        ? b
        : {
            ...b,
            layout: {
              ...b.layout,
              panes: [
                ...b.layout.panes,
                { id: 'part', app: 'part', part: 'x1', title: 'Part', x: 480, y: 0, w: 384, h: 288 },
              ],
            },
          },
    ),
  }));
  const news = page.getByText('their-app has newer code than this board');
  await news.waitFor();
  await page.getByRole('button', { name: 'Not now' }).click();
  await until(
    'it goes',
    () => news.isVisible(),
    (x) => !x,
  );
  assert.deepEqual(errors, []);
});
