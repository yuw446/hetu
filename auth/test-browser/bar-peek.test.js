// The narrow side bar that opens by itself (desk/boards/bar-peek.js): by mouse, by a finger's hold and by keyboard, over a board that stays where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ME, openDesk } from './open.js';
import { tab, until } from './use.js';

const BOARDS = Array.from({ length: 14 }, (_, i) => [
  `b${i}`,
  `Board ${i}`,
  { panes: [{ id: `s${i}`, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 }] },
]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const wide = (page) => page.evaluate(() => document.querySelector('.bar').offsetWidth);
const opens = (page) =>
  until(
    'it opens',
    () => wide(page),
    (w) => w === 240,
  );
const folds = (page) =>
  until(
    'it folds',
    () => wide(page),
    (w) => w === 52,
  );
const stands = (page) =>
  page.evaluate(() =>
    ['.stage', '.zoom', '.board-set', '.trail', '.pane'].map(
      (x) => document.querySelector(x).getBoundingClientRect().left,
    ),
  );
/** Where the middle of each icon in the bar is, or of the letters that stand for one (letters.js). */
const icons = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('.bar :is(.tab, .few-turn, .trusted)')]
        .filter((x) => x.getClientRects().length)
        .map((x) => {
          const r = [...x.querySelectorAll('.tab-letters, svg')]
            .find((y) => y.getClientRects().length)
            .getBoundingClientRect();
          return [x.dataset.board || x.className, `${Math.round(r.x + r.width / 2)} ${Math.round(r.y + r.height / 2)}`];
        }),
    ),
  );
const set = (page, base, folded) =>
  page.request.put(`${base}/desk/api/settings`, { data: { folded }, headers: { origin: base } });

test('resting the mouse on it opens it over the board, and it folds after', async (t) => {
  let file;
  const { page, errors, base } = await openDesk(t, BOARDS, { seed: (db) => (file = db.location()) });
  const db = new DatabaseSync(file, { timeout: 5000 }),
    now = Date.now();
  db.prepare(
    "INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program) VALUES (?, 'x', 'hetu', 'y', 'h', ?, 'c-0123456789abcdef', 'Claude')",
  ).run(ME, now + 1e9);
  db.prepare(
    "INSERT INTO desk_trust (id, email, conn, at, used_at) VALUES ('t0000000000000001', ?, 'c-0123456789abcdef', ?, ?)",
  ).run(ME, now, now);
  db.close();
  await set(page, base, { narrow: true });
  await page.reload();
  await page.locator('.trusted:not(.safe-on, .unlocked)').waitFor();
  await folds(page);
  await page.mouse.move(26, 200);
  await wait(700);
  assert.equal(await wide(page), 52, 'it’s off until it’s chosen');
  await page.mouse.move(800, 300);

  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: /Settings/ }).click();
  await page.getByLabel('Side bar opens on hover', { exact: true }).click();
  await page.keyboard.press('Escape');
  await until(
    'the account has it',
    async () => (await (await page.request.get(`${base}/desk/api/state`)).json()).settings.folded.peek,
    Boolean,
  );
  await page.mouse.move(800, 300);
  await tab(page, 'b1').click();
  await page.mouse.move(800, 300);
  await folds(page);
  await wait(600); // the cards have come in
  for (const foot of [false, true]) {
    if (foot) {
      await page.locator('.few-turn').click();
      await page.mouse.move(800, 300);
      await until(
        'the rows are away',
        () => page.locator('.bar').getAttribute('class'),
        (c) => c === 'bar few',
      );
      await folds(page);
    }
    const was = { stands: await stands(page), icons: await icons(page) };
    await page.mouse.move(26, 200);
    await opens(page);
    await until(
      'it stands still',
      () => page.evaluate(() => document.body.className),
      (c) => !/unfolding/.test(c),
    );
    assert.deepEqual(await stands(page), was.stands, 'the board stays');
    const now = await icons(page);
    for (const [k, at] of Object.entries(was.icons)) assert.equal(now[k], at, `${k} stays under the mouse`);
    await page.mouse.move(800, 300);
    await folds(page);
    assert.deepEqual(await stands(page), was.stands);
  }

  // Passing by does nothing.
  await page.mouse.move(26, 200);
  await wait(60);
  await page.mouse.move(800, 300);
  await wait(500);
  assert.equal(await wide(page), 52);

  // A menu that was opened in it keeps it, and so does a name being typed.
  await page.mouse.move(26, 200);
  await opens(page);
  await tab(page, 'b2').click({ button: 'right' });
  await page.locator('.ctx').waitFor();
  await page.mouse.move(800, 600);
  await wait(700);
  assert.equal(await wide(page), 240, 'the menu keeps it');
  await page.keyboard.press('Escape');
  await folds(page);
  await page.mouse.move(26, 200);
  await opens(page);
  await tab(page, 'b2').dblclick();
  await page.locator('.tab-input').waitFor();
  await page.mouse.move(800, 600);
  await wait(700);
  assert.equal(await wide(page), 240, 'typing keeps it');
  await page.keyboard.press('Escape');
  await folds(page);

  // A board dragged out of it and let go.
  await page.mouse.move(26, 200);
  await opens(page);
  const from = await tab(page, 'b3').boundingBox();
  await page.mouse.move(from.x + 60, from.y + 14);
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 6 });
  await wait(700);
  assert.equal(await wide(page), 240, 'a drag keeps it');
  await page.mouse.up();
  await folds(page);

  // "Keep open" makes it the wide bar, and the board gives it room.
  await page.mouse.move(26, 200);
  await opens(page);
  await page.getByText('Keep open').click();
  await page.mouse.move(800, 300);
  await wait(700);
  assert.equal(await wide(page), 240);
  assert.equal((await stands(page))[0], 240);
  assert.doesNotMatch(await page.evaluate(() => document.body.className), /peeking|narrow/);
  await page.locator('.bar-narrow').click();
  await page.mouse.move(800, 300);
  await folds(page);

  // Its edge pulled in from there.
  await page.mouse.move(26, 200);
  await opens(page);
  await page.mouse.move(240, 500);
  await page.mouse.down();
  await page.mouse.move(90, 500, { steps: 5 });
  await page.mouse.up();
  await folds(page);
  await wait(500);
  assert.equal(await wide(page), 52);
  assert.deepEqual(errors, []);
});

test('the keyboard opens it, and leaving or Escape folds it', async (t) => {
  const { page, errors, base } = await openDesk(t, BOARDS);
  await set(page, base, { narrow: true, peek: true });
  await page.reload();
  await page.locator('.few-turn').waitFor();
  await folds(page);
  await page.keyboard.press('Tab');
  await page.locator('.mark').focus();
  await opens(page);
  await page.keyboard.press('Tab');
  await wait(600);
  assert.equal(await wide(page), 240, 'it stays while the keyboard is in it');
  await page.keyboard.press('Escape');
  await folds(page);
  await page.keyboard.press('Tab');
  await opens(page);
  await page.evaluate(() => document.activeElement.blur());
  await folds(page);
  assert.deepEqual(errors, []);
});

test('a finger holds it to open it, and a touch elsewhere or a board folds it', async (t) => {
  const { base, browser } = await openDesk(t, BOARDS);
  const page = await (
      await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })
    ).newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  await page.goto(`${base}/login?rd=/`);
  await set(page, base, { narrow: true, peek: true });
  await page.reload();
  await page.locator('.few-turn').waitFor();
  await folds(page);
  const cdp = await page.context().newCDPSession(page),
    touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints }),
    current = () => page.locator('.tab[aria-current="page"]').getAttribute('data-board'),
    hold = async (id, ms = 500) => {
      const r = await tab(page, id).boundingBox(),
        at = { x: r.x + 18, y: r.y + r.height / 2 };
      await touch('touchStart', at);
      await wait(ms);
      await touch('touchEnd');
    };
  // A tap in the narrow bar opens the board, as ever.
  await tab(page, 'b1').tap();
  await until('b1 is open', current, (id) => id === 'b1');
  await wait(500);
  assert.equal(await wide(page), 52);
  const was = await stands(page);
  await hold('b4', 900);
  await wait(200);
  await opens(page);
  assert.equal(await current(), 'b1', 'the hold itself presses nothing');
  assert.equal(await page.locator('.ctx').count(), 0);
  await wait(600);
  assert.equal(await wide(page), 240, 'it stays after the finger is lifted');
  assert.deepEqual(await stands(page), was);
  await page.touchscreen.tap(800, 600);
  await folds(page);
  await hold('b4');
  await opens(page);
  await tab(page, 'b5').tap();
  await until('b5 is open', current, (id) => id === 'b5');
  await folds(page);
  // In the open bar a hold is what it was: the board's menu.
  await hold('b4');
  await opens(page);
  await hold('b6');
  await page.locator('.ctx').waitFor();
  assert.deepEqual(errors, []);
});
