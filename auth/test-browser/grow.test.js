// A full board asks whether to hold more cards (desk/boards/growing.js), used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const cards = (n, at = 'p') =>
  Array.from({ length: n }, (_, i) => ({
    id: `${at}-${i}`,
    app: 'slider',
    x: (i % 8) * 312,
    y: Math.floor(i / 8) * 168,
    w: 288,
    h: 144,
  }));
const count = async (saved, id) => (await saved(id)).layout.panes.length;

async function desk(t, more = {}) {
  const got = await openDesk(
    t,
    [
      ['full', 'System design', { panes: cards(40) }],
      ['small', 'Small', { panes: cards(3, 's') }],
    ],
    more,
  );
  const { page } = got;
  await tab(page, 'full').click();
  await card(page, 'p-0').waitFor();
  const add = async (x = 900) => {
    await page.mouse.move(x, 800);
    await page.keyboard.press('a');
    await page.getByRole('menu', { name: 'Make a card here' }).getByRole('menuitem').first().click();
  };
  return {
    ...got,
    add,
    ask: page.locator('dialog.grow'),
    shot: async (name) => PICS && (await page.waitForTimeout(400), page.screenshot({ path: `${PICS}/${name}.png` })),
  };
}

test('a full board asks first: Not now adds nothing, a yes adds the card and stays', async (t) => {
  const { page, saved, errors, add, ask, shot } = await desk(t);
  await add();
  await ask.getByText('This board is full').waitFor();
  await ask.getByText('“System design” holds 40 cards. Let it hold 80?').waitFor();
  await shot('question-light');
  if (PICS) {
    await page.evaluate(() => (document.documentElement.dataset.scheme = 'dark'));
    await shot('question-dark');
    await page.setViewportSize({ width: 390, height: 780 });
    await shot('question-phone-width');
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await ask.getByRole('button', { name: 'Not now' }).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.pane[data-id]').count(), 40);
  await add();
  await page.keyboard.press('Escape');
  await ask.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.pane[data-id]').count(), 40);
  await add();
  await ask.getByRole('button', { name: 'Hold 80 cards' }).click();
  await until(
    '41 are saved',
    () => count(saved, 'full'),
    (n) => n === 41,
  );
  assert.equal((await saved('full')).layout.most, 80);
  await add(480);
  await until(
    '42 are saved',
    () => count(saved, 'full'),
    (n) => n === 42,
  );
  assert.equal(await ask.count(), 0);
  await page.reload();
  await until(
    'all are there',
    () => page.locator('.pane[data-id]').count(),
    (n) => n === 42,
  );
  assert.deepEqual(errors, []);
});

test('a card moved to a full board asks for room there', async (t) => {
  const { page, saved, errors, ask } = await desk(t);
  await tab(page, 'small').click();
  const name = card(page, 's-0').locator('.pane-bar');
  await name.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
  await page.getByRole('menuitem', { name: 'To another board' }).click();
  await page.getByRole('menuitem', { name: /System design/ }).click();
  await ask.getByText('“System design” holds 40 cards').waitFor();
  assert.equal(await count(saved, 'small'), 3);
  await ask.getByRole('button', { name: 'Hold 80 cards' }).click();
  await until(
    'it moved',
    async () => [await count(saved, 'full'), await count(saved, 'small')].join(),
    (x) => x === '41,2',
  );
  assert.deepEqual(errors, []);
});

test('an agent’s question waits among the AIs, and the open board has the room after a yes', async (t) => {
  const { page, saved, errors, agent, add, ask, shot } = await desk(t, { ai: true }),
    call = () => agent('board_add_card', { board: 'full', kind: 'slider' });
  const no = await call();
  assert.match(no.message, /is full: it holds 40 cards/);
  await agent('access_ask', {
    refusal: /refusal "([\w-]+)"/.exec(no.message)[1],
    why: 'One more drawing, about sign-in',
  });
  await page.locator('.who button:visible').last().click({ force: true });
  await page.getByText('Let “System design” hold 80 cards?').waitFor();
  await page.waitForTimeout(1000);
  await shot('agent-asks');
  await page.getByRole('button', { name: 'Hold 80 cards' }).click();
  await until(
    'there’s room',
    async () => (await saved('full')).layout.most,
    (n) => n === 80,
  );
  assert.ok((await call()).card);
  await until(
    'the open board shows it',
    () => page.locator('.pane[data-id]').count(),
    (n) => n === 41,
  );
  await page.keyboard.press('Escape');
  await add();
  await until(
    'hers too, unasked',
    () => count(saved, 'full'),
    (n) => n === 42,
  );
  assert.equal(await ask.count(), 0);
  assert.deepEqual(errors, []);
});

test('copied cards ask for room too, and are pasted after a yes', async (t) => {
  const { page, saved, errors, ask } = await desk(t);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await card(page, 'p-0')
    .locator('.pane-bar .title')
    .first()
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+c');
  await page.locator('.flash, [role="status"]').getByText('copied').first().waitFor();
  await page.mouse.move(900, 800);
  await page.keyboard.press('Control+v');
  await ask.getByText('This board is full').waitFor();
  await ask.getByRole('button', { name: 'Hold 80 cards' }).click();
  await until(
    '41 are saved',
    () => count(saved, 'full'),
    (n) => n === 41,
  );
  assert.deepEqual(errors, []);
});
