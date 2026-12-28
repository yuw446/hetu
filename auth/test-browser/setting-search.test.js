// The search in Settings (desk/settings/setting-search.js): it reads what's on the pages, opens the right one and marks the setting there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk, ME } from './open.js';
import { until } from './use.js';
import { makeAppStore } from '../src/agents/app-store.js';

const PICS = process.env.PICS; // a folder for pictures, when someone wants to look

const settings = async (page) => {
  await page.locator('.mark').first().click();
  await page.locator('.menu').getByText('Settings…').click();
  const win = page.locator('dialog.settings-win');
  await win.locator('#set-safe').waitFor();
  return win;
};
async function world(t, o = {}) {
  const got = await openDesk(t, [['own', 'Mine', { panes: [] }]], {
    passkey: true,
    ai: 2,
    viewport: { width: 1280, height: 860 },
    ...o,
  });
  const pic = async (name, page = got.page) => {
    if (!PICS) return;
    await page.waitForTimeout(400); // what fades is there
    await page.screenshot({ path: `${PICS}/${name}.png` });
  };
  return { ...got, pic };
}
const names = (win) => win.locator('.win-list.found .win-item b').allTextContents();

test('a setting is found by its name, a choice, a typo or an everyday word, and is marked on its page', async (t) => {
  const { page, errors, pic } = await world(t, { scale: 2 });
  const win = await settings(page),
    seek = win.getByRole('searchbox', { name: 'Search settings' });
  assert.ok(await seek.evaluate((n) => n === document.activeElement), 'with a mouse they can type at once');
  await pic('open');
  const [whole, seen] = await win.locator('.win-list').evaluate((n) => [n.scrollHeight, n.clientHeight]);
  assert.ok(whole <= seen, `all pages are in view, ${whole} in ${seen}`);
  const first = async (typed, name) => {
    await seek.fill(typed);
    await until(
      `${typed}: ${name}`,
      () => names(win),
      (all) => all[0] === name,
    );
  };
  await first('dark mode', 'Theme');
  await first('trackpad', 'Scroll wheel');
  await first('anmations', 'Animations');
  await first('turn off the sound', 'Sounds');
  await first('password', 'Passkeys');
  await first('debug', 'Developer');
  await first('深色', 'Theme');
  await seek.fill('qqqq');
  await win.getByText('Nothing in Settings fits that').waitFor();
  await pic('none');

  await first('stable', 'Stable layout');
  await win.locator('.win-item[aria-current]').waitFor({ state: 'detached' });
  await seek.press('Enter');
  await win.locator('.set-row.set-found #set-stable').waitFor();
  assert.ok(await win.locator('#set-stable').evaluate((n) => n === document.activeElement), 'its switch is next');
  await pic('marked');
  await win.locator('.set-found').waitFor({ state: 'detached' });

  // A page that asks the server when it's opened.
  await first('ask again', 'Ask again');
  await win.locator('.win-list.found .win-item').first().click();
  await win.locator('.set-row.set-found #set-check-wait').waitFor();
  await pic('passkeys');
  await page.emulateMedia({ colorScheme: 'dark' });
  await pic('dark');

  await seek.press('Escape');
  assert.ok(await win.isVisible(), 'Escape ends the search first');
  assert.equal(
    await win
      .locator('.win-item[aria-current="page"]')
      .textContent()
      .then((x) => /^Passkeys/.test(x)),
    true,
  );
  assert.equal(await win.locator('.win-now', { hasText: 'Everyday' }).count(), 1);
  await seek.press('Escape');
  await win.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('every setting on the pages is found by its own name, also one nobody added words for', async (t) => {
  const { page } = await world(t);
  const win = await settings(page),
    seek = win.getByRole('searchbox');
  const rows = await win
    .locator('.set-cols .set-name')
    .evaluateAll((all) => all.map((n) => (n.querySelector('label, span:not(.card-info)') || n).textContent.trim()));
  assert.ok(rows.length > 12);
  for (const name of rows) {
    await seek.fill(name);
    assert.equal((await names(win))[0], name);
  }
});

test('Notion is found though it’s inside Connected apps, connected or not, and opens there', async (t) => {
  const { page, errors, pic } = await world(t, { scale: 2 });
  const win = await settings(page),
    seek = win.getByRole('searchbox'),
    apps = page.locator('dialog.linked-win');
  for (const typed of ['notion', 'notion connector', 'I can find the Notion connector', 'notoin']) {
    await seek.fill(typed);
    await until(
      typed,
      () => names(win),
      (all) => all[0] === 'Notion',
    );
  }
  await seek.fill('todoist');
  await until(
    'todoist',
    () => names(win),
    (all) => all[0] === 'Todoist',
  );
  await seek.press('Enter');
  await apps.locator('.key-kind[data-kind="todoist"][aria-pressed="true"]').waitFor();
  await page.keyboard.press('Escape');
  await apps.waitFor({ state: 'detached' });
  await seek.fill('connector');
  await until(
    'connector',
    () => names(win),
    (all) => all[0] === 'Connected apps' && all.includes('Notion'),
  );
  await pic('connector');
  await seek.fill('openai');
  await until(
    'openai',
    () => names(win),
    (all) => all[0] === 'OpenAI',
  );
  await seek.press('Enter');
  await page.locator('dialog.keys-win .key-kind[aria-pressed="true"]', { hasText: 'OpenAI' }).waitFor();
  assert.deepEqual(errors, []);
});

test('an app that’s connected is opened itself', async (t) => {
  const seed = (db) => {
    const store = makeAppStore({ db, secret: Buffer.alloc(32) }),
      app = (id, kind, name, url) =>
        store.add(
          { id: `a-${id.repeat(16)}`, email: ME, header: '', place: '', kind, name, url, how: 'none' },
          null,
          Date.now(),
        );
    app('1', 'notion', 'Notion', 'https://mcp.notion.com/mcp');
    app('2', 'custom', 'Pantry', 'https://pantry.example.com/mcp');
  };
  const { page } = await world(t, { seed });
  const win = await settings(page);
  await win.getByRole('searchbox').fill('notion');
  await until(
    'Notion',
    () => names(win),
    (all) => all[0] === 'Notion',
  );
  await win.getByRole('searchbox').press('Enter');
  await page.locator('dialog.linked-win').getByRole('heading', { name: 'Notion', exact: true }).waitFor();
});

test('by touch the field waits for a press, and on a phone what’s found lies over the page', async (t) => {
  const { page: desk, browser, base, pic } = await world(t);
  const storageState = await desk.context().storageState();
  for (const [name, viewport] of [
    ['ipad', { width: 1180, height: 820 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const c = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        storageState,
      }),
      page = await c.newPage();
    await page.goto(base);
    await page.locator('.mark').first().tap();
    await page.locator('.menu').getByText('Settings…').tap();
    const win = page.locator('dialog.settings-win'),
      seek = win.getByRole('searchbox');
    await seek.waitFor();
    assert.ok(await seek.evaluate((n) => n !== document.activeElement), 'no keyboard by itself');
    await pic(`${name}-open`, page);
    await seek.tap();
    await seek.fill('sound');
    await until(
      'found',
      () => names(win),
      (all) => all[0] === 'Sounds',
    );
    await pic(`${name}-found`, page);
    await win.locator('.win-list.found .win-item').first().tap();
    await win.locator('.set-found #set-sounds').waitFor();
    assert.equal(await win.locator('.win-list.found').count(), name === 'phone' ? 0 : 1);
    await pic(`${name}-marked`, page);
    await c.close();
  }
});
