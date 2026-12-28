// Performance mode on the open desk (desk/custom/apart.js): custom cards' pages from four addresses, and back to the old way when one doesn't come.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const CODE = `<main class="card-root"><p id="n">0</p></main><script>let n = 0; hetu.on('n', (x) => { document.getElementById('n').textContent = 'got ' + x; }); setInterval(() => hetu.send('n', ++n), 100);</script>`;
/** The desk with five cards that count, the second plugged into the first. */
async function withCards(t) {
  const desk = await openDesk(t, [['one', 'one', { panes: [] }]], { ai: true, apart: true }),
    ids = [];
  for (let i = 0; i < 5; i++) {
    const made = await desk.agent('artifact_make', {
      board: 'one',
      name: `Counter ${i}`,
      about: 'Counts',
      code: CODE,
      inlets: [{ name: 'n', type: 'number', label: 'Number' }],
      outlets: [{ name: 'n', type: 'number', label: 'Count' }],
      ...(i ? { cords: [{ from: ids[0], out: 'n', to: 'this', in: 'n' }] } : {}),
    });
    assert.ok(made.card, JSON.stringify(made));
    ids.push(made.card);
  }
  return { ...desk, ids };
}
const hosts = (page) =>
  page
    .locator('.pane iframe')
    .evaluateAll((all) => all.map((f) => new URL(f.src, location.href).hostname.split('.')[0]).toSorted());
const fresh = async (page) => {
  await page.reload();
  await tab(page, 'one').click();
};

test('the switch spreads the cards over four addresses, and they still hear each other', async (t) => {
  const { page, ids, errors } = await withCards(t);
  await fresh(page);
  await until(
    'five pages',
    () => hosts(page),
    (x) => x.length === 5,
  );
  assert.deepEqual(new Set(await hosts(page)), new Set(['hetu']));
  await page.locator('.mark').click();
  await page.getByRole('menuitem', { name: 'Settings', exact: false }).first().click();
  await page.locator('#set-apart').click();
  await until(
    'it’s on',
    () => page.evaluate(() => localStorage.getItem('hetu-apart')),
    (x) => x === '1',
  );
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/apart.png` });
  assert.deepEqual(new Set(await hosts(page)), new Set(['hetu']), 'what runs isn’t moved');
  await fresh(page);
  await until(
    'five pages',
    () => hosts(page),
    (x) => x.length === 5,
  );
  assert.deepEqual(new Set(await hosts(page)), new Set(['run0', 'run1', 'run2', 'run3']));
  for (const id of ids.slice(1))
    await card(page, id)
      .frameLocator('iframe')
      .locator('#n')
      .getByText(/got \d/)
      .waitFor();
  assert.deepEqual(errors, []);
});

test('a page that doesn’t come opens the old way, once', async (t) => {
  const { page, ids, errors } = await withCards(t);
  await page.evaluate(() => localStorage.setItem('hetu-apart', '1'));
  await page.route(/\/\/run\d\./, (r) => r.abort());
  await fresh(page);
  await until(
    'all the old way',
    () => hosts(page),
    (x) => x.join() === 'hetu,hetu,hetu,hetu,hetu',
    15_000,
  );
  for (const id of ids.slice(1))
    await card(page, id)
      .frameLocator('iframe')
      .locator('#n')
      .getByText(/got \d/)
      .waitFor();
  assert.equal(await page.locator('.pane iframe').count(), 5);
  assert.deepEqual(errors, []);
});

test('safe mode leaves it off', async (t) => {
  const { page, base } = await withCards(t);
  await page.evaluate(() => localStorage.setItem('hetu-apart', '1'));
  await page.goto(`${base}/?safe`);
  await tab(page, 'one').click();
  const go = page.getByRole('button', { name: 'Let it run' }).first();
  await go.waitFor();
  await page.waitForTimeout(1000); // a new question takes no press for a moment
  await go.click();
  await until(
    'one that runs',
    () => hosts(page),
    (x) => x.length > 0,
  );
  assert.deepEqual(new Set(await hosts(page)), new Set(['hetu']));
});
