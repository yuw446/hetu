// Who vouches for whom: the page in Settings (desk/settings/vouching.js) with its dot on the Hetu menu, and the arrows on the owner's Invite tree
// card (desk/cards/invites-vouches.js). Everyone in here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeVouches } from '../src/people/vouches.js';
import { openDesk, ME } from './open.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look
const at = (n) => `${n}@example.com`,
  DAY = 24 * 3600_000;
const TERMS = {
  TERMS_WHO: 'Test Owner, Test Lab',
  TERMS_CONTACT: 'hi@example.com',
  TERMS_PLACE: 'Testland',
  TERMS_AGE: '18',
  TERMS_SERVER: 'Testland',
  TERMS_HOST: 'Testhost',
  TERMS_BACKUPS: 'Copies are kept at home.',
  TERMS_LAW: 'Testland',
};
/** all: [who, whom, answered?] */
const seeds = (db, all) => {
  const clock = { t: 0 },
    v = makeVouches({ db, isOwner: () => false, now: () => clock.t });
  all.forEach(([who, whom, yes = true], i) => {
    clock.t = Date.now() - (yes ? 20 - i : 1) * DAY;
    v.ask(who, whom);
    if (yes) v.answer(whom, who, true);
  });
};
/** An address opened it, and at first that takes no press (desk/shared/links.js). */
const pressable = (page) => page.waitForTimeout(800);
const pic = async (page, name, target = page) => {
  if (!PICS) return;
  await page.mouse.move(1, 1);
  await page.waitForTimeout(450); // what fades is there
  await target.screenshot({ path: `${PICS}/${name}.png` });
};
const phoneOf = async (page, browser, scheme = 'light') => {
  const c = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    colorScheme: scheme,
    storageState: await page.context().storageState(),
  });
  return c.newPage();
};

test('someone invited vouches, answers and ends it in Settings', async (t) => {
  let file = '';
  const { page, browser, base, errors } = await openDesk(t, [['own', 'Mine', { panes: [] }]], {
    viewport: { width: 1200, height: 800 },
    scale: 2,
    env: (_, dir) => {
      file = path.join(dir, 'auth.db');
      return {
        ...TERMS,
        OWNER_EMAILS: 'owner@example.com',
        SIGNIN_EMAILS: [
          ME,
          'owner@example.com',
          ...['tallis', 'otter', 'fern', 'wren', 'juniper', 'pip'].map(at),
        ].join(),
      };
    },
    seed: (db) => {
      db.exec(
        'CREATE TABLE IF NOT EXISTS agreed (email TEXT NOT NULL, version INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, version));',
      );
      db.prepare('INSERT INTO agreed VALUES (?, 1, ?)').run(ME, Date.now());
      seeds(db, [
        [ME, at('fern')],
        [ME, at('wren')],
        [at('otter'), ME],
        [at('tallis'), ME, false],
        [at('pip'), ME, false],
        [ME, at('heron'), false],
      ]);
    },
  });
  const mark = page.locator('.mark').first();
  await page.waitForFunction(() => document.querySelector('.mark.vouch-asks'));
  assert.match(await mark.getAttribute('aria-label'), /Someone would like to vouch for you$/);
  await mark.click();
  await pic(page, 'menu');
  await page.locator('.menu').getByText('Someone would vouch for you…').click();
  const win = page.locator('dialog.settings-win'),
    row = (n) => win.locator('.vouching [role="listitem"]', { hasText: at(n) });
  await row('tallis').waitFor();
  assert.match(
    await win.locator('.win-note').textContent(),
    /^Test Owner, who runs this Hetu, sees who vouches for whom once both agree/,
  );
  await pic(page, 'settings-light', win);
  if (PICS) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await pic(page, 'settings-dark', win);
    await page.emulateMedia({ colorScheme: 'light' });
    const phone = await phoneOf(page, browser);
    await phone.goto(`${base}/?settings=vouching`);
    await phone.locator('.vouching [role="listitem"]').first().waitFor();
    await pressable(phone);
    await phone.getByLabel('Vouch for someone').tap();
    await phone.getByLabel('Their email address').waitFor();
    await pic(phone, 'settings-phone');
    await phone.context().close();
  }
  await row('tallis')
    .getByRole('button', { name: `Yes to ${at('tallis')}` })
    .click();
  await row('tallis').getByText('Since').waitFor();
  await row('pip')
    .getByRole('button', { name: `No to ${at('pip')}` })
    .click();
  await row('pip').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.mark.vouch-asks').count(), 0, 'answered, the dot goes');
  assert.doesNotMatch(await mark.getAttribute('title'), /vouch/);
  assert.equal(await win.locator('.win-item', { hasText: 'Vouching' }).textContent(), 'Vouching');

  // Asking: what's wrong is said under the field, and Escape puts only the field away.
  const add = win.getByRole('button', { name: 'Vouch for someone' }),
    field = win.getByLabel('Their email address');
  await add.click();
  await field.fill('juniper');
  await field.press('Enter');
  await win.locator('.vouch-form .bad', { hasText: 'That doesn’t look like an email address.' }).waitFor();
  await pic(page, 'settings-wrong', win);
  await field.press('Escape');
  assert.equal(await field.isVisible(), false);
  assert.equal(await win.isVisible(), true);
  for (const n of ['juniper', 'nobody']) {
    await add.click();
    await field.fill(at(n));
    await win.getByRole('button', { name: 'Ask them' }).click();
    await row(n).getByText('Asked, no answer yet').waitFor();
  }
  assert.equal(await win.getByText('5 of 5').isVisible(), true);
  assert.equal(await add.isDisabled(), true);
  await pic(page, 'settings-full', win);
  await row('juniper').getByRole('button').click();
  await row('juniper').waitFor({ state: 'detached' });
  await row('otter').getByRole('button').click();
  await row('otter').waitFor({ state: 'detached' });
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 }),
    left = db.prepare('SELECT who, whom FROM vouches WHERE since IS NOT NULL ORDER BY who').all();
  db.close();
  assert.deepEqual(
    left.map((x) => `${x.who} ${x.whom}`),
    [`${ME} ${at('fern')}`, `${ME} ${at('wren')}`, `${at('tallis')} ${ME}`],
  );
  for (const n of ['fern', 'wren', 'heron', 'nobody', 'tallis']) {
    await row(n).getByRole('button').click();
    await row(n).waitFor({ state: 'detached' });
  }
  await win.getByText('Nobody yet').waitFor();
  await pic(page, 'settings-empty', win);
  assert.deepEqual(errors, []);
});

const TREE = [
  ['kite', ME, 1],
  ['fern', ME, 1],
  ['tallis', ME, 0],
  ['sorrel', at('kite'), 1],
  ['juniper', at('kite'), 0],
  ['pip', at('kite'), 0],
  ['moss', at('fern'), 0],
  ['wren', at('fern'), 0],
  ['otter', at('fern'), 0],
  ['heron', at('sorrel'), 0],
  ['plum', at('sorrel'), 0],
];
const VOUCHES = [
  ['sorrel', 'wren'],
  ['wren', 'sorrel'],
  ['fern', 'tallis'],
  ['kite', 'fern'],
  ['moss', 'juniper'],
  ['juniper', 'pip'],
  ['heron', 'plum'],
  ['kite', 'wren'],
  ['otter', 'tallis'],
];
const invited = (db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, email TEXT NOT NULL, app TEXT NOT NULL, invited_by TEXT NOT NULL, depth INTEGER NOT NULL,
    can_invite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, revoked_at INTEGER, revoked_reason TEXT)`);
  const add = db.prepare(
    "INSERT INTO members (email, app, invited_by, depth, can_invite, created_at) VALUES (?, 'invento', ?, 1, ?, ?)",
  );
  TREE.forEach(([n, by, may], i) => add.run(at(n), by, may, Date.now() - (60 - i) * DAY));
};
const card = (w, h) => ({
  camera: { x: 24, y: 72, scale: 1 },
  panes: [{ id: 'p-tree', app: 'invites', x: 0, y: 0, w, h }],
});

test('the owner sees them as arrows on the Invite tree', async (t) => {
  const { page, browser, base, errors } = await openDesk(
    t,
    [
      ['wide', 'Wide', card(624, 480)],
      ['small', 'Small', card(240, 400)],
    ],
    {
      viewport: { width: 1200, height: 800 },
      scale: 2,
      seed: (db) => {
        invited(db);
        seeds(
          db,
          VOUCHES.map((v) => v.map(at)),
        );
      },
    },
  );
  const tree = page.locator('.invites-look').first(),
    root = page.locator('.card-root', { has: tree }),
    swap = root.getByRole('button', { name: 'Show who vouches for whom' }),
    says = root.locator('.invites-about');
  await page.goto(`${base}/?board=wide`);
  await tree.locator('button', { hasText: 'wren' }).waitFor();
  await pressable(page);
  assert.equal(await root.locator('.card-figure').textContent(), '11 people');
  assert.equal(await tree.locator('.vouch-curves').evaluate((n) => getComputedStyle(n).opacity), '0');
  await pic(page, 'tree-off', root);
  await swap.click();
  assert.equal(await swap.getAttribute('aria-pressed'), 'true');
  assert.equal(await root.locator('.card-figure').textContent(), '9 vouches7 between branches');
  assert.equal(await tree.locator('path.vouch').count(), 8, 'two who vouch for each other share a line');
  await pic(page, 'tree-all', root);
  await tree.locator('button', { hasText: 'wren' }).click();
  assert.match(await says.textContent(), /Vouches for sorrel\..*sorrel and kite vouch for them\./);
  assert.equal(await tree.locator('path.vouch.on').count(), 2);
  assert.equal(await tree.locator('button', { hasText: 'moss' }).evaluate((b) => b.matches('.vouch-far')), true);
  await pic(page, 'tree-one', root);
  if (PICS) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await pic(page, 'tree-one-dark', root);
    await tree.locator('button.root').click();
    await pic(page, 'tree-all-dark', root);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`${base}/?board=small`);
    await tree.locator('button', { hasText: 'wren' }).waitFor();
    await pressable(page);
    await swap.click();
    await pic(page, 'tree-small', root);
    const phone = await phoneOf(page, browser);
    await phone.goto(`${base}/?board=wide`);
    await pressable(phone);
    await phone.getByRole('button', { name: 'Show who vouches for whom' }).tap();
    await pic(phone, 'tree-phone');
    await phone.context().close();
    await page.goto(`${base}/?board=wide`);
    await tree.locator('button', { hasText: 'wren' }).waitFor();
    await pressable(page);
    await swap.click();
  }
  await swap.click();
  assert.equal(await root.locator('.card-figure').textContent(), '11 people');
  assert.equal(await tree.locator('.vouch-far').count(), 0);
  assert.deepEqual(errors, []);
});
test('with nobody vouching yet, the card says where that’s done', async (t) => {
  const { page, base, errors } = await openDesk(t, [['wide', 'Wide', card(480, 400)]], {
    viewport: { width: 1200, height: 800 },
    scale: 2,
    seed: invited,
  });
  await page.goto(`${base}/?board=wide`);
  const root = page.locator('.card-root', { has: page.locator('.invites-look') });
  await page.locator('.invites-tree button', { hasText: 'wren' }).waitFor();
  await pressable(page);
  await root.getByRole('button', { name: 'Show who vouches for whom' }).click();
  assert.equal(await root.locator('.card-figure').textContent(), '0 vouches');
  await root.getByText('Nobody vouches for anyone yet.').waitFor();
  await pic(page, 'tree-none', root);
  assert.deepEqual(errors, []);
});
