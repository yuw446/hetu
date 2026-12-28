// A board opened in another tab of the browser (desk/boards/newtab.js): each tab keeps its own board, and both keep what the other changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { card, drag, middle, tab, until } from './use.js';

const slider = (id, x, y) => ({ id, app: 'slider', value: 0.2, x, y, w: 288, h: 168 });
const BOARDS = [
  ['one', 'One', { panes: [slider('a', 0, 0), slider('b', 480, 0)] }],
  ['two', 'Two', { panes: [slider('c', 0, 0)] }],
];
/** The desk, at the first of these boards. */
async function atOne(t, boards = BOARDS) {
  const desk = await openDesk(t, boards);
  await tab(desk.page, 'one').click();
  await card(desk.page, 'a').waitFor();
  return desk;
}
const now = (page) => page.locator('.tab[aria-current="page"]').first().getAttribute('data-board');
const item = (page) => page.getByRole('menuitem', { name: 'Open in a new browser tab' });
async function another(page, act) {
  const [other] = await Promise.all([page.context().waitForEvent('page'), act()]);
  other.on('pageerror', (e) => assert.fail(e));
  await tab(other, 'one').waitFor();
  return other;
}

test('a board’s menu opens it in a new tab, and each tab keeps its own board', async (t) => {
  const { page, errors } = await atOne(t, BOARDS);
  assert.equal(await now(page), 'one');
  await tab(page, 'two').click({ button: 'right' });
  const other = await another(page, () => item(page).click());
  await card(other, 'c').waitFor();
  assert.equal(await now(other), 'two');
  assert.equal(await now(page), 'one');
  assert.equal(await other.evaluate(() => window.opener), null);
  for (const [p, id] of [
    [page, 'one'],
    [other, 'two'],
    [page, 'one'],
  ]) {
    await p.reload();
    await tab(p, 'one').waitFor();
    assert.equal(await now(p), id);
  }
  assert.deepEqual(errors, []);
});

test('the middle button on a tab opens it too, and ⌘ or Ctrl still chooses', async (t) => {
  const { page, errors } = await atOne(t, BOARDS);
  const other = await another(page, () => tab(page, 'two').click({ button: 'middle' }));
  assert.equal(await now(other), 'two');
  assert.equal(await now(page), 'one');
  await tab(page, 'two').click({ modifiers: ['ControlOrMeta'] });
  await until(
    'it’s chosen',
    () => tab(page, 'two').getAttribute('class'),
    (x) => /chosen/.test(x),
  );
  assert.equal(page.context().pages().length, 2);
  assert.deepEqual(errors, []);
});

test('the same board in two tabs keeps the changes of both', async (t) => {
  const { page, saved, errors } = await atOne(t, BOARDS);
  await tab(page, 'one').click({ button: 'right' });
  const other = await another(page, () => item(page).click());
  await card(other, 'b').waitFor();
  await other.waitForTimeout(800); // a page opened by a link takes no press at first
  const move = async (p, id) => {
    const from = await middle(card(p, id).locator('.pane-bar .title').first());
    await drag(p, from, { x: from.x, y: from.y + 200 });
  };
  await Promise.all([move(page, 'a'), move(other, 'b')]);
  const at = async (of) => Object.fromEntries((await of()).layout.panes.map((p) => [p.id, p.y]));
  await until(
    'both are saved',
    () => at(async () => saved('one')),
    (x) => x.a > 100 && x.b > 100,
    12_000,
  );
  for (const [p, id] of [
    [page, 'b'],
    [other, 'a'],
  ]) {
    const mate = id === 'a' ? 'b' : 'a';
    await until(
      `${id} moved in the other tab too`,
      async () => Math.abs((await middle(card(p, id))).y - (await middle(card(p, mate))).y),
      (d) => d < 40,
      12_000,
    );
  }
  assert.deepEqual(errors, []);
});

test('a board that runs in the background stops here once it’s open in the other tab', async (t) => {
  const { page, agent, errors } = await openDesk(t, BOARDS, { ai: true });
  const made = await agent('artifact_make', {
    board: 'two',
    name: 'Beat',
    about: 'Runs',
    code: '<main class="card-root"><p>beating</p></main>',
    outlets: [{ name: 'beat', type: 'number', label: 'Beat' }],
  });
  assert.ok(made.card, JSON.stringify(made));
  await page.reload();
  await tab(page, 'two').click();
  await card(page, made.card).frameLocator('iframe').getByText('beating').waitFor();
  await tab(page, 'two').click({ button: 'right' });
  await page.locator('.ctx').getByRole('menuitem', { name: 'Settings' }).click();
  await page.locator('.ctx').getByRole('menuitemcheckbox', { name: 'Run in background' }).click();
  await page.keyboard.press('Escape'); // the menu stays open after a switch
  await tab(page, 'one').click();
  const running = tab(page, 'two').getByLabel('Running in the background');
  await running.waitFor();
  const other = await another(page, () => tab(page, 'two').click({ button: 'middle' }));
  await running.waitFor({ state: 'detached' });
  await card(other, made.card).waitFor();
  assert.equal(await now(page), 'one');
  assert.deepEqual(errors, []);
});
