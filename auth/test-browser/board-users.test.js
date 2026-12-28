// Users, a tab of the board's window (desk/agents/board-users.js), used on a desk in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { card, tab, until } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

async function open(t, more = {}) {
  const got = await openDesk(
      t,
      [['room', 'Room', { panes: [{ id: 'dial', app: 'slider', x: 0, y: 0, w: 432, h: 240 }] }]],
      { ai: 2, passkey: true, ...more },
    ),
    { page } = got,
    win = page.locator('.board-cards'),
    list = win.locator('.v-list'),
    panel = win.locator('.v-panel'),
    level = (name) => panel.getByRole('button', { name, exact: true }),
    row = (name) => list.locator('.v-item').filter({ has: page.locator('.v-name', { hasText: name }) }),
    may = (name) => panel.getByLabel(name, { exact: true });
  if (!more.phone) await tab(page, 'room').click();
  await page.locator('.board-access').click();
  await win.getByRole('tab', { name: 'Users' }).click();
  await row('My agents').waitFor();
  const yes = () => page.getByRole('button', { name: /^Use / }).first(),
    shot = async (name) => {
      if (!PICS) return;
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${PICS}/${name}.png` });
    },
    is = (name) =>
      more.phone
        ? panel.locator('.u-field b').getByText(name, { exact: true }).waitFor()
        : level(name).and(page.locator('[aria-pressed="true"]')).waitFor();
  return { ...got, win, list, panel, level, row, may, yes, shot, is };
}

test('a level counts for all agents, one agent has its own, and allowing more takes the check', async (t) => {
  const w = await open(t),
    { page, level, row, may, is, shot } = w,
    add = async (which) => {
      const r = await w.agent('board_add_card', { board: 'room', kind: 'slider' }, which);
      return !/doesn’t let you/.test(r.message || '');
    };
  await is('All boards');
  await shot('1-not-set');
  await level('Look').click();
  await is('Look');
  assert.equal(await add(0), false, 'Look adds nothing');
  await row('Claude').getByText('My agents').waitFor();
  await shot('2-look');
  await row('Codex').click();
  await is('My agents');
  await level('Edit').click();
  await shot('3-check');
  await w.yes().click();
  await is('Edit');
  await w.panel.locator('p').getByText('More than My agents may').waitFor();
  assert.equal(await add(1), true, 'its own level counts');
  assert.equal(await add(0), false);
  await shot('4-own');
  await may('Add cards').selectOption('no');
  await until(
    'the level in the list',
    () => row('Codex').locator('.u-level').textContent(),
    (x) => x === 'Custom',
  );
  assert.equal(await add(1), false);
  await shot('5-custom');
  if (PICS) await page.emulateMedia({ colorScheme: 'dark' });
  await shot('5-custom-dark');
  await level('My agents').click();
  await is('My agents');
  assert.deepEqual(w.errors, []);
});

test('by touch, and on a phone, one user takes the place of the list', async (t) => {
  const w = await open(t, { viewport: { width: 390, height: 844 }, phone: true }),
    { page, row, shot, list } = w;
  await shot('6-phone-list');
  await row('Claude').click();
  await w.panel.getByRole('combobox', { name: /^Level of/ }).selectOption('suggest'); // one field here, not a bar
  await w.is('Suggest');
  await w.may('Write in chats').selectOption('no');
  await w.is('Custom');
  await shot('7-phone-custom');
  await w.panel.getByRole('combobox', { name: /^Level of/ }).selectOption('suggest'); // one field here, not a bar
  await w.yes().click(); // chats come back, so that's more
  await w.is('Suggest');
  await shot('7-phone-one');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('8-phone-dark');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(wide, false);
  await w.panel.getByRole('button', { name: 'All users' }).click();
  await list.waitFor();
  assert.equal(await row('Claude').locator('.u-level').textContent(), 'Suggest');
  await shot('9-phone-list-dark');
  await list.locator('.u-where').getByRole('button', { name: 'All boards' }).click();
  await row('My agents').click();
  await w.is('Not set');
  await shot('17-phone-all');
  const cut = await w.panel.evaluate((x) =>
    [...x.querySelectorAll('.u-word, .v-head > *')].some(
      (y) => y.getBoundingClientRect().right > x.getBoundingClientRect().right,
    ),
  );
  assert.equal(cut, false, 'nothing runs out of the window');
  const lines = await w.panel.locator('.u-grid .u-word').evaluateAll((all) => all.map((x) => x.offsetHeight));
  assert.equal(new Set(lines).size, 1, 'each word on one line');
  assert.deepEqual(w.errors, []);
});

test('My agents says it’s for chats too, and a chat’s Auto allow says when the board’s level counts instead', async (t) => {
  let token = '';
  const w = await open(t, {
      seed(db) {
        const c = makeClients({ db });
        token = c.pair({ code: c.code(ME).code, name: 'Mac', abilities: ['model', 'agent'] }).token;
      },
    }),
    { page, level, win, shot } = w,
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    line = new AbortController();
  t.after(() => line.abort());
  await fetch(`${w.base}/desk/client/jobs?run=r`, { headers: H, signal: line.signal });
  await fetch(`${w.base}/desk/client/offer`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify({
      offers: [{ engine: 'agent', id: 'claude-sonnet-5-6', name: 'Claude Code', on: true, away: true, plan: true }],
    }),
  });
  await w.panel.getByText('chats on any computer you pair').waitFor();
  await level('Edit').click();
  await w.yes().click(); // nothing asks today, and it's a check all the same
  await w.is('Edit');
  await shot('10-my-agents');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await card(page, 'dial').locator('[data-act="talk"]').click();
  const auto = page.getByRole('switch', { name: 'Auto allow board changes' }),
    checked = (is) =>
      until(
        'the switch',
        () => auto.getAttribute('aria-checked'),
        (x) => x === is,
      );
  await auto.waitFor();
  await checked('true');
  await auto.click({ force: true }); // it answers, though it switches nothing
  await page.getByText('go in at once, as set behind its shield').waitFor();
  await shot('11-chat');
  assert.equal(await auto.getAttribute('aria-checked'), 'true');
  assert.deepEqual(w.errors, []);
});

test('all boards: a level there counts where a board has none, and what steps can lead to is set beside it', async (t) => {
  const w = await open(t),
    { level, row, may, is, shot, win, panel } = w,
    where = (name) => w.list.locator('.u-where').getByRole('button', { name, exact: true }),
    add = async () => {
      const r = await w.agent('board_add_card', { board: 'room', kind: 'slider' }, 0);
      return r.suggested ? 'waits' : /doesn’t let you/.test(r.message || '') ? 'no' : 'yes';
    };
  await where('All boards').click();
  await is('Not set');
  await win.getByRole('heading', { name: 'All boards', exact: true }).waitFor();
  await shot('12-all-not-set');
  await level('Suggest').click();
  await is('Suggest');
  assert.equal(await add(), 'waits');
  await level('Edit').click();
  await w.yes().click();
  await is('Edit');
  await shot('13-all-edit');
  await may('Money').selectOption('no');
  await is('Custom');
  assert.equal(await panel.getByLabel('Devices', { exact: true }).count(), 0, 'it’s fixed');
  await row('Codex').click();
  await is('My agents');
  await where('This board').click();
  await win.getByRole('heading', { name: 'This board', exact: true }).waitFor();
  await row('My agents').getByText('All boards').waitFor();
  await panel
    .getByText('As you set it for all boards.')
    .or(panel.getByText('The same as My agents have here.'))
    .first()
    .waitFor();
  await row('My agents').click();
  await shot('14-this-follows');
  await panel.getByRole('button', { name: 'What these mean' }).click();
  await panel.getByText('Can cost you money').waitFor();
  await shot('15-explained');
  await panel.getByRole('button', { name: 'What these mean' }).click();
  await panel.getByRole('button', { name: 'All boards', exact: true }).last().click();
  await win.getByRole('heading', { name: 'All boards', exact: true }).waitFor();
  assert.deepEqual(w.errors, []);
});

test('a level from before there were kinds says so, and takes them with one press', async (t) => {
  const w = await open(t, {
      // as the table was then
      seed(db) {
        db.exec(`CREATE TABLE desk_board_users (email TEXT NOT NULL, board TEXT NOT NULL, who TEXT NOT NULL, level TEXT NOT NULL, may TEXT NOT NULL,
          name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, board, who))`);
        db.prepare("INSERT INTO desk_board_users VALUES (?, 'room', 'agents', 'look', '{}', '', 1)").run(ME);
      },
    }),
    { is, panel, shot } = w;
  await is('Look');
  await panel.locator('.u-val.as').first().waitFor();
  await shot('16-as-before');
  await panel.getByRole('button', { name: 'Set that as Look does' }).click();
  await panel.locator('.u-val.as').first().waitFor({ state: 'detached' });
  assert.deepEqual(w.errors, []);
});

test('with a level for all boards, Connected AIs says where it’s set and has no box for it', async (t) => {
  const w = await open(t),
    { page, win, is, level, row } = w,
    ais = page.getByRole('dialog', { name: 'Connected AIs' });
  await win.locator('.u-where').getByRole('button', { name: 'All boards' }).first().click();
  await win.getByRole('heading', { name: 'All boards', exact: true }).waitFor();
  await row('My agents').click();
  await level('Look').click();
  await is('Look');
  await page.keyboard.press('Escape');
  await win.waitFor({ state: 'hidden' });
  await page.locator('.who').getByRole('button', { name: /Codex/ }).click();
  await page.getByRole('button', { name: 'All AIs' }).click();
  await ais.getByText('is set for all boards').waitFor();
  assert.equal(await ais.getByLabel('Ask before AIs change my boards').isVisible(), false);
  await w.shot('18-connected');
  if (!PICS) return;
  await page.emulateMedia({ colorScheme: 'dark' });
  await w.shot('19-connected-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await w.shot('20-connected-narrow');
});
