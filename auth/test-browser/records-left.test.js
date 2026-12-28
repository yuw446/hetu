// An empty Records card says nothing of what other tables held until it's asked (desk/cards/records.js, src/cards/leftover.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRecords } from '../src/cards/records.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const { SHOTS: shots } = process.env;
const shot = (page, name) =>
  shots ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${name}.png` })) : null;
const table = (id, x = 0, w = 408) => ({ id, app: 'records', x, y: 0, w, h: 384 });
const GONE = [
  ['g1', ['Return library books', 'Water the fern', 'Buy stamps']],
  ['g2', ['A small boat at dawn', 'A bicycle by a wall']],
  ['g3', ['Rice']],
  ['g4', ['Lamp', 'Chair', 'Rug']],
  ['g5', ['Monday', 'Tuesday']],
  ['g6', ['Not for others']],
];

/** A board whose tables had rows, and then was deleted. The last of them was private. */
function seed(db, desk) {
  const records = makeRecords({ db, desk });
  desk.put(ME, 'old', { name: 'Old', layout: { v: 14, panes: GONE.map(([id], i) => table(id, i * 432)), cables: [] } });
  for (const [id, rows] of GONE)
    records.change(ME, id, {
      changes: rows.map((r, i) => ({ put: `r-${i}`, vals: { 'f-name': r }, fresh: true })),
    });
  desk.locks.set(ME, ['g6'], 'private');
  return desk.locks.during(
    () => {},
    () => desk.remove(ME, 'old'),
  );
}

test('rows of deleted tables wait behind a button, and a private table’s say nothing', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [['b', 'B', { camera: { x: 300, y: 90, scale: 1 }, panes: [table('n'), table('slim', 456, 240)], cables: [] }]],
    { seed, viewport: { width: 1400, height: 700 } },
  );
  await tab(page, 'b').click();
  const n = card(page, 'n'),
    ask = n.getByRole('button', { name: 'Rows of deleted tables…' });
  await ask.waitFor();
  await card(page, 'slim').getByRole('button', { name: 'Rows of deleted tables…' }).waitFor();
  assert.doesNotMatch(await n.innerText(), /library|boat|Rice/);
  await shot(page, '1-quiet');
  await ask.click();
  const all = n.locator('.records-closed button:not(.plain)');
  await until(
    'they’re listed',
    () => all.count(),
    (x) => x === GONE.length,
  );
  assert.match(await n.innerText(), /A private table/);
  assert.doesNotMatch(await n.innerText(), /Not for others/);
  await card(page, 'slim').getByRole('button', { name: 'Rows of deleted tables…' }).click();
  await shot(page, '2-listed');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, '3-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await n.getByRole('button', { name: 'Hide these' }).click();
  await until(
    'they’re put away',
    () => n.innerText(),
    (x) => !/library|boat|Rice/.test(x),
  );
  await ask.click();
  await all.filter({ hasText: 'library' }).click();
  await until(
    'its rows are here',
    () => n.locator('.records-rows input').count(),
    (x) => x === 3,
  );
  await shot(page, '4-taken');
  assert.deepEqual(errors, []);
});
