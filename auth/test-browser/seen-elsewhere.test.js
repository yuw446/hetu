// What was seen on one device is seen on the others that are open: the mark of a new board (desk/boards/unopened.js), and a card's problem that was put
// away (desk/boards/notice-log.js). PICS=folder makes pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const BOARDS = [
    ['one', 'One', { panes: [] }],
    ['two', 'Two', { panes: [] }],
  ],
  BREAKS = '<main class="card-root"><p>Breaks</p></main><script>\nnull.width;</script>';
/** Another device: a browser of its own, signed in to the same account. */
async function device(page, base) {
  const context = await page
      .context()
      .browser()
      .newContext({ viewport: { width: 1200, height: 800 } }),
    other = await context.newPage();
  await context.addCookies(await page.context().cookies());
  await other.goto(`${base}/`);
  await tab(other, 'one').waitFor();
  return { other, context };
}
const shot = (page, name) => process.env.PICS && page.screenshot({ path: `${process.env.PICS}/${name}.png` });

test('a board opened on one device loses its mark on another that stays open, also when it was opened without internet', async (t) => {
  const { page, base, agent, errors } = await openDesk(t, BOARDS, { ai: true }),
    { other, context } = await device(page, base),
    make = async (name) => (await agent('board_make', { name })).board.id,
    mark = (p, id) => p.locator(`.tab[data-board="${id}"] .tab-new`).count(),
    both = (id, n) =>
      until(
        `both devices have ${n}`,
        async () => [await mark(page, id), await mark(other, id)].join(),
        (x) => x === `${n},${n}`,
        15_000,
      );
  const id = await make('From Claude');
  await both(id, 1);
  await shot(other, 'new-board-other-device');
  await agent('board_get', { board: id });
  await page.waitForTimeout(5000);
  await both(id, 1); // an agent that reads it doesn't open it
  await tab(page, id).click();
  await both(id, 0);
  await shot(other, 'opened-elsewhere');

  const later = await make('Later');
  await both(later, 1);
  await context.setOffline(true);
  await tab(other, later).click();
  await until(
    'its own mark goes at once',
    () => mark(other, later),
    (n) => n === 0,
  );
  await page.waitForTimeout(1500);
  assert.equal(await mark(page, later), 1, 'nobody could be told yet');
  await context.setOffline(false);
  await both(later, 0);
  await other.reload();
  await tab(other, later).waitFor();
  await both(later, 0);

  // Opened while nothing gets through, and then the page loads again: it's told after that.
  const third = await make('Third');
  await both(third, 1);
  await context.route('**/desk/api/settings', (r) => r.abort());
  await tab(other, third).click();
  await until(
    'its own mark goes',
    () => mark(other, third),
    (n) => n === 0,
  );
  await tab(other, 'one').click();
  await other.goto('about:blank');
  await context.unroute('**/desk/api/settings');
  assert.equal(await mark(page, third), 1);
  await other.goto(`${base}/`);
  await both(third, 0);
  assert.deepEqual(errors, []);
});

test('a problem that was put away on one device goes on the other too, and isn’t there when a third one opens', async (t) => {
  const { page, base, agent } = await openDesk(t, BOARDS, { ai: true }),
    { other } = await device(page, base),
    pill = (p) => p.locator('.wrong-pill'),
    says = async (p) => ((await pill(p).isVisible()) ? (await pill(p).innerText()).replace(/\s+/g, ' ').trim() : ''),
    both = (x, what) =>
      until(
        what,
        async () => `${await says(page)}|${await says(other)}`,
        (y) => y === `${x}|${x}`,
        20_000,
      );
  await tab(page, 'one').click();
  await tab(other, 'one').click();
  for (const name of ['Clock', 'Map']) {
    const r = await agent('artifact_make', { board: 'one', name, about: name, code: BREAKS, inlets: [], outlets: [] });
    assert.ok(r.card, JSON.stringify(r));
  }
  await both('2 things to fix', 'both say so');
  await shot(other, 'problems-other-device');
  await pill(page).click();
  await page.locator('.wrong').getByRole('button', { name: 'Put this away' }).first().click();
  await both('1 thing to fix', 'one is put away on both');
  await page.locator('.wrong').getByRole('button', { name: 'Put away' }).click();
  await both('', 'the other too');
  await shot(other, 'put-away-elsewhere');
  const third = await device(page, base);
  let showed = false;
  for (let i = 0; i < 40; i++) {
    showed ||= await pill(third.other).isVisible();
    await page.waitForTimeout(150);
  }
  assert.equal(showed, false, 'not for a moment either');
});
