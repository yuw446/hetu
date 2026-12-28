// People in the board's Users tab (desk/agents/board-people.js), and the choice of one person's level for Share live, in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSharing } from '../src/people/sharing.js';
import { ME, openDesk } from './open.js';
import { tab } from './use.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

async function open(t, { env, ...more } = {}) {
  const got = await openDesk(
      t,
      [['room', 'Room', { panes: [{ id: 'dial', app: 'slider', x: 0, y: 0, w: 432, h: 240 }] }]],
      {
        ai: 2,
        passkey: true,
        env: (base) => ({
          FRIENDS_HOST: `${base}/friends`,
          SITES_HOST: 'hetu.example.com',
          SMTP2GO_API_KEY: 'api-0123456789abcdef',
          ...env,
        }),
        seed(db) {
          makeSharing({ db, policy: { owners: new Set(), limits: {} } }); // its tables
          const add = db.prepare(
            'INSERT INTO members (email, app, invited_by, depth, can_invite, created_at) VALUES (?, ?, ?, 1, 0, 1)',
          );
          for (const x of ['mia@example.com', 'jonathan.appleseed-longname@example.com']) add.run(x, 'erb', ME);
        },
        ...more,
      },
    ),
    { page } = got,
    win = page.locator('.board-cards'),
    list = win.locator('.v-list'),
    panel = win.locator('.v-panel'),
    level = (name) => panel.getByRole('button', { name, exact: true }),
    row = (name) => list.locator('.v-item').filter({ has: page.locator('.v-name', { hasText: name }) });
  const show = async () => {
    if (!more.phone) await tab(page, 'room').click();
    await page.locator('.board-access').click();
    await win.getByRole('tab', { name: 'Users' }).click();
    await row('My agents').waitFor();
  };
  const yes = () => page.getByRole('button', { name: /^Use / }).first(),
    is = (name) => level(name).and(page.locator('[aria-pressed="true"]')).waitFor(),
    shot = async (name) => {
      if (!PICS) return;
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${PICS}/${name}.png` });
    };
  return { ...got, win, list, panel, level, row, show, yes, shot, is };
}

test('people: a level for whom I invited, for visitors, and for one person', async (t) => {
  const w = await open(t, { scale: 2 }),
    { page, level, row, panel, yes, is, shot } = w;
  await w.show();
  await shot('1-list');
  await row('Visitors').click();
  await is('Look');
  await panel.getByText('Anyone else you let in').waitFor();
  await shot('2-visitors-look');
  await level('Edit').click();
  await yes().click();
  await is('Edit');
  assert.equal(await row('mia@example.com').locator('.u-level').textContent(), 'Edit', 'it shows what that comes to');
  await row('People I invited').click();
  await is('Visitors');
  await shot('3-people');
  await level('Look').click(); // less asks for nothing
  await is('Look');
  await row('mia@example.com').click();
  await is('People I invited');
  await panel.getByLabel('Write in notes', { exact: true }).selectOption('yes');
  await yes().click();
  await is('Custom');
  await shot('4-person-custom');
  assert.equal(await panel.getByLabel('Their AI').count(), 0, 'nothing an AI of theirs could do yet');
  assert.equal(await panel.getByRole('button', { name: 'Suggest' }).count(), 0);
  const means = panel.getByRole('button', { name: 'What these mean' });
  await means.click();
  await panel.getByText('Move and size cards, and plug cords.').waitFor();
  await shot('4-explained');
  assert.equal(await means.getAttribute('aria-pressed'), 'true');
  await means.click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('5-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await w.win.getByRole('tab', { name: 'Access' }).click();
  await shot('5-tab-access');
  await w.win.getByRole('tab', { name: 'Closed' }).click();
  await shot('5-tab-closed');
  assert.deepEqual(w.errors, []);
});

test('people on a phone, by touch: long addresses fit', async (t) => {
  const w = await open(t, { viewport: { width: 390, height: 844 }, phone: true, scale: 2 }),
    { page, row, panel } = w;
  await w.show();
  await w.shot('6-phone-list');
  await row('jonathan').click();
  await panel.getByRole('heading', { name: 'jonathan' }).waitFor();
  await w.shot('7-phone-person');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(w.errors, []);
});

test('where boards can’t be shared live, no people show', async (t) => {
  const w = await open(t, { env: { FRIENDS_HOST: '' } });
  await w.show();
  assert.equal(await w.row('Visitors').count(), 0);
  assert.equal(await w.row('mia@example.com').count(), 0);
});

test('one person’s level beside their name, as in Share live', async (t) => {
  const w = await open(t, { scale: 2 }),
    { page } = w;
  await w.show();
  await w.row('Visitors').click();
  await w.level('Edit').click();
  await w.yes().click();
  await w.is('Edit');
  await w.win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(async () => {
    const { levelPicker } = await import('/desk/agents/board-people.js'),
      r = await fetch('/desk/api/ais/users?board=room'),
      el = (tag, { onchange, ...attrs }, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) if (v !== null) n.setAttribute(k, v);
        if (onchange) n.addEventListener('change', onchange);
        n.append(...kids.flat().filter(Boolean));
        return n;
      },
      box = el('div', { id: 'try' });
    Object.assign(box.style, { position: 'fixed', top: '120px', left: '40px', zIndex: 9999 });
    document.body.append(box);
    const draw = (people) =>
      box.replaceChildren(
        levelPicker({
          el,
          board: 'room',
          address: 'Guest@example.net',
          people,
          told: draw,
          wrong: (x) => (box.title = x),
        }),
      );
    draw((await r.json()).people);
  });
  const pick = page.getByLabel('What Guest@example.net may do');
  assert.equal(await pick.inputValue(), 'edit', 'what visitors have');
  await pick.selectOption('look');
  await page.waitForFunction(() => document.querySelector('#try select:not(:disabled)')?.value === 'look');
  await w.shot('8-picker');
  assert.deepEqual(w.errors, []);
});
