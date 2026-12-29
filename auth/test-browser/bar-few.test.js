// The rows at the side bar's foot folded into one row of icons (desk/boards/bar-few.js): each icon does what its row does, and it stays so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ME, openDesk } from './open.js';
import { until } from './use.js';

const BOARDS = Array.from({ length: 14 }, (_, i) => [
  `b${i}`,
  `Board ${i}`,
  { panes: [{ id: `s${i}`, app: 'slider', value: 0.2, x: 0, y: 0, w: 288, h: 168 }] },
]);
const few = (page) => page.evaluate(() => document.querySelector('.bar').className);
const at = (page, what) => page.locator(what).boundingBox();
const icon = (page, name) => page.locator('.bar-few').getByRole('button', { name });

test('the rows fold into icons that do the same, and stay folded on every device', async (t) => {
  const { page, errors, base } = await openDesk(t, BOARDS);
  const turn = page.locator('.few-turn'),
    list = async () => (await at(page, '.tab-list')).height;
  await page.locator('.bar-system').waitFor();
  const was = { list: await list(), turn: await at(page, '.few-turn') };
  await turn.click();
  await until(
    'they fold',
    () => few(page),
    (c) => c === 'bar few',
  );
  assert.deepEqual(await at(page, '.few-turn'), was.turn, 'the arrow stays under the pointer');
  assert.ok((await list()) > was.list + 100, 'the boards get the room');
  for (const row of ['.tab-find', '.tab-new-set', '.bar-system', '.foot-row'])
    assert.equal(await page.locator(`.bar ${row}`).isVisible(), false, row);
  const bar = await at(page, '.bar'),
    side = await at(page, '.bar-narrow');
  assert.ok(side.x + side.width <= was.turn.x + 0.5 && was.turn.x + was.turn.width <= bar.x + bar.width);
  const shown = page.locator('.bar-few > .icon:visible'),
    last = await shown.last().boundingBox();
  assert.equal(await shown.count(), 6, 'with Routines and Waiting');
  assert.ok(last.x + last.width <= side.x + 0.5, 'no icon lies under the narrow bar’s');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/folded.png`, clip: bar });

  await icon(page, 'Find a board').click();
  await page.keyboard.press('Escape');
  await icon(page, 'New board').click();
  await page.getByRole('menuitem', { name: 'New group' }).click();
  assert.equal(await page.locator('.tab-picked').isVisible(), true, 'choosing boards for it still has its row');
  await page.keyboard.press('Escape');
  await icon(page, 'System').click();
  await until(
    'System is open',
    () => icon(page, 'System').getAttribute('aria-current'),
    (x) => x === 'page',
  );
  await icon(page, 'Docs').click();
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await until(
    'the keyboard is back on its icon',
    () => page.evaluate(() => document.activeElement.dataset.icon),
    (x) => x === 'book',
  );

  await until(
    'the account has it',
    async () => (await (await page.request.get(`${base}/desk/api/state`)).json()).settings.folded,
    (f) => f?.foot === true,
  );
  await page.reload();
  await turn.waitFor();
  assert.match(await few(page), /\bfew\b/);

  // Narrow: only the arrow and the way back to a wide bar are left, and System, since it's open.
  await page.locator('.bar-narrow').click();
  await until(
    'it is narrow',
    () => page.evaluate(() => document.body.className),
    (c) => /\bnarrow\b/.test(c),
  );
  assert.equal(await page.locator('.bar-few').isVisible(), false);
  assert.equal(await page.locator('.bar-system').isVisible(), true);
  await page.locator('.tab-list .tab').first().click();
  await until(
    'System leaves',
    () => page.locator('.bar-system').isVisible(),
    (x) => !x,
  );
  await turn.focus();
  await page.keyboard.press('Enter');
  await until('they are back', () => page.locator('.bar-system').isVisible(), Boolean);
  assert.equal(await turn.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(errors, []);
});

test('the shield of a trusted agent folds away too, and the arrow keeps a sign of it', async (t) => {
  let file;
  const { page, errors, base } = await openDesk(t, BOARDS, { seed: (db) => (file = db.location()) });
  const turn = page.locator('.few-turn'),
    shield = page.locator('.trusted:not(.safe-on, .unlocked)'),
    dot = () => turn.evaluate((x) => getComputedStyle(x, '::after').opacity),
    inMenu = async () => {
      await page.locator('.bar-top button').first().click();
      const n = await page.getByRole('menuitem', { name: 'Agents you trust…' }).count();
      await page.keyboard.press('Escape');
      return n;
    };
  await turn.click();
  await until(
    'they fold',
    () => few(page),
    (c) => c === 'bar few',
  );
  assert.equal(await dot(), '0', 'nobody is trusted yet');
  assert.equal(await turn.getAttribute('aria-label'), 'Show these as rows');

  const db = new DatabaseSync(file, { timeout: 5000 }),
    now = Date.now();
  db.prepare(
    "INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program) VALUES (?, 'x', 'hetu', 'y', 'h', ?, 'c-0123456789abcdef', 'Claude')",
  ).run(ME, now + 1e9);
  db.prepare(
    "INSERT INTO desk_trust (id, email, conn, at, used_at) VALUES ('t0000000000000001', ?, 'c-0123456789abcdef', ?, ?)",
  ).run(ME, now, now);
  db.close();
  await page.goto(`${base}/login?rd=/`);
  for (const wide of [true, false]) {
    if (!wide) await page.locator('.bar-narrow').click();
    await until('the dot is there', dot, (o) => o === '1');
    assert.equal(await shield.isVisible(), false);
    assert.equal(await turn.getAttribute('aria-label'), 'Show these as rows. You trust “Claude”');
    assert.equal(await turn.getAttribute('data-own-look'), '', 'a look can’t hide it');
    assert.equal(await inMenu(), 1);
    await turn.click();
    await until('the shield is back', () => shield.isVisible(), Boolean);
    await until('the dot leaves', dot, (o) => o === '0');
    assert.equal(await turn.getAttribute('aria-label'), 'Fold these rows into icons');
    assert.equal(await inMenu(), 0);
    await turn.click();
  }
  assert.deepEqual(errors, []);
});
